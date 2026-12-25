import { describe, expect, it } from "vitest";
import { OnvifServer } from "../src/onvifServer";
import type { OnvifServiceConfig } from "../src/types";

const silentConsole = {
  log: () => {},
  warn: () => {},
  error: () => {},
  info: () => {},
  debug: () => {},
} as unknown as Console;

function makeServer(): OnvifServer {
  const config = {
    deviceName: "Test Camera",
    deviceId: "42",
    manufacturer: "Test",
    model: "Test",
    firmwareVersion: "1.0",
    serialNumber: "1",
    hostname: "test",
    onvifIp: "192.168.1.50",
    onvifPort: 8000,
    streams: [],
    capabilities: {},
  } as unknown as OnvifServiceConfig;
  return new OnvifServer(silentConsole, config);
}

// The server's SOAP router is private; the tests drive it the way the HTTP
// handler does.
function soap(server: OnvifServer, body: string): string {
  return (server as any).routeSoapRequest(body, "/onvif/event_service");
}

const createBody = `<s:Envelope><s:Body><tev:CreatePullPointSubscription/></s:Body></s:Envelope>`;

function pullBody(subId: string): string {
  return `<s:Envelope><s:Header><a:To>http://192.168.1.50:8000/onvif/event_service?sub=${subId}</a:To></s:Header><s:Body><tev:PullMessages><tev:Timeout>PT5S</tev:Timeout><tev:MessageLimit>100</tev:MessageLimit></tev:PullMessages></s:Body></s:Envelope>`;
}

function renewBody(subId: string): string {
  return `<s:Envelope><s:Header><a:To>http://192.168.1.50:8000/onvif/event_service?sub=${subId}</a:To></s:Header><s:Body><wsnt:Renew><wsnt:TerminationTime>PT60S</wsnt:TerminationTime></wsnt:Renew></s:Body></s:Envelope>`;
}

function motionEvent() {
  return {
    topic: "tns1:VideoSource/MotionAlarm",
    timestamp: new Date(),
    source: "VideoSource_1",
    data: { State: true },
  };
}

describe("pull-point subscriptions", () => {
  it("delivers events to a subscription created by the client", () => {
    const server = makeServer();
    const created = soap(server, createBody);
    const subId = created.match(/\?sub=([a-f0-9-]+)/)![1];

    server.pushEvent(motionEvent());
    expect(soap(server, pullBody(subId))).toContain("tns1:VideoSource/MotionAlarm");
  });

  it("keeps delivering events after a restart, to the subscription id the client still holds", () => {
    // Before the restart: the client subscribed and holds this reference.
    const before = makeServer();
    const subId = soap(before, createBody).match(/\?sub=([a-f0-9-]+)/)![1];

    // After the restart the new server has no subscriptions. Clients such as
    // UniFi Protect do not re-subscribe; they keep pulling and renewing the
    // old reference.
    const after = makeServer();
    expect(soap(after, pullBody(subId))).not.toContain("NotificationMessage");
    soap(after, renewBody(subId));

    after.pushEvent(motionEvent());
    const response = soap(after, pullBody(subId));
    expect(response).toContain("tns1:VideoSource/MotionAlarm");
  });

  it("restores a subscription on Renew as well as on PullMessages", () => {
    const server = makeServer();
    const subId = "0b0c3f8e-1111-4222-8333-944455556666";

    soap(server, renewBody(subId));
    server.pushEvent(motionEvent());
    expect(soap(server, pullBody(subId))).toContain("tns1:VideoSource/MotionAlarm");
  });

  it("still caps the number of subscriptions when restoring unknown ids", () => {
    const server = makeServer();
    for (let i = 0; i < 60; i++) {
      soap(server, pullBody(`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`));
    }
    expect((server as any).subscriptions.size).toBeLessThanOrEqual(50);
  });
});

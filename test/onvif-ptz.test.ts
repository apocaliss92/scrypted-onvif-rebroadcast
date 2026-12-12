import http from "http";
import { AddressInfo } from "net";
import { afterEach, describe, expect, it } from "vitest";
import { OnvifServer } from "../src/onvifServer";
import { OnvifServiceConfig } from "../src/types";

const PTZ_URL = "/onvif/ptz_service";

const quietConsole = {
  log: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  info: () => {},
} as unknown as Console;

function makeConfig(overrides: Partial<OnvifServiceConfig> = {}): OnvifServiceConfig {
  return {
    deviceName: "Test Camera",
    deviceId: "test-1",
    manufacturer: "Test",
    model: "Test",
    firmwareVersion: "1.0.0",
    serialNumber: "test-serial",
    hostname: "127.0.0.1",
    onvifPort: 0,
    streams: [],
    capabilities: {
      hasPtz: true,
      ptzCapabilities: { pan: true, tilt: true, zoom: false },
      hasIntercom: false,
      hasAudio: false,
      hasMotionSensor: false,
      hasAudioSensor: false,
      hasObjectDetection: false,
    },
    ...overrides,
  };
}

/** Wrap a PTZ operation in a SOAP envelope, as an NVR would send it. */
function soap(inner: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"
    xmlns:tptz="http://www.onvif.org/ver20/ptz/wsdl"
    xmlns:tt="http://www.onvif.org/ver10/schema">
  <s:Body>${inner}</s:Body>
</s:Envelope>`;
}

/** Route a SOAP body through the server (no auth configured) and return the response XML. */
async function route(server: OnvifServer, body: string, url = PTZ_URL): Promise<string> {
  return await (server as any).routeSoapRequest(body, url);
}

describe("SOAP request handling", () => {
  let httpServer: http.Server | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve) => (httpServer ? httpServer.close(() => resolve()) : resolve()));
    httpServer = undefined;
  });

  it("awaits a handler that returns a Promise before writing the response", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    (server as any).routeSoapRequest = () =>
      new Promise<string>((resolve) => setTimeout(() => resolve("<async-response/>"), 10));

    // Drive the real request handler without starting discovery.
    httpServer = http.createServer((req, res) => (server as any).handleRequest(req, res));
    await new Promise<void>((resolve) => httpServer!.listen(0, "127.0.0.1", () => resolve()));
    const { port } = httpServer.address() as AddressInfo;

    const res = await fetch(`http://127.0.0.1:${port}${PTZ_URL}`, {
      method: "POST",
      headers: { "Content-Type": "application/soap+xml" },
      body: soap("<tptz:GetStatus/>"),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<async-response/>");
  });

  it("answers 500 with a SOAP fault when an async handler rejects", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    (server as any).routeSoapRequest = () => Promise.reject(new Error("boom"));

    httpServer = http.createServer((req, res) => (server as any).handleRequest(req, res));
    await new Promise<void>((resolve) => httpServer!.listen(0, "127.0.0.1", () => resolve()));
    const { port } = httpServer.address() as AddressInfo;

    const res = await fetch(`http://127.0.0.1:${port}${PTZ_URL}`, {
      method: "POST",
      body: soap("<tptz:GetStatus/>"),
    });
    expect(res.status).toBe(500);
    expect(await res.text()).toContain("Internal server error");
  });
});

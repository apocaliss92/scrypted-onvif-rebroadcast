import dgram from "dgram";
import { once } from "events";
import { expect, it } from "vitest";
import { OnvifServer } from "../src/onvifServer";

it("proxy mode answers a relayed WS-Discovery probe on its ONVIF port", async () => {
  const log = { log() {}, warn() {}, error() {}, debug() {} } as unknown as Console;
  const server = new OnvifServer(log, {
    deviceName: "Cam",
    deviceId: "1",
    model: "m",
    hostname: "10.0.0.2",
    onvifIp: "10.0.0.50",
    proxyMode: true,
    streams: [],
    capabilities: {},
  } as any);
  const port = await server.start(0);
  const relay = dgram.createSocket("udp4");
  try {
    const reply = once(relay, "message");
    relay.send("<MessageID>uuid:probe-1</MessageID><Probe>NetworkVideoTransmitter</Probe>", port, "127.0.0.1");
    const [msg, from] = await reply;
    expect(from.port).toBe(port);
    expect(String(msg)).toContain("uuid:probe-1");
    expect(String(msg)).toContain("http://10.0.0.50:8000/onvif/device_service");
  } finally {
    relay.close();
    await server.stop();
  }
});

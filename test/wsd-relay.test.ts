import dgram from "dgram";
import { once } from "events";
import { afterEach, describe, expect, it } from "vitest";
import { OnvifServer } from "../src/onvifServer";

const PROBE = `<e:Envelope><e:Header><w:MessageID>uuid:probe-1</w:MessageID></e:Header>
<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>`;

describe("WS-Discovery in proxy mode", () => {
  let server: OnvifServer | undefined;
  let client: dgram.Socket | undefined;

  afterEach(async () => {
    client?.close();
    await server?.stop();
  });

  it("answers a relayed probe on the ONVIF port, with the camera's own address", async () => {
    const log = { log() {}, warn() {}, error() {}, debug() {} } as unknown as Console;
    server = new OnvifServer(log, {
      deviceName: "Cam",
      deviceId: "1",
      manufacturer: "m",
      model: "m",
      firmwareVersion: "1",
      serialNumber: "1",
      hostname: "10.0.0.2",
      onvifIp: "10.0.0.50",
      proxyMode: true,
      onvifPort: 0,
      streams: [],
      capabilities: {},
    } as any);
    const port = await server.start(0);

    client = dgram.createSocket("udp4");
    const reply = once(client, "message");
    client.send(PROBE, port, "127.0.0.1");
    const [msg, rinfo] = await reply;

    // socat only passes back replies that come from the port it forwarded to.
    expect(rinfo.port).toBe(port);
    expect(String(msg)).toContain("uuid:probe-1");
    expect(String(msg)).toContain("http://10.0.0.50:8000/onvif/device_service");
  });
});

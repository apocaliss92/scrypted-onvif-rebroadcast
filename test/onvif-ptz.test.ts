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

describe("PTZ GetStatus", () => {
  const getStatus = soap("<tptz:GetStatus><tptz:ProfileToken>profile_0</tptz:ProfileToken></tptz:GetStatus>");

  it("reports the device's position and MOVING while it moves", async () => {
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ getPtzPosition: async () => ({ pan: -0.206, tilt: -0.6, moving: true }) }),
    );
    const xml = await route(server, getStatus);
    expect(xml).toContain("GetStatusResponse");
    expect(xml).toMatch(/<tt:PanTilt x="-0.206" y="-0.6" space="[^"]*PositionGenericSpace"\/>/);
    expect(xml).toContain("<tt:PanTilt>MOVING</tt:PanTilt>");
  });

  it("reports IDLE and clamps the position to -1..1", async () => {
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ getPtzPosition: async () => ({ pan: 1.5, tilt: -3 }) }),
    );
    const xml = await route(server, getStatus);
    expect(xml).toMatch(/<tt:PanTilt x="1" y="-1" /);
    expect(xml).toContain("<tt:PanTilt>IDLE</tt:PanTilt>");
  });

  it("answers a fault when the device tracks its position but it is unknown", async () => {
    const server = new OnvifServer(quietConsole, makeConfig({ getPtzPosition: async () => undefined }));
    const xml = await route(server, getStatus);
    expect(xml).toContain("<s:Fault>");
    expect(xml).toContain("Position currently unknown");
    expect(xml).not.toContain("GetStatusResponse");
  });

  it("keeps reporting (0, 0) for a device that doesn't track its position", async () => {
    const server = new OnvifServer(quietConsole, makeConfig({ getPtzPosition: async () => null }));
    const xml = await route(server, getStatus);
    expect(xml).toMatch(/<tt:PanTilt x="0" y="0" /);
    expect(xml).toContain("<tt:PanTilt>IDLE</tt:PanTilt>");
  });

  it("keeps reporting (0, 0) when no position callback is configured", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    const xml = await route(server, getStatus);
    expect(xml).toMatch(/<tt:PanTilt x="0" y="0" /);
  });

  it("answers a fault for a camera without PTZ", async () => {
    const config = makeConfig({ getPtzPosition: async () => ({ pan: 0.5, tilt: 0.5 }) });
    config.capabilities.hasPtz = false;
    const xml = await route(new OnvifServer(quietConsole, config), getStatus);
    expect(xml).toContain("PTZ not supported");
  });
});

describe("PTZ presets", () => {
  it("GetPresets lists the device's presets (token → name), XML-escaped", async () => {
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ getPtzPresets: () => ({ "1": "Door", "2": "Gate & <Yard>" }) }),
    );
    const xml = await route(server, soap("<tptz:GetPresets><tptz:ProfileToken>profile_0</tptz:ProfileToken></tptz:GetPresets>"));
    expect(xml).toContain('<tptz:Preset token="1"><tt:Name>Door</tt:Name></tptz:Preset>');
    expect(xml).toContain('<tptz:Preset token="2"><tt:Name>Gate &amp; &lt;Yard&gt;</tt:Name></tptz:Preset>');
  });

  it("GetPresets answers an empty list when the device has no presets", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    const xml = await route(server, soap("<tptz:GetPresets/>"));
    expect(xml).toContain("<tptz:GetPresetsResponse></tptz:GetPresetsResponse>");
  });

  it("GotoPreset forwards a known token as a Preset movement", async () => {
    const commands: any[] = [];
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ getPtzPresets: () => ({ "2": "Gate" }), ptzCommand: (c) => commands.push(c) }),
    );
    const xml = await route(
      server,
      soap("<tptz:GotoPreset><tptz:ProfileToken>profile_0</tptz:ProfileToken><tptz:PresetToken>2</tptz:PresetToken></tptz:GotoPreset>"),
    );
    expect(xml).toContain("GotoPresetResponse");
    expect(commands).toEqual([{ movement: "Preset", preset: "2" }]);
  });

  it("GotoPreset answers a fault for an unknown token and sends nothing", async () => {
    const commands: any[] = [];
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ getPtzPresets: () => ({ "2": "Gate" }), ptzCommand: (c) => commands.push(c) }),
    );
    const xml = await route(
      server,
      soap("<tptz:GotoPreset><tptz:ProfileToken>profile_0</tptz:ProfileToken><tptz:PresetToken>9</tptz:PresetToken></tptz:GotoPreset>"),
    );
    expect(xml).toContain("No such preset");
    expect(commands).toEqual([]);
  });
});

describe("PTZ home position", () => {
  it("GotoHomePosition forwards a Home movement", async () => {
    const commands: any[] = [];
    const server = new OnvifServer(quietConsole, makeConfig({ ptzCommand: (c) => commands.push(c) }));
    const xml = await route(
      server,
      soap("<tptz:GotoHomePosition><tptz:ProfileToken>profile_0</tptz:ProfileToken></tptz:GotoHomePosition>"),
    );
    expect(xml).toContain("GotoHomePositionResponse");
    expect(commands).toEqual([{ movement: "Home" }]);
  });

  it("the PTZ node advertises a fixed home position", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    const xml = await route(server, soap("<tptz:GetNodes/>"));
    expect(xml).toContain('FixedHomePosition="true"');
  });
});

describe("PTZ AbsoluteMove", () => {
  const absoluteMove = (position: string) =>
    soap(
      `<tptz:AbsoluteMove><tptz:ProfileToken>profile_0</tptz:ProfileToken><tptz:Position>${position}</tptz:Position></tptz:AbsoluteMove>`,
    );

  it("forwards both axes", async () => {
    const commands: any[] = [];
    const server = new OnvifServer(quietConsole, makeConfig({ ptzCommand: (c) => commands.push(c) }));
    const xml = await route(server, absoluteMove('<tt:PanTilt x="-0.206" y="-0.6"/>'));
    expect(xml).toContain("AbsoluteMoveResponse");
    expect(commands).toEqual([{ movement: "Absolute", pan: -0.206, tilt: -0.6 }]);
  });

  it("passes undefined (keep) for a missing axis instead of 0", async () => {
    const commands: any[] = [];
    const server = new OnvifServer(quietConsole, makeConfig({ ptzCommand: (c) => commands.push(c) }));
    await route(server, absoluteMove('<tt:PanTilt y="0.5"/>'));
    await route(server, absoluteMove('<tt:PanTilt x="0.25"/>'));
    expect(commands).toEqual([
      { movement: "Absolute", pan: undefined, tilt: 0.5 },
      { movement: "Absolute", pan: 0.25, tilt: undefined },
    ]);
  });

  it("keeps both axes when the request has no PanTilt", async () => {
    const commands: any[] = [];
    const server = new OnvifServer(quietConsole, makeConfig({ ptzCommand: (c) => commands.push(c) }));
    await route(server, absoluteMove('<tt:Zoom x="0"/>'));
    expect(commands).toEqual([{ movement: "Absolute", pan: undefined, tilt: undefined }]);
  });
});

describe("PTZ SetPreset / RemovePreset", () => {
  const setPreset = soap(
    "<tptz:SetPreset><tptz:ProfileToken>profile_0</tptz:ProfileToken><tptz:PresetName>Gate</tptz:PresetName></tptz:SetPreset>",
  );
  const removePreset = soap(
    "<tptz:RemovePreset><tptz:ProfileToken>profile_0</tptz:ProfileToken><tptz:PresetToken>3</tptz:PresetToken></tptz:RemovePreset>",
  );

  it("SetPreset saves through the device and answers the token it chose", async () => {
    const calls: any[] = [];
    const server = new OnvifServer(
      quietConsole,
      makeConfig({
        ptzSetPreset: async (token, name) => {
          calls.push({ token, name });
          return "3";
        },
      }),
    );
    const xml = await route(server, setPreset);
    expect(calls).toEqual([{ token: "", name: "Gate" }]);
    expect(xml).toContain("<tptz:SetPresetResponse><tptz:PresetToken>3</tptz:PresetToken></tptz:SetPresetResponse>");
  });

  it("SetPreset answers a fault when the device cannot save presets", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    expect(await route(server, setPreset)).toContain("Saving presets is not supported");
  });

  it("SetPreset answers a fault when saving fails", async () => {
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ ptzSetPreset: () => Promise.reject(new Error("full")) }),
    );
    expect(await route(server, setPreset)).toContain("Could not save preset");
  });

  it("RemovePreset removes through the device", async () => {
    const removed: string[] = [];
    const server = new OnvifServer(
      quietConsole,
      makeConfig({ ptzRemovePreset: async (token) => void removed.push(token) }),
    );
    const xml = await route(server, removePreset);
    expect(xml).toContain("RemovePresetResponse");
    expect(removed).toEqual(["3"]);
  });

  it("RemovePreset answers a fault when the device cannot remove presets", async () => {
    const server = new OnvifServer(quietConsole, makeConfig());
    expect(await route(server, removePreset)).toContain("Removing presets is not supported");
  });

  it("GetPresets is not mistaken for SetPreset", async () => {
    const server = new OnvifServer(
      quietConsole,
      makeConfig({
        getPtzPresets: () => ({ "1": "Door" }),
        ptzSetPreset: async () => {
          throw new Error("must not be called");
        },
      }),
    );
    expect(await route(server, soap("<tptz:GetPresets/>"))).toContain("GetPresetsResponse");
  });
});

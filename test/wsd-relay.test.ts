import { describe, expect, it } from "vitest";
import { buildWsDiscoveryRelayCommand } from "../src/ipAlias";

describe("WS-Discovery relay command", () => {
  it("joins the multicast group on the camera IP and forwards to Scrypted's ONVIF port", () => {
    expect(buildWsDiscoveryRelayCommand("10.0.0.50", "10.0.0.2", 18006)).toBe(
      "socat -T5 UDP4-RECVFROM:3702,ip-add-membership=239.255.255.250:10.0.0.50,reuseaddr,fork UDP4-SENDTO:10.0.0.2:18006",
    );
  });

  it("rejects values that could break the shell command", () => {
    expect(() => buildWsDiscoveryRelayCommand("10.0.0.50;rm", "10.0.0.2", 18006)).toThrow();
    expect(() => buildWsDiscoveryRelayCommand("10.0.0.50", "host;rm", 18006)).toThrow();
    expect(() => buildWsDiscoveryRelayCommand("10.0.0.50", "10.0.0.2", 70000)).toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { selectExposedStreams } from "../src/streamSelection";
import type { RtspStreamInfo } from "../src/types";

const stream = (name: string, size?: [number, number]): RtspStreamInfo => ({
  name,
  rtspUrl: `rtsp://scrypted/${name}`,
  ...(size ? { width: size[0], height: size[1] } : {}),
});

const PORTRAIT = { width: 960, height: 1280 };

describe("selectExposedStreams", () => {
  it("gives the snapshot size to a selected synthetic main stream", () => {
    const discovered = [stream("WebRTC"), stream("Stream protect")];
    const { streams } = selectExposedStreams(
      discovered,
      ["Stream protect"],
      PORTRAIT,
    );
    expect(streams).toEqual([{ ...stream("Stream protect"), ...PORTRAIT }]);
  });

  it("leaves the sub-stream unset, so Protect keeps two stream qualities", () => {
    const discovered = [stream("main.bcs"), stream("sub.bcs")];
    const { streams } = selectExposedStreams(discovered, [], {
      width: 2560,
      height: 1440,
    });
    expect(streams.map((s) => [s.width, s.height])).toEqual([
      [2560, 1440],
      [undefined, undefined],
    ]);
  });

  it("keeps a reported resolution over the snapshot's", () => {
    const discovered = [stream("main", [1920, 1080])];
    const { streams } = selectExposedStreams(discovered, [], PORTRAIT);
    expect(streams[0]).toMatchObject({ width: 1920, height: 1080 });
  });

  it("does not change the discovered streams", () => {
    const discovered = [stream("WebRTC"), stream("Stream protect")];
    selectExposedStreams(discovered, ["Stream protect"], PORTRAIT);
    expect(discovered[1].width).toBeUndefined();
  });

  it("falls back to the first two streams when a selection is unavailable", () => {
    const discovered = [stream("a"), stream("b"), stream("c")];
    const result = selectExposedStreams(discovered, ["gone"], null);
    expect(result.selectionUnavailable).toBe(true);
    expect(result.streams.map((s) => s.name)).toEqual(["a", "b"]);
  });

  it("caps a selection at two profiles, in discovery order", () => {
    const discovered = [stream("a"), stream("b"), stream("c")];
    const { streams } = selectExposedStreams(discovered, ["c", "b", "a"], null);
    expect(streams.map((s) => s.name)).toEqual(["a", "b"]);
  });
});

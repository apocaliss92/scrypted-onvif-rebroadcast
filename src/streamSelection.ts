import type { Resolution, RtspStreamInfo } from "./types";

export interface ExposedStreams {
  /** At most two: the MainStream profile, then the SubStream. */
  streams: RtspStreamInfo[];
  selectionUnavailable: boolean;
}

/**
 * The streams to publish as ONVIF profiles: the user's selection, or the first
 * two discovered. A MainStream without a resolution (such as a synthetic
 * stream) takes the snapshot's. Sub-streams never do: with both profiles the
 * same size, UniFi Protect merges them into a single stream quality.
 */
export function selectExposedStreams(
  discovered: RtspStreamInfo[],
  selected: string[],
  snapshot: Resolution | null = null,
): ExposedStreams {
  const chosen = discovered.filter((s) => selected.includes(s.name));
  const selectionUnavailable = selected.length > 0 && chosen.length === 0;
  const streams = (chosen.length > 0 ? chosen : discovered).slice(0, 2);
  const main = streams[0];
  if (main && !main.width && snapshot) {
    streams[0] = { ...main, width: snapshot.width, height: snapshot.height };
  }
  return { streams, selectionUnavailable };
}

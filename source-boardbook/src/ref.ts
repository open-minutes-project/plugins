/**
 * Refs: the meeting ID, plus what only the listing shows.
 */
import { recordingUrl, type Recording } from "./recordings.ts";

/**
 * What a ref holds: the meeting ID, plus the facts only the listing shows
 * (the agenda page names neither the committee nor a cancellation).
 */
export interface Ref {
  id: string;
  unit: string | null;
  cancelled: boolean;
  recording?: Recording | undefined;
  draft?: boolean | undefined;
}

/**
 * Writes a ref: `779383`, `544133?unit=4986`, `544133?unit=4986&cancelled`.
 *
 * @param row The listing row.
 * @returns The ref.
 */
export function formatRef(row: Ref): string {
  const params = [
    ...(row.unit === null ? [] : [`unit=${row.unit}`]),
    ...(row.cancelled ? ["cancelled"] : []),
    ...(row.draft ? ["draft"] : []),
    ...(row.recording
      ? [
          `${row.recording.stream ? "stream" : "video"}=${encodeURIComponent(row.recording.url)}`,
        ]
      : []),
  ];
  return params.length === 0 ? row.id : `${row.id}?${params.join("&")}`;
}

/**
 * Reads a ref written by {@link formatRef}.
 *
 * @param ref The ref.
 * @returns Its parts.
 */
export function parseRef(ref: string): Ref {
  const match = /^(\d+)(?:\?(.*))?$/u.exec(ref);
  if (match === null) {
    throw new Error(`invalid BoardBook ref "${ref}"`);
  }
  const params = new URLSearchParams(match[2] ?? "");
  const unit = params.get("unit");
  if (unit !== null && !/^\d+$/u.test(unit)) {
    throw new Error(`invalid BoardBook ref "${ref}"`);
  }
  const video = params.get("video") ?? params.get("stream");
  const recording = video === null ? undefined : recordingUrl(video);
  if (video !== null && !recording)
    throw new Error("invalid BoardBook ref recording");
  return {
    ...(recording
      ? { recording: { url: recording, stream: params.has("stream") } }
      : {}),
    ...(params.has("draft") ? { draft: true } : {}),
    id: match[1] ?? "",
    unit,
    cancelled: params.has("cancelled"),
  };
}

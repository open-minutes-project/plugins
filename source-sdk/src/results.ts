/**
 * What a plugin's methods return: records, and the raw payloads they came from.
 */
import { z } from "zod";

import { httpUrl } from "./primitives.ts";
import { meeting, meetingListing } from "./records.ts";

/**
 * An untouched response the plugin read, kept so records can be derived again
 * without fetching (GLOSSARY: raw payload). Text only: binary documents are
 * artifacts, not raw payloads.
 */
export const rawPayload = z.strictObject({
  url: httpUrl,
  /** The response's `Content-Type`. */
  mediaType: z.string().min(1),
  /**
   * The HTTP status, when it isn't 200. Return redirects and other non-200
   * responses the plugin acted on, so a replay sees what the plugin saw.
   */
  status: z.int().min(100).max(599).optional(),
  body: z.string(),
});
export type RawPayload = z.infer<typeof rawPayload>;

/** What `listMeetings` returns. */
export const listMeetingsResult = z
  .strictObject({
    meetings: z.array(meetingListing),
    raw: z.array(rawPayload).min(1),
  })
  .check((ctx) => {
    const refs = new Set<string>();
    for (const [i, m] of ctx.value.meetings.entries()) {
      if (refs.has(m.ref)) {
        ctx.issues.push({
          code: "custom",
          input: m.ref,
          path: ["meetings", i, "ref"],
          message: `duplicate ref "${m.ref}"`,
        });
      }
      refs.add(m.ref);
    }
  });
export type ListMeetingsResult = z.infer<typeof listMeetingsResult>;

/** What `getMeeting` returns. */
export const getMeetingResult = z.strictObject({
  meeting,
  raw: z.array(rawPayload).min(1),
});
export type GetMeetingResult = z.infer<typeof getMeetingResult>;

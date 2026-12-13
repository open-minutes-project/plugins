/**
 * Normalized records that plugins return, as Zod schemas. The host validates
 * every plugin result against these before storing anything, and the
 * conformance suite checks plugins against them. Field names follow
 * GLOSSARY.md and the ADRs in docs/adr.
 */
import { z } from "zod";

import {
  externalIdentifier,
  extras,
  httpUrl,
  timeZone,
  utcInstant,
} from "./primitives.ts";

/** Meeting status (ADR 0003). Never `held` because the date has passed. */
export const meetingStatus = z.enum([
  "scheduled",
  "held",
  "cancelled",
  "rescheduled",
]);
export type MeetingStatus = z.infer<typeof meetingStatus>;

/** Artifact type (ADR 0004). */
export const artifactType = z.enum([
  "agenda",
  "packet",
  "minutes",
  "attachment",
  "video",
  "audio",
  "transcript",
]);
export type ArtifactType = z.infer<typeof artifactType>;

/**
 * A recurring subject an agenda item belongs to (ADR 0005). Only emit one when
 * the source gives a durable reference, never by matching similar titles.
 */
export const matter = z.strictObject({
  identifiers: z.array(externalIdentifier).min(1),
  title: z.string().trim().min(1).optional(),
});
export type Matter = z.infer<typeof matter>;

/** One entry on one meeting's agenda (ADR 0005). */
export const agendaItem = z
  .strictObject({
    /**
     * Unique within the meeting, so artifacts can point at the item. Not stored
     * as an identity; use `identifiers` for that.
     */
    key: z.string().min(1),
    /** The source's own IDs for the item, when it has them. */
    identifiers: z.array(externalIdentifier).optional(),
    /** Position as the source numbers it, e.g. `"5.b"`. */
    order: z.string().trim().min(1).optional(),
    title: z.string().trim().min(1),
    description: z.string().trim().min(1).optional(),
    /** In a joint session, the body acting on this item. */
    body: externalIdentifier.optional(),
    /** Part of a closed (executive) session. */
    closed: z.boolean().optional(),
    /**
     * The words citing the legal authority for a closed part of a meeting,
     * as written (see `findCitationText`), when the meeting as a whole is
     * open.
     */
    closedAuthority: z.string().trim().min(1).optional(),
    matter: matter.optional(),
    extras: extras.optional(),
  })
  .check((ctx) => {
    const item = ctx.value;
    if (item.closedAuthority !== undefined && item.closed !== true) {
      ctx.issues.push({
        code: "custom",
        input: item.closedAuthority,
        path: ["closedAuthority"],
        message: "closedAuthority needs closed: true",
      });
    }
  });
export type AgendaItem = z.infer<typeof agendaItem>;

/**
 * An artifact's content, when it lives inside a page instead of at its own URL
 * (e.g. minutes written as HTML on the meeting page). The host hashes and
 * stores this instead of downloading `url`.
 */
export const inlineContent = z.strictObject({
  mediaType: z.string().regex(/^[a-z]+\/[a-z0-9.+-]+$/u),
  text: z.string().min(1),
});

/** A published record of a meeting (ADR 0004). */
export const artifact = z
  .strictObject({
    type: artifactType,
    /** The body's own label, e.g. "Draft minutes" or "Notes". */
    title: z.string().trim().min(1),
    /** Where the artifact is published. Used to version and dedup it. */
    url: httpUrl,
    /** Orders several artifacts of one type, e.g. a recording in two parts. */
    sequence: z.int().nonnegative().optional(),
    /** `key` of the agenda item this belongs to (e.g. a staff report). */
    agendaItemKey: z.string().min(1).optional(),
    /** In a joint session, the body this artifact is for. */
    body: externalIdentifier.optional(),
    /** Expected media type, if the source says, e.g. `application/pdf`. */
    mediaType: z
      .string()
      .regex(/^[a-z]+\/[a-z0-9.+-]+$/u)
      .optional(),
    /** Minutes only: `draft` until approved. */
    stage: z.enum(["draft", "approved"]).optional(),
    /** Transcripts only: who made the text. */
    origin: z.enum(["official", "platform_captions", "machine"]).optional(),
    inline: inlineContent.optional(),
    extras: extras.optional(),
  })
  .check((ctx) => {
    const a = ctx.value;
    if (a.stage !== undefined && a.type !== "minutes") {
      ctx.issues.push({
        code: "custom",
        input: a.stage,
        path: ["stage"],
        message: "stage is only for minutes",
      });
    }
    if (a.type === "transcript" && a.origin === undefined) {
      ctx.issues.push({
        code: "custom",
        input: a,
        path: ["origin"],
        message: "transcripts need an origin",
      });
    }
    if (a.origin !== undefined && a.type !== "transcript") {
      ctx.issues.push({
        code: "custom",
        input: a.origin,
        path: ["origin"],
        message: "origin is only for transcripts",
      });
    }
  });
export type Artifact = z.infer<typeof artifact>;

/**
 * Where to call `getMeeting` for a meeting, plus what a listing already says
 * about it. `ref` is opaque to the host: a URL path, a platform ID, or a
 * plugin-defined prefix such as `library:{folder}:{date}:{session}` when one plugin reads a
 * source in two ways.
 */
export const meetingListing = z.strictObject({
  ref: z.string().min(1),
  title: z.string().trim().min(1).optional(),
  start: utcInstant.optional(),
  status: meetingStatus.optional(),
  /** Bodies convened, if listed: the host skips unmapped ones unread. */
  bodies: z.array(externalIdentifier).min(1).optional(),
});
export type MeetingListing = z.infer<typeof meetingListing>;

/** One convening of one or more bodies (ADR 0003), with its records. */
export const meeting = z
  .strictObject({
    /** The `ref` this meeting was fetched with. */
    ref: z.string().min(1),
    /** At least one stable ID, used to find the meeting on re-import. */
    identifiers: z.array(externalIdentifier).min(1),
    /**
     * Every body convened. A joint session lists each one. The host maps these
     * to bodies through the source's configuration.
     */
    bodies: z.array(externalIdentifier).min(1),
    title: z.string().trim().min(1),
    status: meetingStatus,
    /** For `rescheduled`: the ref of the replacement meeting, when known. */
    rescheduledTo: z.string().min(1).optional(),
    start: utcInstant,
    end: utcInstant.optional(),
    /** Time zone of the meeting place. */
    timeZone,
    location: z.string().trim().min(1).optional(),
    /** The whole meeting is a closed (executive) session. */
    closed: z.boolean(),
    /**
     * The words citing the legal authority for a closed session, as written,
     * e.g. "Convened under ORS 192.660 (2)(f)". The host reads the statutes
     * in the meeting's state style (`@pma/legal`) and keeps the rest as text.
     */
    closedAuthority: z.string().trim().min(1).optional(),
    /** The page a person would open to see this meeting at the source. */
    sourceUrl: httpUrl,
    agendaItems: z.array(agendaItem),
    artifacts: z.array(artifact),
    extras: extras.optional(),
  })
  .check((ctx) => {
    const m = ctx.value;
    const keys = new Set<string>();
    for (const [i, item] of m.agendaItems.entries()) {
      if (keys.has(item.key)) {
        ctx.issues.push({
          code: "custom",
          input: item.key,
          path: ["agendaItems", i, "key"],
          message: `duplicate agenda item key "${item.key}"`,
        });
      }
      keys.add(item.key);
    }
    for (const [i, a] of m.artifacts.entries()) {
      if (a.agendaItemKey !== undefined && !keys.has(a.agendaItemKey)) {
        ctx.issues.push({
          code: "custom",
          input: a.agendaItemKey,
          path: ["artifacts", i, "agendaItemKey"],
          message: `no agenda item with key "${a.agendaItemKey}"`,
        });
      }
    }
    if (m.end !== undefined && m.end < m.start) {
      ctx.issues.push({
        code: "custom",
        input: m.end,
        path: ["end"],
        message: "end is before start",
      });
    }
    if (m.rescheduledTo !== undefined && m.status !== "rescheduled") {
      ctx.issues.push({
        code: "custom",
        input: m.rescheduledTo,
        path: ["rescheduledTo"],
        message: "rescheduledTo is only for rescheduled meetings",
      });
    }
    if (m.closedAuthority !== undefined && !m.closed) {
      ctx.issues.push({
        code: "custom",
        input: m.closedAuthority,
        path: ["closedAuthority"],
        message: "closedAuthority needs closed: true",
      });
    }
  });
export type Meeting = z.infer<typeof meeting>;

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

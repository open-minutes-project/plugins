/**
 * The Legistar Web API responses this plugin reads, as schemas, and the one
 * way it fetches them. Objects are loose: Legistar adds fields over time, and
 * only the ones read here must keep their shape.
 */
import { HttpError, z, type RawPayload } from "@pma/source-sdk";

import type { Ctx } from "./config.ts";

const text = z.string().nullish();
const flag = z.number().int().nullish();

export const bodySchema = z.looseObject({
  BodyId: z.number().int(),
  BodyName: z.string().trim().min(1),
  BodyActiveFlag: flag,
  BodyMeetFlag: flag,
});
export type LegistarBody = z.infer<typeof bodySchema>;

export const eventSchema = z.looseObject({
  EventId: z.number().int(),
  EventGuid: text,
  EventBodyId: z.number().int(),
  EventBodyName: z.string().trim().min(1),
  /** Local date at midnight, e.g. `2026-12-04T00:00:00`. */
  EventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}T/u),
  /** Local time as written, e.g. `2:00 PM`. */
  EventTime: text,
  EventAgendaStatusName: text,
  EventMinutesStatusName: text,
  EventLocation: text,
  EventAgendaFile: text,
  EventMinutesFile: text,
  EventComment: text,
  EventVideoPath: text,
  EventInSiteURL: text,
});
export type LegistarEvent = z.infer<typeof eventSchema>;

export const attachmentSchema = z.looseObject({
  MatterAttachmentId: z.number().int(),
  MatterAttachmentName: text,
  MatterAttachmentHyperlink: text,
  MatterAttachmentFileName: text,
});
export type LegistarAttachment = z.infer<typeof attachmentSchema>;

export const eventItemSchema = z.looseObject({
  EventItemId: z.number().int(),
  EventItemAgendaSequence: z.number().int().nullish(),
  EventItemMinutesSequence: z.number().int().nullish(),
  EventItemAgendaNumber: text,
  EventItemTitle: text,
  EventItemAgendaNote: text,
  EventItemActionName: text,
  EventItemPassedFlagName: text,
  EventItemTally: text,
  EventItemMover: text,
  EventItemSeconder: text,
  EventItemConsent: flag,
  EventItemMatterId: z.number().int().nullish(),
  EventItemMatterFile: text,
  EventItemMatterName: text,
  EventItemMatterType: text,
  EventItemMatterStatus: text,
  EventItemMatterAttachments: z.array(attachmentSchema).nullish(),
});
export type LegistarEventItem = z.infer<typeof eventItemSchema>;

/**
 * Fetches a Web API URL as JSON. The API answers XML to browsers' `Accept`
 * headers, so this asks for JSON explicitly.
 *
 * @param ctx Context.
 * @param url The URL.
 * @param schema What the body must look like.
 * @returns The parsed body and its raw payload.
 */
export async function getJson<T>(
  ctx: Ctx,
  url: string,
  schema: z.ZodType<T>,
): Promise<{ data: T; raw: RawPayload }> {
  const response = await ctx.fetch(url, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    throw new HttpError(url, response.status);
  }
  const body = await response.text();
  const mediaType =
    response.headers.get("content-type") ?? "application/octet-stream";
  const data = schema.parse(JSON.parse(body));
  return { data, raw: { url, mediaType, body } };
}

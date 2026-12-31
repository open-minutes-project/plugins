/**
 * Finding a meeting's minutes, which BoardBook keeps in one of two forms.
 */
import { HttpError, type Artifact, type RawPayload } from "@pma/source-sdk";

import { fileUrl, url, type Ctx } from "./config.ts";
import { hasGeneratedMinutes, parseCustomMinutes } from "./pages.ts";

/**
 * Fetches a page that answers 200 when a document exists and redirects when
 * it doesn't.
 *
 * @param ctx Context.
 * @param href The URL.
 * @returns The page, or no text on a redirect, and its raw payload.
 */
async function fetchUnlessRedirected(
  ctx: Ctx,
  href: string,
): Promise<{ text?: string; raw: RawPayload }> {
  const response = await ctx.fetch(href, { redirect: "manual" });
  const mediaType =
    response.headers.get("content-type") ?? "application/octet-stream";
  // A browser-style fetch hides a redirect's status and says 0.
  const status = response.status === 0 ? 302 : response.status;
  if (status >= 300 && status < 400) {
    await response.body?.cancel();
    // Kept, so a replay sees that there were no minutes.
    return { raw: { url: href, mediaType, status, body: "" } };
  }
  if (!response.ok) {
    throw new HttpError(href, response.status);
  }
  const text = await response.text();
  return { text, raw: { url: href, mediaType, body: text } };
}

/**
 * The minutes artifact. Only the meeting's own minutes count. Drafts for
 * prior meetings on a consent agenda remain attachments.
 * @param draft Whether the listing labels these minutes as a draft.
 * @param href The PDF's URL.
 * @returns The artifact.
 */
function minutes(draft: boolean, href: string): Artifact {
  return {
    type: "minutes",
    title: "Minutes",
    url: href,
    mediaType: "application/pdf",
    stage: draft ? "draft" : "approved",
  };
}

/**
 * Finds a meeting's minutes. BoardBook has two kinds: a file uploaded as
 * "custom minutes", or minutes written in BoardBook, downloaded as a PDF it
 * generates. Both pages redirect to the listing when there are none.
 *
 * @param ctx Context.
 * @param id Meeting ID.
 * @param draft Whether the listing labels the minutes as a draft.
 * @returns The minutes artifact (if any) and raw payloads read.
 */
export async function findMinutes(
  ctx: Ctx,
  id: string,
  draft = false,
): Promise<{ artifact?: Artifact; raw: RawPayload[] }> {
  const { config } = ctx;
  const custom = await fetchUnlessRedirected(
    ctx,
    url(config, `/Documents/CustomMinutesForMeeting/{org}?meeting=${id}`),
  );
  if (custom.text !== undefined) {
    const fileId = parseCustomMinutes(custom.text);
    return {
      artifact: minutes(
        draft,
        fileUrl(config, { id: fileId, name: "Minutes" }),
      ),
      raw: [custom.raw],
    };
  }
  const generated = await fetchUnlessRedirected(
    ctx,
    url(config, `/Public/Minutes/{org}?meeting=${id}`),
  );
  const raw = [custom.raw, generated.raw];
  if (generated.text === undefined) {
    return { raw };
  }
  if (!hasGeneratedMinutes(generated.text, id)) {
    ctx.log.warn("minutes page has no download", { meeting: id });
    return { raw };
  }
  return {
    artifact: minutes(
      draft,
      url(config, `/Public/DownloadMinutes/{org}?meeting=${id}`),
    ),
    raw,
  };
}

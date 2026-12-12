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
 * @returns The page and its raw payload, or undefined on a redirect.
 */
async function fetchUnlessRedirected(
  ctx: Ctx,
  href: string,
): Promise<{ text: string; raw: RawPayload } | undefined> {
  const response = await ctx.fetch(href, { redirect: "manual" });
  if (
    (response.type as string) === "opaqueredirect" ||
    (response.status >= 300 && response.status < 400)
  ) {
    await response.body?.cancel();
    return undefined;
  }
  if (!response.ok) {
    throw new HttpError(href, response.status);
  }
  const text = await response.text();
  const mediaType =
    response.headers.get("content-type") ?? "application/octet-stream";
  return { text, raw: { url: href, mediaType, body: text } };
}

/**
 * The minutes artifact. Minutes appear on a BoardBook meeting once the board
 * approves them; drafts are attached to the approving meeting's consent agenda
 * instead.
 *
 * @param href The PDF's URL.
 * @returns The artifact.
 */
function minutes(href: string): Artifact {
  return {
    type: "minutes",
    title: "Minutes",
    url: href,
    mediaType: "application/pdf",
    stage: "approved",
  };
}

/**
 * Finds a meeting's minutes. BoardBook has two kinds: a file uploaded as
 * "custom minutes", or minutes written in BoardBook, downloaded as a PDF it
 * generates. Both pages redirect to the listing when there are none.
 *
 * @param ctx Context.
 * @param id Meeting ID.
 * @returns The minutes artifact (if any) and raw payloads read.
 */
export async function findMinutes(
  ctx: Ctx,
  id: string,
): Promise<{ artifact?: Artifact; raw: RawPayload[] }> {
  const { config } = ctx;
  const custom = await fetchUnlessRedirected(
    ctx,
    url(config, `/Documents/CustomMinutesForMeeting/{org}?meeting=${id}`),
  );
  if (custom !== undefined) {
    const fileId = parseCustomMinutes(custom.text);
    return {
      artifact: minutes(fileUrl(config, { id: fileId, name: "Minutes" })),
      raw: [custom.raw],
    };
  }
  const generated = await fetchUnlessRedirected(
    ctx,
    url(config, `/Public/Minutes/{org}?meeting=${id}`),
  );
  if (generated === undefined || !hasGeneratedMinutes(generated.text, id)) {
    return { raw: generated === undefined ? [] : [generated.raw] };
  }
  return {
    artifact: minutes(
      url(config, `/Public/DownloadMinutes/{org}?meeting=${id}`),
    ),
    raw: [generated.raw],
  };
}

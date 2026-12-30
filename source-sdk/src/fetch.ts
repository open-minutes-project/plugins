/**
 * Fetch helpers for plugins, and a replaying `fetch` for fixtures and re-parses.
 */
import type { PluginContext, PluginFetch } from "./plugin.ts";
import type { RawPayload } from "./results.ts";
import { tidyText } from "./text.ts";

/** A source answered with a status outside 200–299. */
export class HttpError extends Error {
  readonly status: number;
  readonly url: string;

  /**
   * @param url The URL requested.
   * @param status The response status.
   */
  constructor(url: string, status: number) {
    super(`GET ${url} returned ${status}`);
    this.name = "HttpError";
    this.url = url;
    this.status = status;
  }
}

/** A text response and the raw payload to return for it. */
export interface TextResponse {
  text: string;
  raw: RawPayload;
}

/**
 * Fetches a URL through the host's `fetch` and reads it as text, keeping the
 * raw payload. Throws {@link HttpError} for non-2xx responses.
 *
 * @param ctx The plugin context.
 * @param url The URL to fetch.
 * @param init Request options, such as an `accept` header.
 * @returns The body and its raw payload.
 */
export async function fetchText(
  ctx: Pick<PluginContext<unknown>, "fetch">,
  url: string | URL,
  init?: RequestInit,
): Promise<TextResponse> {
  const href = String(url);
  const response = await ctx.fetch(href, init);
  if (!response.ok) {
    throw new HttpError(href, response.status);
  }
  const text = await response.text();
  const mediaType =
    response.headers.get("content-type") ?? "application/octet-stream";
  return { text, raw: { url: href, mediaType, body: text } };
}

/** A parsed JSON response and the raw payload to return for it. */
export interface JsonResponse {
  /** Parsed but not validated: check its shape before use. */
  data: unknown;
  raw: RawPayload;
}

/**
 * Fetches a URL through the host's `fetch` and parses it as JSON, keeping the
 * raw payload. Throws {@link HttpError} for non-2xx responses, and an error
 * naming the URL when the body isn't JSON.
 *
 * @param ctx The plugin context.
 * @param url The URL to fetch.
 * @param init Request options, such as an `accept` header.
 * @returns The parsed body and its raw payload.
 */
export async function fetchJson(
  ctx: Pick<PluginContext<unknown>, "fetch">,
  url: string | URL,
  init?: RequestInit,
): Promise<JsonResponse> {
  const { text, raw } = await fetchText(ctx, url, init);
  try {
    return { data: JSON.parse(text) as unknown, raw };
  } catch (error) {
    // Often an error page with status 200, so its first words help.
    const start = tidyText(text).slice(0, 100);
    throw new Error(`GET ${raw.url} didn't return JSON: "${start}"`, {
      cause: error,
    });
  }
}

/** A saved response to replay. */
export interface SavedResponse {
  /** Defaults to 200. */
  status?: number;
  mediaType: string;
  body: string;
}

/** A `fetch` that answers only from saved responses, and what it was asked. */
export interface ReplayFetch {
  fetch: PluginFetch;
  /** URLs requested, in order, including ones with no saved response. */
  readonly requested: readonly string[];
}

/**
 * Builds a `fetch` that serves saved responses by exact URL and never touches
 * the network. Unknown URLs reject, naming the URL, so a missing fixture is
 * obvious. Used by the conformance suite, and by the host to re-derive records
 * from stored raw payloads.
 *
 * @param responses Saved responses keyed by URL.
 * @returns The fetch and a log of requested URLs.
 */
export function createReplayFetch(
  responses: ReadonlyMap<string, SavedResponse>,
): ReplayFetch {
  const requested: string[] = [];
  const replay: PluginFetch = (input, init) => {
    const url = String(input);
    requested.push(url);
    const method = init?.method?.toUpperCase() ?? "GET";
    if (method !== "GET") {
      return Promise.reject(
        new Error(`replay fetch only serves GET, got ${method} ${url}`),
      );
    }
    const saved = responses.get(url);
    if (saved === undefined) {
      return Promise.reject(new Error(`no saved response for ${url}`));
    }
    return Promise.resolve(
      new Response(saved.body, {
        status: saved.status ?? 200,
        headers: { "content-type": saved.mediaType },
      }),
    );
  };
  return { fetch: replay, requested };
}

/**
 * Turns raw payloads back into saved responses, to re-run a plugin's parser
 * without fetching again.
 *
 * @param raw Raw payloads from an earlier run.
 * @returns Saved responses keyed by URL.
 */
export function responsesFromRaw(
  raw: readonly RawPayload[],
): Map<string, SavedResponse> {
  return new Map(
    raw.map((r) => [
      r.url,
      {
        mediaType: r.mediaType,
        body: r.body,
        ...(r.status === undefined ? {} : { status: r.status }),
      },
    ]),
  );
}

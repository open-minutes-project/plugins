/**
 * Records a conformance fixture by running the plugin against the live site
 * and saving every response it reads. Usage:
 *
 *     node plugins/source-boardbook/scripts/record-fixture.ts <fixture dir>
 *
 * The directory must hold a `fixture.json` with `config`, `now` and `range`
 * (and optionally `refs`); its `responses` map is rewritten.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { PluginContext } from "@pma/source-sdk";

import plugin, { type BoardBookConfig } from "../src/index.ts";

const dir = process.argv[2];
if (dir === undefined) {
  throw new Error("usage: record-fixture.ts <fixture dir>");
}
const manifestPath = join(dir, "fixture.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
  config: unknown;
  now: string;
  range: { from: string; to: string };
  refs?: string[];
  responses?: Record<string, unknown>;
};
const config = plugin.configSchema.parse(manifest.config);

const responses: Record<
  string,
  { file: string; mediaType: string; status?: number }
> = {};
await mkdir(join(dir, "responses"), { recursive: true });

/**
 * Names a saved response file after its URL.
 *
 * @param url The URL.
 * @param mediaType Its media type.
 * @returns A file name.
 */
function fileName(url: string, mediaType: string): string {
  const u = new URL(url);
  const path = u.pathname
    .split("/")
    .filter(Boolean)
    .slice(-2)
    .map((s) => s.replaceAll(/([a-z])([A-Z])/gu, "$1-$2"))
    .join("-");
  const base = `${path}${u.search.replaceAll(/[^\w]+/gu, "-")}`;
  const ext = mediaType.includes("xml")
    ? "xml"
    : mediaType.includes("html")
      ? "html"
      : "txt";
  return `responses/${base.toLowerCase().replace(/-$/u, "")}.${ext}`;
}

const fetchAndSave: PluginContext<BoardBookConfig>["fetch"] = async (
  input,
  init,
) => {
  const url = String(input);
  if (responses[url] !== undefined) {
    const saved = responses[url];
    const body = await readFile(join(dir, saved.file), "utf8");
    return new Response(saved.status === undefined ? body : null, {
      status: saved.status ?? 200,
      headers: { "content-type": saved.mediaType },
    });
  }
  await new Promise((resolve) => {
    setTimeout(resolve, 1000);
  });
  const response = await fetch(url, {
    ...init,
    headers: {
      "user-agent":
        "public-meetings-app (+https://github.com/htunnicliff/public-meetings-app)",
    },
  });
  const body = await response.text();
  const mediaType = response.headers.get("content-type") ?? "text/plain";
  const file = fileName(url, mediaType);
  await writeFile(join(dir, file), body);
  responses[url] =
    response.status === 200
      ? { file, mediaType }
      : { file, mediaType, status: response.status };
  console.log(response.status, url);
  return new Response(response.status === 200 ? body : null, {
    status: response.status,
    headers: { "content-type": mediaType },
  });
};

const ctx: PluginContext<BoardBookConfig> = {
  config,
  fetch: fetchAndSave,
  log: {
    debug: () => {},
    info: (m, f) => console.log(m, f),
    warn: (m, f) => console.warn(m, f),
    error: (m, f) => console.error(m, f),
  },
  cache: {
    get: async () => {},
    put: () => Promise.resolve(),
    delete: () => Promise.resolve(),
  },
  now: () => new Date(manifest.now),
};

const listing = await plugin.listMeetings(ctx, manifest.range);
// One at a time, to be polite to the site.
for (const ref of manifest.refs ?? listing.meetings.map((m) => m.ref)) {
  // oxlint-disable-next-line no-await-in-loop
  await plugin.getMeeting(ctx, ref);
}
manifest.responses = Object.fromEntries(
  Object.entries(responses).toSorted(([a], [b]) => a.localeCompare(b)),
);
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

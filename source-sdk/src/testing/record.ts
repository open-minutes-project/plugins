/**
 * Records a fixture: runs a plugin against the live site and saves every
 * response it reads. `pnpm record <fixture dir>` is the command for it.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { PluginFetch, SourcePlugin } from "../plugin.ts";
import type { DateRange } from "../primitives.ts";
import { parseConfig } from "../validate.ts";
import { FIXTURE_MANIFEST } from "./fixtures.ts";
import {
  createMemoryCache,
  createMemoryLogger,
  type LogLine,
} from "./memory.ts";

/** A saved response's entry in the manifest. */
interface SavedFile {
  file: string;
  mediaType: string;
  status?: number;
}

/** The parts of `fixture.json` the recorder reads or writes. */
interface Manifest {
  config: unknown;
  now: string;
  range: DateRange;
  refs?: string[];
  responses?: Record<string, SavedFile>;
}

const extensions = [
  ["json", "json"],
  ["html", "html"],
  ["xml", "xml"],
] as const;

/**
 * Names a response's file after its URL.
 *
 * @param url The URL.
 * @param mediaType Its media type.
 * @param taken Names already used.
 * @returns A path relative to the fixture, not taken yet.
 */
function fileName(
  url: string,
  mediaType: string,
  taken: ReadonlySet<string>,
): string {
  const { pathname, search } = new URL(url);
  const path = pathname
    .split("/")
    .filter(Boolean)
    .slice(-2)
    .join("-")
    .replaceAll(/([a-z])([A-Z])/gu, "$1-$2");
  const base =
    `${path}-${decodeURIComponent(search)}`
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, "-")
      .replaceAll(/^-|-$/gu, "")
      .slice(0, 100) || "index";
  const extension =
    extensions.find(([t]) => mediaType.includes(t))?.[1] ?? "txt";
  for (let n = 1; ; n += 1) {
    const name = `responses/${base}${n === 1 ? "" : `-${n}`}.${extension}`;
    if (!taken.has(name)) {
      return name;
    }
  }
}

/**
 * Wraps a `fetch` so each response is saved, and asked for only once.
 *
 * @param dir The fixture directory.
 * @param send The network.
 * @param responses Where to note each saved response, by URL.
 * @returns The `fetch` to hand the plugin.
 */
function savingFetch(
  dir: string,
  send: PluginFetch,
  responses: Map<string, SavedFile>,
): PluginFetch {
  const bodies = new Map<string, string>();
  return async (input, init) => {
    const url = String(input);
    let saved = responses.get(url);
    if (saved === undefined) {
      const response = await send(url, init);
      const { status } = response;
      const mediaType = response.headers.get("content-type") ?? "text/plain";
      const body = await response.text();
      const taken = new Set([...responses.values()].map((r) => r.file));
      saved = {
        file: fileName(url, mediaType, taken),
        mediaType,
        ...(status === 200 ? {} : { status }),
      };
      responses.set(url, saved);
      bodies.set(url, body);
      await writeFile(join(dir, saved.file), body);
    }
    return new Response(bodies.get(url) ?? "", {
      status: saved.status ?? 200,
      headers: { "content-type": saved.mediaType },
    });
  };
}

/**
 * Runs a plugin against the live site, saves every response it reads in the
 * fixture's `responses/`, and rewrites the manifest's `responses` map. Earlier
 * responses are deleted first.
 *
 * @param plugin The plugin.
 * @param dir The fixture directory. Its `fixture.json` must have `config`,
 *   `now` and `range`, and may have `refs`.
 * @param send The network: the polite `fetch`.
 * @returns What the plugin logged, and how many responses were saved.
 */
export async function recordFixture<Config>(
  plugin: SourcePlugin<Config>,
  dir: string,
  send: PluginFetch,
): Promise<{ logs: LogLine[]; saved: number }> {
  const path = join(dir, FIXTURE_MANIFEST);
  const manifest = JSON.parse(await readFile(path, "utf8")) as Manifest;
  const logs: LogLine[] = [];
  const responses = new Map<string, SavedFile>();
  const ctx = {
    config: parseConfig(plugin, manifest.config),
    fetch: savingFetch(dir, send, responses),
    log: createMemoryLogger(logs),
    cache: createMemoryCache(),
    now: () => new Date(manifest.now),
  };
  await rm(join(dir, "responses"), { recursive: true, force: true });
  await mkdir(join(dir, "responses"), { recursive: true });
  const { meetings } = await plugin.listMeetings(ctx, manifest.range);
  for (const ref of manifest.refs ?? meetings.map((m) => m.ref)) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time, to be polite
    await plugin.getMeeting(ctx, ref);
  }
  manifest.responses = Object.fromEntries(
    [...responses].toSorted(([a], [b]) => a.localeCompare(b)),
  );
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
  return { logs, saved: responses.size };
}

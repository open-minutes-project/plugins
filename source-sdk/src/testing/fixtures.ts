/**
 * Loads conformance fixtures from disk. Node only: this runs in tests, never
 * in a Worker.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { z } from "zod";

import type { SavedResponse } from "../fetch.ts";
import { dateRange, utcInstant } from "../primitives.ts";
import { formatIssues, ValidationError } from "../validate.ts";
import type { Fixture } from "./conformance.ts";

const manifest = z.strictObject({
  description: z.string().optional(),
  config: z.unknown(),
  invalidConfigs: z.array(z.unknown()).optional(),
  now: utcInstant,
  range: dateRange,
  refs: z.array(z.string().min(1)).optional(),
  responses: z.record(
    z.url(),
    z.strictObject({
      /** Path of the saved body, relative to the fixture directory. */
      file: z.string().min(1),
      mediaType: z.string().min(1),
      status: z.int().min(100).max(599).optional(),
    }),
  ),
});

/** File name of a fixture's manifest. */
export const FIXTURE_MANIFEST = "fixture.json";

/**
 * Reads one fixture directory: a `fixture.json` manifest plus the response
 * bodies it names.
 *
 * @param dir The fixture directory.
 * @returns The fixture, named after its directory.
 */
export async function loadFixture(dir: string): Promise<Fixture> {
  const manifestPath = join(dir, FIXTURE_MANIFEST);
  const parsed = manifest.safeParse(
    JSON.parse(await readFile(manifestPath, "utf8")),
  );
  if (!parsed.success) {
    throw new ValidationError(manifestPath, formatIssues(parsed.error));
  }
  const m = parsed.data;
  const responses = new Map<string, SavedResponse>(
    await Promise.all(
      Object.entries(m.responses).map(
        async ([url, saved]): Promise<[string, SavedResponse]> => {
          const body = await readFile(join(dir, saved.file), "utf8");
          return [
            url,
            saved.status === undefined
              ? { mediaType: saved.mediaType, body }
              : { mediaType: saved.mediaType, body, status: saved.status },
          ];
        },
      ),
    ),
  );
  const fixture: Fixture = {
    name: basename(dir),
    config: m.config,
    now: m.now,
    range: m.range,
    responses,
  };
  if (m.invalidConfigs !== undefined) {
    fixture.invalidConfigs = m.invalidConfigs;
  }
  if (m.refs !== undefined) {
    fixture.refs = m.refs;
  }
  return fixture;
}

/**
 * Reads every fixture directory directly inside `dir`, sorted by name.
 *
 * @param dir A directory of fixture directories.
 * @returns The fixtures.
 */
export async function loadFixtures(dir: string): Promise<Fixture[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const dirs = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .toSorted();
  return Promise.all(dirs.map((name) => loadFixture(join(dir, name))));
}

/**
 * The test every plugin runs over its fixtures: `@pma/source-sdk/testing/vitest`.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

import type { SourcePlugin } from "../plugin.ts";
import { runConformance, type ConformanceReport } from "./conformance.ts";
import { loadFixtures } from "./fixtures.ts";
import { stableJson } from "./memory.ts";

/**
 * The snapshots a run should match: always its output, and its warnings and
 * errors when it has any or had some before.
 *
 * @param dir The fixture's directory.
 * @param report The run.
 * @returns Each snapshot's file and content.
 */
async function snapshots(
  dir: string,
  report: ConformanceReport,
): Promise<[file: string, content: string][]> {
  const problems = report.logs.filter(
    (l) => l.level === "warn" || l.level === "error",
  );
  const files = await readdir(dir);
  const all: [string, string][] = [
    [join(dir, "output.json"), stableJson(report.output)],
  ];
  if (problems.length > 0 || files.includes("problems.json")) {
    all.push([join(dir, "problems.json"), stableJson(problems)]);
  }
  return all;
}

/**
 * Runs the conformance suite over a plugin's fixtures, and compares the output
 * with each fixture's snapshots: `output.json`, and `problems.json` for the
 * warnings and errors an import would report. A parser change shows up as a
 * diff there; review it, then accept it with `pnpm test -u`.
 *
 * @param plugin The plugin.
 * @param fixtures The directory of fixtures, usually
 *   `new URL("../fixtures/", import.meta.url)`.
 */
export function testFixtures<Config>(
  plugin: SourcePlugin<Config>,
  fixtures: URL,
): void {
  const dir = fileURLToPath(fixtures);
  describe(`${plugin.id} conformance`, async () => {
    const loaded = await loadFixtures(dir);
    test.each(loaded.map((f) => [f.name, f] as const))(
      "%s",
      async (name, fixture) => {
        const report = await runConformance(plugin, fixture);
        expect(report.failures).toEqual([]);
        expect(report.unusedResponses).toEqual([]);
        const saved = await snapshots(join(dir, name), report);
        await Promise.all(
          saved.map(([file, content]) =>
            expect(content).toMatchFileSnapshot(file),
          ),
        );
      },
    );
  });
}

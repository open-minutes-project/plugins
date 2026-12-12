import { join } from "node:path";

import {
  loadFixtures,
  runConformance,
  stableJson,
} from "@pma/source-sdk/testing";
import { describe, expect, test } from "vitest";

import plugin from "./index.ts";

const fixturesDir = join(import.meta.dirname, "..", "fixtures");

describe("diligent-community plugin conformance", async () => {
  const fixtures = await loadFixtures(fixturesDir);

  test.each(fixtures.map((f) => [f.name, f] as const))(
    "%s",
    async (name, fixture) => {
      const report = await runConformance(plugin, fixture);
      expect(report.failures).toEqual([]);
      expect(report.unusedResponses).toEqual([]);
      // A parser change shows up as a diff here; review it, then update with
      // `pnpm test -u`.
      await expect(stableJson(report.output)).toMatchFileSnapshot(
        join(fixturesDir, name, "output.json"),
      );
      // Warnings and errors are what an import run reports to the admin.
      const problems = report.logs.filter((l) =>
        ["warn", "error"].includes(l.level),
      );
      await expect(stableJson(problems)).toMatchFileSnapshot(
        join(fixturesDir, name, "problems.json"),
      );
    },
  );
});

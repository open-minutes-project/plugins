import { expect, test } from "vitest";
import { z } from "zod";

import { fetchText } from "../fetch.ts";
import type { PluginContext, SourcePlugin } from "../plugin.ts";
import { runConformance, type Fixture } from "./conformance.ts";

const LIST_URL = "https://example.gov/list";
const MEETING_URL = "https://example.gov/meetings/1";

const fixture: Fixture = {
  name: "case",
  config: {},
  now: "2026-12-12T00:00:00Z",
  range: { from: "2026-12-01", to: "2026-12-31" },
  responses: new Map([
    [LIST_URL, { mediaType: "text/html", body: "<ul>1</ul>" }],
    [MEETING_URL, { mediaType: "text/html", body: "<ol>Council</ol>" }],
  ]),
};

/**
 * A plugin whose way of reading a meeting's page can be replaced.
 *
 * @param read Reads the page.
 * @returns The plugin.
 */
function pluginReading(
  read: (ctx: PluginContext<unknown>, text: string) => Promise<void> | void,
): SourcePlugin<unknown> {
  return {
    id: "test",
    version: "1.0.0",
    configSchema: z.object({}),
    tenant: () => "test",
    async listMeetings(ctx) {
      const { text, raw } = await fetchText(ctx, LIST_URL);
      if (!text.startsWith("<ul>")) {
        throw new Error("not a listing");
      }
      await ctx.cache.put("listed", "yes");
      return { meetings: [{ ref: "1" }], raw: [raw] };
    },
    async getMeeting(ctx, ref) {
      const { text, raw } = await fetchText(ctx, MEETING_URL);
      await read(ctx, text);
      return {
        meeting: {
          ref,
          identifiers: [{ scheme: "test:meeting", value: ref }],
          bodies: [{ scheme: "test:body", value: "council" }],
          title: "Council",
          status: "scheduled",
          start: "2026-12-02T03:00:00Z",
          timeZone: "America/Los_Angeles",
          closed: false,
          sourceUrl: MEETING_URL,
          agendaItems: [],
          artifacts: [],
        },
        raw: [raw],
      };
    },
  };
}

/**
 * Throws unless a page is a meeting's.
 *
 * @param text The page.
 */
function requireMeeting(text: string): void {
  if (!text.startsWith("<ol>")) {
    throw new Error("not a meeting");
  }
}

test("fails a plugin that takes an error page for an empty meeting", async () => {
  const report = await runConformance(
    pluginReading(() => {}),
    fixture,
  );
  expect(report.failures).toEqual([
    `[case] getMeeting("1"): doesn't notice an error page at ${MEETING_URL}`,
  ]);
});

test("passes one that throws, or warns", async () => {
  const throwing = pluginReading((_ctx, text) => {
    requireMeeting(text);
  });
  const warning = pluginReading((ctx) => {
    ctx.log.warn("not a meeting");
  });
  const reports = await Promise.all(
    [throwing, warning].map((plugin) => runConformance(plugin, fixture)),
  );
  expect(reports.flatMap((r) => r.failures)).toEqual([]);
});

test("fails a meeting that needs more than its raw payloads", async () => {
  const plugin = pluginReading(async (ctx, text) => {
    requireMeeting(text);
    expect(await ctx.cache.get("listed"), "not listed").toBe("yes");
  });
  const report = await runConformance(plugin, fixture);
  expect(report.failures).toHaveLength(1);
  expect(report.failures[0]).toContain("can't be replayed");
});

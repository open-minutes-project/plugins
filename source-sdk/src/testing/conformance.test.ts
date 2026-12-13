import { describe, expect, test } from "vitest";
import { z } from "zod";

import { fetchJson } from "../fetch.ts";
import type { SourcePlugin } from "../plugin.ts";
import type { Meeting } from "../records.ts";
import { runConformance, type Fixture } from "./conformance.ts";
import { stableJson } from "./memory.ts";

const LIST_URL = "https://example.gov/list";
const MEETING_URL = "https://example.gov/meetings/1";

const fixture: Fixture = {
  name: "case",
  config: { tz: "America/Los_Angeles" },
  invalidConfigs: [{ tz: 3 }],
  now: "2026-12-12T00:00:00Z",
  range: { from: "2026-12-01", to: "2026-12-31" },
  responses: new Map([
    [LIST_URL, { mediaType: "application/json", body: '["1"]' }],
    [
      MEETING_URL,
      {
        mediaType: "application/json",
        body: '{"start":"2026-12-02T03:00:00Z"}',
      },
    ],
  ]),
};

type Overrides = Partial<
  Pick<SourcePlugin<{ tz: string }>, "id" | "listMeetings" | "getMeeting">
> & {
  meeting?: Partial<Meeting>;
};

/**
 * A small plugin that passes, with parts replaceable to make it fail.
 *
 * @param overrides Parts to replace.
 * @returns The plugin.
 */
function makePlugin(overrides: Overrides = {}): SourcePlugin<{ tz: string }> {
  return {
    id: overrides.id ?? "test",
    version: "1.0.0",
    configSchema: z.object({ tz: z.string() }),
    tenant: () => "test",
    listMeetings:
      overrides.listMeetings ??
      (async (ctx) => {
        const { raw } = await fetchJson(ctx, LIST_URL);
        return { meetings: [{ ref: "1" }], raw: [raw] };
      }),
    getMeeting:
      overrides.getMeeting ??
      (async (ctx, ref) => {
        const { data, raw } = await fetchJson(ctx, MEETING_URL);
        const { start } = data as { start: string };
        return {
          meeting: {
            ref,
            identifiers: [{ scheme: "test:meeting", value: ref }],
            bodies: [{ scheme: "test:body", value: "council" }],
            title: "Council",
            status: "scheduled",
            start,
            timeZone: ctx.config.tz,
            closed: false,
            sourceUrl: "https://example.gov/m/1",
            agendaItems: [],
            artifacts: [],
            ...overrides.meeting,
          },
          raw: [raw],
        };
      }),
  };
}

describe("runConformance", () => {
  test("passes a well-behaved plugin", async () => {
    const report = await runConformance(makePlugin(), fixture);
    expect(report.failures).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.unusedResponses).toEqual([]);
    expect(report.output?.meetings).toHaveProperty("1");
  });

  test("fails bad metadata and a config schema that accepts invalid settings", async () => {
    const plugin = {
      ...makePlugin({ id: "Not Kebab" }),
      configSchema: z.unknown(),
    };
    const report = await runConformance(plugin, fixture);
    expect(report.failures).toEqual([
      '[case] plugin id "Not Kebab" must be kebab-case',
      "[case] configSchema accepted invalidConfigs[0]",
    ]);
  });

  test("fails when the fixture config is rejected", async () => {
    const report = await runConformance(makePlugin(), {
      ...fixture,
      config: {},
    });
    expect(report.ok).toBe(false);
    expect(report.failures[0]).toContain("config for test is invalid");
  });
});

describe("runConformance: plugin boundary", () => {
  test("fails a plugin that uses the global fetch", async () => {
    const report = await runConformance(
      makePlugin({
        listMeetings: async () => {
          await fetch("https://example.gov/sneaky");
          return { meetings: [], raw: [] };
        },
      }),
      fixture,
    );
    expect(report.failures).toEqual([
      "[case] listMeetings: plugin called the global fetch for https://example.gov/sneaky; use ctx.fetch",
    ]);
  });

  test("fails invalid output, naming the field", async () => {
    const report = await runConformance(
      makePlugin({ meeting: { bodies: [] } }),
      fixture,
    );
    expect(report.failures).toHaveLength(1);
    expect(report.failures[0]).toContain("meeting.bodies");
  });

  test("fails raw payloads that were never fetched", async () => {
    const report = await runConformance(
      makePlugin({
        listMeetings: async (ctx) => {
          await fetchJson(ctx, LIST_URL);
          return {
            meetings: [{ ref: "1" }],
            raw: [
              {
                url: "https://example.gov/made-up",
                mediaType: "text/plain",
                body: "",
              },
            ],
          };
        },
      }),
      fixture,
    );
    expect(report.failures).toEqual([
      "[case] listMeetings: raw payload https://example.gov/made-up was never fetched",
    ]);
  });
});

describe("runConformance: output", () => {
  test("fails listed meetings outside the range, by local date", async () => {
    // 2026-12-01T07:00Z is still November 30 in Los Angeles.
    const report = await runConformance(
      makePlugin({ meeting: { start: "2026-12-01T07:00:00Z" } }),
      fixture,
    );
    expect(report.failures).toEqual([
      '[case] getMeeting("1"): starts on 2026-11-30, outside the listed range 2026-12-01..2026-12-31',
    ]);
  });

  test("fails nondeterministic output", async () => {
    let calls = 0;
    const report = await runConformance(
      makePlugin({
        meeting: {
          get title() {
            calls += 1;
            return `Council ${calls}`;
          },
        },
      }),
      fixture,
    );
    expect(report.failures).toEqual([
      "[case] output differs between two identical runs",
    ]);
  });

  test("reports thrown errors and unused responses", async () => {
    const report = await runConformance(
      makePlugin({
        getMeeting: () => Promise.reject(new Error("parse failed")),
      }),
      fixture,
    );
    expect(report.failures).toEqual(['[case] getMeeting("1"): parse failed']);
    expect(report.unusedResponses).toEqual([MEETING_URL]);
  });
});

describe("stableJson", () => {
  test("sorts keys at every depth but keeps array order", () => {
    expect(stableJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      stableJson({ a: [{ c: 2, d: 1 }], b: 1 }),
    );
    expect(stableJson([2, 1])).not.toBe(stableJson([1, 2]));
  });
});

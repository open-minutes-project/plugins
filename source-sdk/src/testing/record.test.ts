import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, test } from "vitest";
import { z } from "zod";

import { createReplayFetch, fetchText } from "../fetch.ts";
import { definePlugin } from "../plugin.ts";
import type { Meeting } from "../records.ts";
import { loadFixture } from "./fixtures.ts";
import { recordFixture } from "./record.ts";

const site = "https://example.gov";
const meeting: Meeting = {
  ref: "7",
  identifiers: [{ scheme: "recorded:meeting", value: "7" }],
  bodies: [{ scheme: "recorded:body", value: "council" }],
  title: "Council",
  status: "scheduled",
  start: "2026-12-02T03:00:00Z",
  timeZone: "America/Los_Angeles",
  closed: false,
  sourceUrl: site,
  agendaItems: [],
  artifacts: [],
};

const plugin = definePlugin({
  id: "recorded",
  version: "1.0.0",
  configSchema: z.strictObject({ body: z.string() }),
  tenant: () => "example",
  async listMeetings(ctx) {
    const { raw } = await fetchText(ctx, `${site}/list?page=1`);
    return { meetings: [{ ref: "7" }], raw: [raw] };
  },
  async getMeeting(ctx, ref) {
    await fetchText(ctx, `${site}/list?page=1`);
    await ctx.fetch(`${site}/Minutes/${ref}`, { redirect: "manual" });
    return { meeting, raw: [] };
  },
});

/** The live site: a listing, and a redirect where there are no minutes. */
const live = new Map([
  [`${site}/list?page=1`, { mediaType: "application/json", body: "[7]" }],
  [`${site}/Minutes/7`, { mediaType: "text/html", body: "", status: 302 }],
]);

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "record-"));
  await writeFile(
    join(dir, "fixture.json"),
    JSON.stringify({
      config: { body: "council" },
      now: "2026-12-12T20:00:00Z",
      range: { from: "2026-12-01", to: "2026-12-31" },
      responses: {},
    }),
  );
});
afterEach(() => rm(dir, { recursive: true }));

test("saves each response once, with its status, for loadFixture", async () => {
  const { fetch, requested } = createReplayFetch(live);
  const { saved } = await recordFixture(plugin, dir, fetch);
  expect(saved).toBe(2);
  expect(requested).toEqual([...live.keys()]);
  const fixture = await loadFixture(dir);
  expect(fixture.responses).toEqual(live);
  expect(await readFile(join(dir, "fixture.json"), "utf8")).toContain(
    "responses/list-page-1.json",
  );
});

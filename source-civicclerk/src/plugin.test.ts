import { createMemoryLogger, type LogLine } from "@pma/source-sdk/testing";
import { describe, expect, test } from "vitest";

import plugin from "./index.ts";

/**
 * A context whose fetch answers one URL with a JSON body.
 *
 * @param url The only URL it serves.
 * @param body The JSON response.
 * @returns The context.
 */
function contextServing(url: string, body: unknown) {
  return {
    config: { tenant: "oregoncityor", timeZone: "America/Los_Angeles" },
    fetch: (input: string | URL) =>
      Promise.resolve(
        String(input) === url
          ? Response.json(body)
          : new Response("not found", { status: 404 }),
      ),
    log: { debug() {}, info() {}, warn() {}, error() {} },
    cache: {
      get: () => Promise.resolve<string | undefined>(void 0),
      put: () => Promise.resolve(),
      delete: () => Promise.resolve(),
    },
    now: () => new Date("2026-12-19T06:00:00Z"),
  };
}

describe("detect", () => {
  test("reads the tenant from a portal or API URL", () => {
    expect(
      plugin.detect?.("https://oregoncityor.portal.civicclerk.com/"),
    ).toEqual({ tenant: "oregoncityor" });
    expect(
      plugin.detect?.(
        "https://VancouverWA.portal.civicclerk.com/event/1528/files",
      ),
    ).toEqual({ tenant: "vancouverwa" });
    expect(
      plugin.detect?.("https://wilsonvilleor.api.civicclerk.com/v1/Events"),
    ).toEqual({ tenant: "wilsonvilleor" });
  });

  test("ignores other hosts", () => {
    expect(plugin.detect?.("https://www.civicclerk.com/")).toBeUndefined();
    expect(
      plugin.detect?.("https://orcity.org/129/Agendas-Minutes"),
    ).toBeUndefined();
  });
});

describe("listBodies", () => {
  test("lists public event categories by name", async () => {
    const ctx = contextServing(
      "https://oregoncityor.api.civicclerk.com/v1/EventCategories",
      {
        "@odata.context":
          "https://oregoncityor.api.civicclerk.com/v1/$metadata#EventCategories",
        value: [
          { id: 27, categoryDesc: "Planning Commission", isPublic: 1 },
          { id: 26, categoryDesc: "City Commission", isPublic: 1 },
          { id: 99, categoryDesc: "Hidden", isPublic: 0 },
        ],
      },
    );
    await expect(plugin.listBodies?.(ctx)).resolves.toEqual([
      {
        identifier: { scheme: "civicclerk:category", value: "26" },
        name: "City Commission",
      },
      {
        identifier: { scheme: "civicclerk:category", value: "27" },
        name: "Planning Commission",
      },
    ]);
  });
});

describe("getMeeting", () => {
  test("rejects a ref that isn't an event ID", async () => {
    const ctx = contextServing("https://example.invalid", {});
    await expect(plugin.getMeeting(ctx, "id eq 1")).rejects.toThrow(
      "not a CivicClerk event ref",
    );
  });
});

test("listMeetings warns when it stops before the last page", async () => {
  const base = "https://oregoncityor.api.civicclerk.com/v1";
  const page = { value: [], "@odata.nextLink": `${base}/Events?page=again` };
  const logs: LogLine[] = [];
  const ctx = {
    ...contextServing("", {}),
    fetch: () => Promise.resolve(Response.json(page)),
    log: createMemoryLogger(logs),
  };
  await plugin.listMeetings(ctx, { from: "2026-12-01", to: "2026-12-31" });
  expect(logs[0]).toEqual({
    level: "warn",
    message: "stopped before the last page of events",
    fields: { pages: 50, events: 0 },
  });
});

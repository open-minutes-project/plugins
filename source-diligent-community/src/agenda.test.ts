import { describe, expect, test } from "vitest";

import { citedStatutes, isExecutiveSession } from "./agenda.ts";

describe("citedStatutes", () => {
  test("keeps the citing words for the host to read", () => {
    expect(
      citedStatutes(
        "Executive Session Pursuant to ORS 192.660(2)(e) & ORS 192.660 (2)(p)",
        "under ORS 192.660(2)(e)",
        "under ORS 192.660(2)(e)",
      ),
    ).toEqual([
      "Executive Session Pursuant to ORS 192.660(2)(e) & ORS 192.660 (2)(p)",
      "under ORS 192.660(2)(e)",
    ]);
  });

  test("finds nothing in open items", () => {
    expect(citedStatutes("Consent Agenda")).toEqual([]);
  });
});

test("isExecutiveSession", () => {
  expect(isExecutiveSession("Executive Session ORS 192.660(2)(i)")).toBe(true);
  expect(isExecutiveSession("Work Session")).toBe(false);
  expect(isExecutiveSession("Report on the executive session")).toBe(false);
});

import { describe, expect, test } from "vitest";

import plugin from "./index.ts";
import { formatRef, parseAgendaPath, parseRef } from "./paths.ts";

describe("parseAgendaPath", () => {
  test("reads Council agendas, which have no committee slug", () => {
    expect(parseAgendaPath("/council/agenda/2026/12/9")).toEqual({
      path: "/council/agenda/2026/12/9",
      body: "council",
      date: "2026-12-09",
    });
  });

  test("reads committee agendas and same-day suffixes", () => {
    expect(
      parseAgendaPath(
        "/council/agenda/climate-resilience-and-land-use-committee-january-15-2025-march-30-2026/2026/3/12-0",
      ),
    ).toMatchObject({
      body: "climate-resilience-and-land-use-committee-january-15-2025-march-30-2026",
      date: "2026-03-12",
    });
  });

  test("skips undated pages", () => {
    expect(parseAgendaPath("/council/agenda/all")).toBeUndefined();
    expect(
      parseAgendaPath("/council/agenda/public-works-committee"),
    ).toBeUndefined();
    expect(parseAgendaPath("/council/agenda/testimony-order")).toBeUndefined();
  });
});

describe("refs", () => {
  test("round-trip", () => {
    const ref = formatRef(
      "/council/agenda/committee-whole/2026/12/16",
      "26617",
    );
    expect(ref).toBe("/council/agenda/committee-whole/2026/12/16#26617");
    expect(parseRef(ref)).toMatchObject({
      path: { body: "committee-whole", date: "2026-12-16" },
      session: "26617",
    });
  });

  test("reject anything else", () => {
    expect(() => parseRef("/council/agenda/2026/12/16")).toThrow(
      "not a Portland session ref",
    );
    expect(() => parseRef("/meetings/bcc/business/2026-12-03#1")).toThrow(
      "not a Portland session ref",
    );
  });
});

describe("detect", () => {
  test("recognizes portland.gov council pages", () => {
    expect(plugin.detect?.("https://www.portland.gov/council/agenda")).toEqual({
      baseUrl: "https://www.portland.gov",
    });
    expect(plugin.detect?.("https://portland.gov/council/agenda/all")).toEqual({
      baseUrl: "https://www.portland.gov",
    });
  });

  test("ignores other sites and sections", () => {
    expect(plugin.detect?.("https://www.portland.gov/water")).toBeUndefined();
    expect(plugin.detect?.("https://www.clackamas.us/council")).toBeUndefined();
  });
});

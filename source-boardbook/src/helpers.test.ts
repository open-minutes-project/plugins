// cspell:ignore documentid
import { describe, expect, test } from "vitest";

import { splitItemText } from "./agenda.ts";
import { bodiesFor, configSchema } from "./config.ts";
import { parseBodies } from "./listing.ts";
import { parseAgenda, parseExtras } from "./pages.ts";
import { formatRef, parseRef } from "./ref.ts";
import { parseHeading } from "./text.ts";

describe("parseHeading", () => {
  test("reads a 12-hour time", () => {
    expect(
      parseHeading(
        "November 19, 2026 at 6:00 PM - North Clackamas School Board",
      ),
    ).toEqual({
      date: "2026-11-19",
      time: "18:00",
      title: "North Clackamas School Board",
    });
    expect(parseHeading("February 24, 2018 at 12:30 AM - A - B")).toEqual({
      date: "2018-02-24",
      time: "00:30",
      title: "A - B",
    });
  });

  test("keeps a time written as words, with any clock time in it", () => {
    expect(
      parseHeading(
        "October 14, 2025 5:30 pm OR directly following the preceding Executive Session - Executive Session",
      ),
    ).toEqual({
      date: "2025-10-14",
      time: "17:30",
      timeNote: "5:30 pm OR directly following the preceding Executive Session",
      title: "Executive Session",
    });
    expect(
      parseHeading(
        "June 23, 2026 Directly After Executive Session - Beaverton School Board Special Meeting",
      ),
    ).toEqual({
      date: "2026-06-23",
      timeNote: "Directly After Executive Session",
      title: "Beaverton School Board Special Meeting",
    });
    expect(parseHeading("June 2, 2026 at 6:30 p.m. - Board")).toEqual({
      date: "2026-06-02",
      time: "18:30",
      title: "Board",
    });
  });

  test("rejects anything else", () => {
    expect(() => parseHeading("Board Meeting")).toThrow(/unrecognized/u);
  });
});

describe("refs", () => {
  test("round-trip", () => {
    for (const row of [
      { id: "779383", unit: null, cancelled: false },
      { id: "544133", unit: "4986", cancelled: true },
      { id: "1", unit: null, cancelled: true },
    ]) {
      expect(parseRef(formatRef(row))).toEqual(row);
    }
    expect(formatRef({ id: "544133", unit: "4986", cancelled: true })).toBe(
      "544133?unit=4986&cancelled",
    );
  });

  test("reject junk", () => {
    expect(() => parseRef("abc")).toThrow(/invalid BoardBook ref/u);
    expect(() => parseRef("1?unit=x")).toThrow(/invalid BoardBook ref/u);
  });
});

describe("splitItemText", () => {
  test("splits time and number from the title", () => {
    expect(splitItemText("6:50 3. Strategic Plan Renewal")).toEqual({
      time: "6:50",
      order: "3",
      title: "Strategic Plan Renewal",
    });
    expect(splitItemText("B. Minutes - October 22, 2026")).toEqual({
      order: "B",
      title: "Minutes - October 22, 2026",
    });
    expect(splitItemText("OPEN SESSION")).toEqual({ title: "OPEN SESSION" });
  });
});

describe("bodiesFor", () => {
  const config = configSchema.parse({
    organization: 1564,
    timeZone: "America/Los_Angeles",
  });

  test("is the board or the committee", () => {
    expect(bodiesFor(config, null)).toEqual([
      { scheme: "boardbook:body", value: "1564" },
    ]);
    expect(bodiesFor(config, "4986")).toEqual([
      { scheme: "boardbook:body", value: "1564:unit:4986" },
    ]);
  });
});

describe("parseBodies", () => {
  test("reads the board and its committees", () => {
    const html = `<h1>North Clackamas School District Public View</h1>
      <select id='displayMeetingForUnit'>
        <option value='' selected=selected>[All Committees]
        <option value='4986' >Ad Hoc Committee
      </select>`;
    expect(
      parseBodies(
        html,
        configSchema.parse({
          organization: 1564,
          timeZone: "America/Los_Angeles",
        }),
      ),
    ).toEqual([
      {
        identifier: { scheme: "boardbook:body", value: "1564" },
        name: "North Clackamas School District",
      },
      {
        identifier: { scheme: "boardbook:body", value: "1564:unit:4986" },
        name: "Ad Hoc Committee",
      },
    ]);
  });
});

describe("parseExtras", () => {
  test.each(["Extras", "Supplemental Resources"])(
    "reads attachments from a %s page",
    (label) => {
      const html = `<input type="hidden" id="docType" value="${label}" />
        <main><a data-documentid="123"><span class="fileNameValue">Handout</span></a></main>`;
      expect(parseExtras(html)).toEqual([{ id: "123", name: "Handout" }]);
    },
  );

  test("rejects a different page type", () => {
    const html = '<input type="hidden" id="docType" value="Agenda" />';
    expect(() => parseExtras(html)).toThrow(/not an Extras page/u);
  });
});

const page = (rows: string): string =>
  `<div id="MeetingHeader">June 18, 2024 at 5:00 PM - Executive Session</div>
  <table class="agenda-items-section">${rows}</table>`;

describe("parseAgenda", () => {
  const heading = "<tr><th>Agenda</th></tr>";

  test("an agenda can be empty", () => {
    const html = page(`${heading}<tr><td></td></tr>`);
    expect(parseAgenda(html, "1").items).toEqual([]);
  });

  test("rows that can't be read are refused", () => {
    const html = page(`${heading}<tr class="new"></tr><tr class="new"></tr>`);
    expect(() => parseAgenda(html, "1")).toThrow("layout changed");
  });
});

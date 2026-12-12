import { describe, expect, test } from "vitest";

import { parseLibraryFileName } from "./filename.ts";

const parses = [
  [
    "01-16-24 City Council Work Session Agenda Packet.",
    { date: "2024-01-16", session: "work", kind: "packet", jointWith: [] },
  ],
  [
    "01-16-24 City Council Regular Session Minutes",
    {
      date: "2024-01-16",
      session: "regular",
      kind: "minutes",
      jointWith: [],
    },
  ],
  [
    "7_15_2025 City Council - Regular Session Agenda Packet.",
    { date: "2025-07-15", session: "regular", kind: "packet", jointWith: [] },
  ],
  [
    "04-15-25 City  Council Work Session Agenda Packet (Joint with Parks Advisory Committee) .",
    {
      date: "2025-04-15",
      session: "work",
      kind: "packet",
      jointWith: ["Parks Advisory Committee"],
    },
  ],
  [
    "01-30-25 City Council Special Meeting Minutes (Joint with NCSD)",
    {
      date: "2025-01-30",
      session: "special",
      kind: "minutes",
      jointWith: ["NCSD"],
    },
  ],
  [
    "09-17-24 City Council Work Session Minutespdf.",
    { date: "2024-09-17", session: "work", kind: "minutes", jointWith: [] },
  ],
  [
    "02-13-24 Planning Commission Agenda Packet",
    { date: "2024-02-13", session: "meeting", kind: "packet", jointWith: [] },
  ],
  [
    "03-04-25 City Council Work Session Minutes (Joint with Traffic and Public Safety Committee)",
    {
      date: "2025-03-04",
      session: "work",
      kind: "minutes",
      jointWith: ["Traffic and Public Safety Committee"],
    },
  ],
] as const;

const rejects = [
  "2025 Zoom Links",
  "City Council Agenda Packet",
  "02-30-24 City Council Minutes",
  "13-01-24 City Council Minutes",
  "01-16-24 City Council Presentation",
];

describe("parseLibraryFileName", () => {
  test.each(parses)("%s", (title, expected) => {
    expect(parseLibraryFileName(title)).toMatchObject(expected);
  });

  test("tidies the label", () => {
    expect(
      parseLibraryFileName("04-15-25 City  Council Regular Session Minutes.")
        ?.label,
    ).toBe("04-15-25 City Council Regular Session Minutes");
  });

  test.each(rejects)("rejects %s", (title) => {
    expect(parseLibraryFileName(title)).toBeUndefined();
  });
});

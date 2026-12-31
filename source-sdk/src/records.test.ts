import { describe, expect, test } from "vitest";

import { artifact, type Meeting } from "./records.ts";
import { getMeetingResult } from "./results.ts";
import { parseGetMeetingResult, ValidationError } from "./validate.ts";

const meeting: Meeting = {
  ref: "1",
  identifiers: [{ scheme: "test:meeting", value: "1" }],
  bodies: [{ scheme: "test:body", value: "council" }],
  title: "Council",
  status: "held",
  start: "2026-12-02T03:00:00Z",
  timeZone: "America/Los_Angeles",
  closed: false,
  sourceUrl: "https://example.gov/meetings/1",
  agendaItems: [{ key: "a", title: "Call to order" }],
  artifacts: [
    {
      type: "minutes",
      title: "Minutes",
      url: "https://example.gov/minutes.pdf",
      stage: "approved",
      agendaItemKey: "a",
    },
  ],
};
const raw = [
  {
    url: "https://example.gov/api/1",
    mediaType: "application/json",
    body: "{}",
  },
];

/**
 * Validation messages for a meeting.
 *
 * @param m The meeting to validate.
 * @returns Issue lines, empty when valid.
 */
function issues(m: unknown): string[] {
  try {
    parseGetMeetingResult({ meeting: m, raw });
    return [];
  } catch (error) {
    if (error instanceof ValidationError) {
      return [...error.issues];
    }
    throw error;
  }
}

describe("meeting", () => {
  test("accepts a valid meeting", () => {
    expect(getMeetingResult.safeParse({ meeting, raw }).success).toBe(true);
  });

  test("needs at least one body and identifier", () => {
    expect(issues({ ...meeting, bodies: [] })).toEqual([
      "meeting.bodies: Too small: expected array to have >=1 items",
    ]);
    expect(issues({ ...meeting, identifiers: [] })).toHaveLength(1);
  });

  test("rejects unknown fields, bad zones, and non-UTC times", () => {
    expect(issues({ ...meeting, unknownField: "red" })).toHaveLength(1);
    expect(issues({ ...meeting, timeZone: "Pacific Time" })).toEqual([
      "meeting.timeZone: not an IANA time zone",
    ]);
    expect(
      issues({ ...meeting, start: "2026-12-01T19:00:00-08:00" }),
    ).toHaveLength(1);
  });
});

describe("a start whose time is unknown", () => {
  test("is local midnight", () => {
    const start = "2026-12-01T08:00:00Z";
    expect(issues({ ...meeting, start, startTimeUnknown: true })).toEqual([]);
  });

  test("can't be another time", () => {
    expect(issues({ ...meeting, startTimeUnknown: true })).toEqual([
      "meeting.start: start must be local midnight when its time is unknown",
    ]);
  });
});

describe("meeting consistency", () => {
  test("checks references inside the meeting", () => {
    expect(
      issues({
        ...meeting,
        agendaItems: [meeting.agendaItems[0], { key: "a", title: "Again" }],
        artifacts: [{ ...meeting.artifacts[0], agendaItemKey: "zzz" }],
      }),
    ).toEqual([
      'meeting.agendaItems.1.key: duplicate agenda item key "a"',
      'meeting.artifacts.0.agendaItemKey: no agenda item with key "zzz"',
    ]);
  });

  test("checks status-dependent fields", () => {
    expect(issues({ ...meeting, rescheduledTo: "2" })).toHaveLength(1);
    expect(
      issues({ ...meeting, status: "rescheduled", rescheduledTo: "2" }),
    ).toEqual([]);
    expect(
      issues({ ...meeting, closedAuthority: "ORS 192.660(2)(e)" }),
    ).toHaveLength(1);
    expect(
      issues({
        ...meeting,
        agendaItems: [
          { key: "a", title: "Executive session", closedAuthority: "ORS" },
        ],
        artifacts: [],
      }),
    ).toEqual([
      "meeting.agendaItems.0.closedAuthority: closedAuthority needs closed: true",
    ]);
    expect(issues({ ...meeting, end: "2026-12-02T02:00:00Z" })).toEqual([
      "meeting.end: end is before start",
    ]);
  });

  test("needs a raw payload", () => {
    expect(getMeetingResult.safeParse({ meeting, raw: [] }).success).toBe(
      false,
    );
  });
});

describe("artifact", () => {
  const base = { title: "x", url: "https://example.gov/x" };

  test("stage is only for minutes", () => {
    expect(
      artifact.safeParse({ ...base, type: "agenda", stage: "draft" }).success,
    ).toBe(false);
    expect(
      artifact.safeParse({ ...base, type: "minutes", stage: "draft" }).success,
    ).toBe(true);
  });

  test("transcripts carry an origin, and only they do", () => {
    expect(artifact.safeParse({ ...base, type: "transcript" }).success).toBe(
      false,
    );
    expect(
      artifact.safeParse({ ...base, type: "transcript", origin: "machine" })
        .success,
    ).toBe(true);
    expect(
      artifact.safeParse({ ...base, type: "video", origin: "machine" }).success,
    ).toBe(false);
  });

  test("only http(s) URLs", () => {
    expect(
      artifact.safeParse({ ...base, type: "agenda", url: "file:///etc/passwd" })
        .success,
    ).toBe(false);
  });
});

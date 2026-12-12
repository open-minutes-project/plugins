// cspell:ignore OUYR
import { describe, expect, test } from "vitest";

import { jointBodiesInTitle, matchJointBody } from "./bodies.ts";
import {
  isDocument,
  parseYouTube,
  resolveHref,
  typeFromLabel,
} from "./links.ts";

const page = "https://www.clackamas.us/meetings/bcc/business/2026-12-03";

describe("resolveHref", () => {
  test("moves dochub links to docs, so one file has one URL", () => {
    const url = resolveHref(
      "http://dochub.clackamas.us/documents/drupal/d83c8d9a-49bf-419b-8382-36b8cb14ebe5",
      page,
    );
    expect(url?.href).toBe(
      "https://docs.clackamas.us/documents/drupal/d83c8d9a-49bf-419b-8382-36b8cb14ebe5",
    );
  });

  test("resolves short links against the page", () => {
    expect(resolveHref("/node/ap1", page)?.href).toBe(
      "https://www.clackamas.us/node/ap1",
    );
  });

  test("ignores mail links", () => {
    expect(resolveHref("mailto:bcc@clackamas.us", page)).toBeUndefined();
  });
});

describe("isDocument", () => {
  test.each([
    ["https://docs.clackamas.us/documents/drupal/x", true],
    ["https://www.clackamas.us/node/ab14", true],
    ["http://mediastream.clackamas.us/vod/mp3/presentation/x.mp3", true],
    ["https://www.clackamas.us/meetings/bcc/business/2026-11-12", false],
    ["https://www.oregonmetro.gov/committees/mpac", false],
  ])("%s → %s", (href, expected) => {
    expect(isDocument(new URL(href))).toBe(expected);
  });
});

describe("parseYouTube", () => {
  test("reads short links", () => {
    expect(parseYouTube(new URL("https://youtu.be/WihTFpJ9XLA"))).toEqual({
      id: "WihTFpJ9XLA",
    });
  });

  test("keeps the start offset of a shared video", () => {
    expect(
      parseYouTube(
        new URL("https://www.youtube.com/watch?v=ZI2vOUYRWlM&t=7309s"),
      ),
    ).toEqual({ id: "ZI2vOUYRWlM", startSeconds: 7309 });
    expect(
      parseYouTube(new URL("https://youtu.be/ZI2vOUYRWlM?t=1h2m3s")),
    ).toEqual({ id: "ZI2vOUYRWlM", startSeconds: 3723 });
  });

  test("skips the channel's live page", () => {
    expect(
      parseYouTube(new URL("https://www.youtube.com/clackamascounty/live")),
    ).toBeUndefined();
  });
});

describe("typeFromLabel", () => {
  const doc = new URL("https://docs.clackamas.us/documents/drupal/x");
  test.each([
    ["packet", "packet"],
    ["draft minutes", "minutes"],
    ["Audio", "audio"],
    ["Staff report", "attachment"],
  ] as const)("%s → %s", (label, type) => {
    expect(typeFromLabel(label, doc)).toBe(type);
  });
});

describe("joint bodies", () => {
  test.each([
    ["HOUSING AUTHORITY CONSENT AGENDA", "housing-authority"],
    ["WATER ENVIRONMENT SERVICES PUBLIC HEARINGS", "wes"],
    ["NORTH CLACKAMAS PARKS & RECREATION DISTRICT CONSENT AGENDA", "ncprd"],
    ["CONSENT AGENDA", undefined],
    ["Presentation by Wes Rogers", undefined],
  ])("%s → %s", (heading, code) => {
    expect(matchJointBody(heading)).toBe(code);
  });

  test("an executive session title names each body", () => {
    expect(
      jointBodiesInTitle(
        "Executive Sessions: BCC, WES and NCPRD - Dec. 8, 2026",
      ),
    ).toEqual(["wes", "ncprd"]);
  });
});

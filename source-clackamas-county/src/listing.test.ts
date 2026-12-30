import { describe, expect, test } from "vitest";

import { parseListing } from "./listing.ts";

const prefix = "/meetings/bcc/business";
const url = `https://www.clackamas.us${prefix}`;
const row = `<div class="views-row"><a href="${prefix}/2026-12-03">Meeting</a></div>`;
const page = (content: string): string =>
  `<div class="view-ccts-meetings"><div class="view-content">${content}</div></div>`;

describe("parseListing", () => {
  test("reads rows under a day's heading", () => {
    const html = page(`<h3>Thursday, December 3, 2026</h3>${row}`);
    expect(parseListing(html, url, prefix).rows).toHaveLength(1);
  });

  test("refuses rows it can't date, and an empty first page", () => {
    expect(() => parseListing(page(row), url, prefix)).toThrow("changed");
    expect(() => parseListing(page(""), url, prefix)).toThrow("changed");
  });

  test("a page past the last one is empty", () => {
    expect(parseListing(page(""), `${url}?page=9`, prefix).rows).toEqual([]);
  });
});

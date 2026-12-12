// cspell:ignore publicmeetingsbot Ejoe
import { describe, expect, test } from "vitest";

import { allowAll, disallowAll, isAllowed, parseRobots } from "./robots.ts";

const allowed = (text: string, path: string, token = "PublicMeetingsBot") =>
  isAllowed(parseRobots(text, token), new URL(path, "https://example.gov"));

describe("parseRobots", () => {
  test("prefers the group naming the crawler over *", () => {
    const text = [
      "User-agent: *",
      "Disallow: /",
      "",
      "User-agent: publicmeetingsbot # case-insensitive",
      "Disallow: /private",
    ].join("\n");
    expect(allowed(text, "/agendas")).toBe(true);
    expect(allowed(text, "/private/x")).toBe(false);
    expect(allowed(text, "/agendas", "OtherBot")).toBe(false);
  });

  test("merges groups for the same agent and shares rules across agent lines", () => {
    const text = [
      "User-agent: a",
      "User-agent: *",
      "Disallow: /one",
      "User-agent: *",
      "Disallow: /two",
    ].join("\r\n");
    expect(allowed(text, "/one")).toBe(false);
    expect(allowed(text, "/two")).toBe(false);
    expect(allowed(text, "/three")).toBe(true);
  });

  test("ignores rules before any user-agent and empty disallows", () => {
    const text = "Disallow: /\nUser-agent: *\nDisallow:\n";
    expect(allowed(text, "/anything")).toBe(true);
  });

  test("reads the largest crawl-delay from matching groups", () => {
    const text = "User-agent: *\nCrawl-delay: 2\nUser-agent: *\nCrawl-delay: 5";
    expect(parseRobots(text, "Bot").crawlDelaySeconds).toBe(5);
    expect(parseRobots("User-agent: *\nCrawl-delay: x", "Bot")).toEqual({
      rules: [],
    });
  });
});

describe("isAllowed", () => {
  test("lets the longest match win, and Allow win a tie", () => {
    const text = [
      "User-agent: *",
      "Disallow: /docs",
      "Allow: /docs/public",
      "Disallow: /tie",
      "Allow: /tie",
    ].join("\n");
    expect(allowed(text, "/docs/secret")).toBe(false);
    expect(allowed(text, "/docs/public/a.pdf")).toBe(true);
    expect(allowed(text, "/tie")).toBe(true);
  });

  test("supports * wildcards and $ anchors, and matches the query", () => {
    const text = [
      "User-agent: *",
      "Disallow: /*.pdf$",
      "Disallow: /search?",
      "Disallow: /a.b",
    ].join("\n");
    expect(allowed(text, "/minutes/2026.pdf")).toBe(false);
    expect(allowed(text, "/minutes/2026.pdf?download=1")).toBe(true);
    expect(allowed(text, "/search?q=budget")).toBe(false);
    expect(allowed(text, "/search")).toBe(true);
    expect(allowed(text, "/aXb")).toBe(true);
  });

  test("compares percent-encoded unreserved characters as decoded", () => {
    const text = "User-agent: *\nDisallow: /%7Ejoe";
    expect(allowed(text, "/~joe/page")).toBe(false);
  });

  test("always allows /robots.txt, and has allow-all and disallow-all policies", () => {
    const root = new URL("https://example.gov/x");
    const robots = new URL("https://example.gov/robots.txt");
    expect(isAllowed(allowAll, root)).toBe(true);
    expect(isAllowed(disallowAll, root)).toBe(false);
    expect(isAllowed(disallowAll, robots)).toBe(true);
  });
});

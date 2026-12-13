import { describe, expect, test } from "vitest";

import { createPoliteFetch, defaultUserAgent } from "./polite-fetch.ts";
import { RobotsDisallowedError } from "./robots.ts";
import { reply, testNetwork } from "./test-network.ts";

const site = "https://example.gov";
const robotsUrl = `${site}/robots.txt`;

/**
 * A robots.txt asking for a crawl delay.
 *
 * @param delay Seconds.
 * @returns The response.
 */
function robots(delay: number): Response {
  return reply(`User-agent: *\nCrawl-delay: ${delay}`);
}

describe("identity", () => {
  test("sends the User-Agent with a contact URL on every request", async () => {
    const net = testNetwork({ [`${site}/a`]: reply("a") });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    await fetch(`${site}/a`, { headers: { "user-agent": "spoofed" } });
    expect(defaultUserAgent).toMatch(/^OpenMinutesBot\/[\d.]+ \(\+https:/u);
    expect(defaultUserAgent).toContain(
      "https://github.com/htunnicliff/public-meetings-app)",
    );
    expect(net.seen.map((r) => r.headers.get("user-agent"))).toEqual([
      defaultUserAgent,
      defaultUserAgent,
    ]);
  });
});

describe("robots.txt", () => {
  test("is read once per origin and refuses disallowed paths", async () => {
    const net = testNetwork({
      [robotsUrl]: reply(
        "User-agent: *\nDisallow: /\n\nUser-agent: OpenMinutesBot\nDisallow: /admin",
        200,
        { "content-type": "text/plain" },
      ),
      [`${site}/agendas`]: reply("ok"),
    });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    expect((await fetch(`${site}/agendas`)).status).toBe(200);
    await expect(fetch(`${site}/admin/x`)).rejects.toBeInstanceOf(
      RobotsDisallowedError,
    );
    await fetch(`${site}/agendas`);
    expect(net.urls()).toEqual([
      robotsUrl,
      `${site}/agendas`,
      `${site}/agendas`,
    ]);
  });

  test("a missing robots.txt allows everything", async () => {
    const net = testNetwork({ [`${site}/a`]: reply("a") });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    expect((await fetch(`${site}/a`)).status).toBe(200);
  });

  test("an unreachable robots.txt forbids everything, after retries", async () => {
    const net = testNetwork({ [robotsUrl]: reply("down", 503) });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    await expect(fetch(`${site}/a`)).rejects.toThrow("robots.txt disallows");
    expect(net.urls()).toEqual([robotsUrl, robotsUrl, robotsUrl]);
  });

  test("is read again after its TTL", async () => {
    const net = testNetwork({ [`${site}/a`]: reply("a") });
    const fetch = createPoliteFetch({
      fetch: net.fetch,
      clock: net.clock,
      robotsTtlMs: 10_000,
    });
    await fetch(`${site}/a`);
    await net.clock.sleep(10_000);
    await fetch(`${site}/a`);
    expect(net.urls().filter((u) => u === robotsUrl)).toHaveLength(2);
  });
});

describe("rate limits", () => {
  test("spaces requests to one host, not across hosts", async () => {
    const net = testNetwork({});
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    await Promise.all([
      fetch(`${site}/1`),
      fetch(`${site}/2`),
      fetch("https://other.gov/1"),
    ]);
    expect(net.times(robotsUrl)).toEqual([0]);
    expect(net.times(`${site}/1`)).toEqual([1000]);
    expect(net.times(`${site}/2`)).toEqual([2000]);
    expect(net.times("https://other.gov/robots.txt")).toEqual([0]);
  });

  test("honors Crawl-delay, up to a cap", async () => {
    const net = testNetwork({
      [robotsUrl]: robots(5),
      "https://slow.gov/robots.txt": robots(600),
    });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    await Promise.all([fetch(`${site}/1`), fetch(`${site}/2`)]);
    expect(net.times(`${site}/2`)[0]! - net.times(`${site}/1`)[0]!).toBe(5000);
    await Promise.all([
      fetch("https://slow.gov/1"),
      fetch("https://slow.gov/2"),
    ]);
    const slow = ["/1", "/2"].map((p) => net.times(`https://slow.gov${p}`)[0]!);
    expect(slow[1]! - slow[0]!).toBe(30_000);
  });
});

describe("robots.txt, public records", () => {
  test("public-records mode fetches disallowed paths anyway, and reports them", async () => {
    const net = testNetwork({
      [robotsUrl]: reply("User-agent: *\nDisallow: /rec/\nCrawl-delay: 5"),
      [`${site}/rec/1`]: reply("recording"),
    });
    const overridden: string[] = [];
    const fetch = createPoliteFetch({
      fetch: net.fetch,
      clock: net.clock,
      robots: "public-records",
      onRobotsOverride: (url) => overridden.push(url.href),
    });
    expect(await (await fetch(`${site}/rec/1`)).text()).toBe("recording");
    expect(overridden).toEqual([`${site}/rec/1`]);
    expect(net.seen.at(-1)?.headers.get("user-agent")).toBe(defaultUserAgent);
  });
});

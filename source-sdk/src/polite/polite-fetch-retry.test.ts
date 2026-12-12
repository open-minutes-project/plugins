import { describe, expect, test } from "vitest";

import { createPoliteFetch } from "./polite-fetch.ts";
import { reply, testNetwork } from "./test-network.ts";

const url = "https://example.gov/a";

describe("retries", () => {
  test("waits Retry-After before retrying a 503, holding the host", async () => {
    const net = testNetwork({
      [url]: [reply("busy", 503, { "retry-after": "7" }), reply("ok")],
    });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    const response = await fetch(url);
    expect(await response.text()).toBe("ok");
    expect(net.times(url)).toEqual([1000, 8000]);
  });

  test("backs off exponentially after network errors, then gives up", async () => {
    const net = testNetwork({ [url]: new TypeError("connection reset") });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    await expect(fetch(url)).rejects.toThrow("connection reset");
    expect(net.times(url)).toEqual([1000, 3000, 7000]);
  });

  test("returns a 429 whose Retry-After is too long to wait", async () => {
    const net = testNetwork({
      [url]: reply("slow down", 429, { "retry-after": "3600" }),
    });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    expect((await fetch(url)).status).toBe(429);
    expect(net.times(url)).toHaveLength(1);
  });

  test("never retries a POST or a 404", async () => {
    const net = testNetwork({ [url]: reply("busy", 503) });
    const fetch = createPoliteFetch({ fetch: net.fetch, clock: net.clock });
    expect((await fetch(url, { method: "POST" })).status).toBe(503);
    expect((await fetch("https://example.gov/missing")).status).toBe(404);
    expect(net.times(url)).toHaveLength(1);
  });
});

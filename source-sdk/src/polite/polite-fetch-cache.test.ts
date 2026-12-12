import { describe, expect, test } from "vitest";

import type { ResponseStore } from "./http-cache.ts";
import { createPoliteFetch } from "./polite-fetch.ts";
import { reply, testNetwork } from "./test-network.ts";

const url = "https://example.gov/a";

/**
 * An in-memory response store.
 *
 * @returns The store and its contents.
 */
function memoryStore(): ResponseStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: (key) => Promise.resolve(data.get(key)),
    put: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
  };
}

describe("caching", () => {
  test("revalidates with the ETag and serves the cached body on 304", async () => {
    const net = testNetwork({
      [url]: [reply("v1", 200, { etag: '"1"' }), reply("", 304)],
    });
    const store = memoryStore();
    const options = { fetch: net.fetch, clock: net.clock, store };
    await createPoliteFetch(options)(url);
    const second = await createPoliteFetch(options)(url);
    expect(await second.text()).toBe("v1");
    expect(second.headers.get("x-polite-cache")).toBe("revalidated");
    expect(second.headers.get("content-type")).toBe("text/html");
    const requests = net.seen.filter((r) => r.url === url);
    expect(requests[1]?.headers.get("if-none-match")).toBe('"1"');
  });

  test("serves a response within its max-age without asking", async () => {
    const net = testNetwork({
      [url]: reply("v1", 200, { "cache-control": "max-age=60" }),
    });
    const fetch = createPoliteFetch({
      fetch: net.fetch,
      clock: net.clock,
      store: memoryStore(),
    });
    await fetch(url);
    const second = await fetch(url);
    expect(second.headers.get("x-polite-cache")).toBe("hit");
    expect(net.times(url)).toHaveLength(1);
    await net.clock.sleep(60_000);
    await fetch(url);
    expect(net.times(url)).toHaveLength(2);
  });
});

describe("not caching", () => {
  test("skips no-store, binary, and validator-less responses", async () => {
    const answers = {
      "https://example.gov/no-store": reply("x", 200, {
        etag: '"1"',
        "cache-control": "no-store",
      }),
      "https://example.gov/pdf": reply("%PDF", 200, {
        etag: '"1"',
        "content-type": "application/pdf",
      }),
      "https://example.gov/plain": reply("x"),
    };
    const net = testNetwork(answers);
    const store = memoryStore();
    const fetch = createPoliteFetch({
      fetch: net.fetch,
      clock: net.clock,
      store,
    });
    const bodies = await Promise.all(
      Object.keys(answers).map(async (key) => (await fetch(key)).text()),
    );
    expect(bodies).toEqual(["x", "%PDF", "x"]);
    expect(store.data.size).toBe(0);
  });
});

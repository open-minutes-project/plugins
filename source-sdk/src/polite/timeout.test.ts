import { describe, expect, test } from "vitest";

import type { PluginFetch } from "../plugin.ts";
import { createPoliteFetch } from "./polite-fetch.ts";
import { reply, testNetwork } from "./test-network.ts";
import { fetchWithin } from "./timeout.ts";

const url = "https://example.gov/a";

/**
 * A network that never answers, but notices being cancelled.
 *
 * @param _input The URL.
 * @param init Request options.
 * @returns A promise that only rejects.
 */
const silent: PluginFetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(init.signal?.reason as Error);
    });
  });

describe("fetchWithin", () => {
  test("gives up on a site that doesn't answer", async () => {
    await expect(fetchWithin(silent, url, {}, 20)).rejects.toMatchObject({
      name: "TimeoutError",
      message: "https://example.gov/a didn't answer within 0.02 seconds",
    });
  });

  test("still lets the caller cancel", async () => {
    const signal = AbortSignal.abort();
    const pending = fetchWithin(
      (_input, init) => Promise.reject(init?.signal?.reason as Error),
      url,
      { signal },
      60_000,
    );
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});

test("the polite fetch tries again after a timeout", async () => {
  const net = testNetwork({ [url]: reply("ok") });
  const answers = [net.fetch, silent, net.fetch];
  const fetch = createPoliteFetch({
    // robots.txt answers, the page doesn't, then it does.
    fetch: (input, init) => answers.shift()!(input, init),
    clock: net.clock,
    timeoutMs: 20,
  });
  expect(await (await fetch(url)).text()).toBe("ok");
  expect(answers).toEqual([]);
});

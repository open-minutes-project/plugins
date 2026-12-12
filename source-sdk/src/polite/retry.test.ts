import { describe, expect, test } from "vitest";

import { backoffMs, isRetryableStatus, retryAfterMs } from "./retry.ts";

describe("retry", () => {
  test("reads Retry-After as seconds or an HTTP date", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    expect(retryAfterMs("30", now)).toBe(30_000);
    expect(retryAfterMs("Sat, 12 Dec 2026 12:00:10 GMT", now)).toBe(10_000);
    expect(retryAfterMs("Sat, 12 Dec 2026 11:00:00 GMT", now)).toBe(0);
    expect(retryAfterMs("soon", now)).toBeUndefined();
    expect(retryAfterMs(null, now)).toBeUndefined();
  });

  test("backs off exponentially and retries only transient statuses", () => {
    expect([0, 1, 2].map((n) => backoffMs(n, 1000))).toEqual([
      1000, 2000, 4000,
    ]);
    expect([429, 503, 404, 200].map((s) => isRetryableStatus(s))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

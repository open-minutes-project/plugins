/**
 * When to retry a request, and how long to wait first.
 */

/** Statuses that mean "try again later" rather than "no". */
const retryableStatuses = new Set([429, 500, 502, 503, 504]);

/**
 * Whether a response status is worth retrying.
 *
 * @param status The response status.
 * @returns True for 429 and transient 5xx.
 */
export function isRetryableStatus(status: number): boolean {
  return retryableStatuses.has(status);
}

/**
 * Whether a request can be sent again safely.
 *
 * @param method The request method.
 * @returns True for GET and HEAD.
 */
export function isIdempotent(method: string): boolean {
  return method === "GET" || method === "HEAD";
}

/**
 * Reads a `Retry-After` header, in seconds or as an HTTP date.
 *
 * @param value The header value, if any.
 * @param now Epoch milliseconds.
 * @returns Milliseconds to wait, or undefined when absent or unreadable.
 */
export function retryAfterMs(
  value: string | null,
  now: number,
): number | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^\d+$/u.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

/**
 * Exponential backoff: `base`, `2 × base`, `4 × base`, …
 *
 * @param attempt Zero for the first retry.
 * @param baseMs The first delay.
 * @returns Milliseconds to wait.
 */
export function backoffMs(attempt: number, baseMs: number): number {
  return baseMs * 2 ** attempt;
}

/**
 * Whether an error is the caller cancelling, which must not be retried.
 *
 * @param error What `fetch` threw.
 * @returns True for an abort.
 */
export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

/**
 * Releases a response body we won't read, without waiting on it.
 *
 * @param response The response to drop.
 */
export function discard(response: Response): void {
  response.body?.cancel().catch((error: unknown) => error);
}

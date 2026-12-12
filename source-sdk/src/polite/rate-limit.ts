/**
 * Spaces out requests to each host.
 */

/** Clock and timer, injectable so tests don't wait. */
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

/** The real clock. */
export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
};

/**
 * Lets requests to one host start no closer together than an interval, in the
 * order they asked. Requests to different hosts don't wait on each other.
 * State lives in memory, so it spaces requests within one Worker invocation.
 */
export class HostThrottle {
  readonly #clock: Clock;
  /** Earliest time the next request to each host may start. */
  readonly #nextStart = new Map<string, number>();
  /** The last request in line for each host. */
  readonly #queue = new Map<string, Promise<void>>();

  /**
   * @param clock Clock and timer.
   */
  constructor(clock: Clock) {
    this.#clock = clock;
  }

  /**
   * Waits for this request's turn at a host.
   *
   * @param host The URL host.
   * @param intervalMs Gap to leave before the request after this one.
   * @returns When the request may start.
   */
  acquire(host: string, intervalMs: number): Promise<void> {
    const previous = this.#queue.get(host) ?? Promise.resolve();
    const turn = (async () => {
      await previous;
      const wait = (this.#nextStart.get(host) ?? 0) - this.#clock.now();
      if (wait > 0) {
        await this.#clock.sleep(wait);
      }
      this.#nextStart.set(host, this.#clock.now() + intervalMs);
    })();
    this.#queue.set(host, turn);
    return turn;
  }

  /**
   * Holds every request to a host until a time, e.g. after a `Retry-After`.
   *
   * @param host The URL host.
   * @param delayMs How long from now to hold requests.
   */
  pause(host: string, delayMs: number): void {
    const until = this.#clock.now() + delayMs;
    if (until > (this.#nextStart.get(host) ?? 0)) {
      this.#nextStart.set(host, until);
    }
  }
}

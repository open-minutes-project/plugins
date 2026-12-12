/**
 * A fake network and clock for polite-fetch tests.
 */
import type { PluginFetch } from "../plugin.ts";
import type { Clock } from "./rate-limit.ts";

/** One request the fake network saw. */
export interface SeenRequest {
  url: string;
  at: number;
  headers: Headers;
}

/** Answers for a URL, served in order; the last one repeats. */
type Answer = Response | Error | (() => Response);

/** A fake network: canned answers per URL, a log, and a clock that jumps. */
export interface TestNetwork {
  fetch: PluginFetch;
  clock: Clock;
  seen: SeenRequest[];
  /** URLs seen, in order. */
  urls(): string[];
  /** Times each request to a URL started. */
  times(url: string): number[];
}

/**
 * Builds a fake network. URLs without answers get a 404, including
 * robots.txt, which therefore allows everything.
 *
 * @param answers Answers keyed by URL.
 * @returns The fake network.
 */
export function testNetwork(
  answers: Record<string, Answer | Answer[]>,
): TestNetwork {
  let now = 0;
  const clock: Clock = {
    now: () => now,
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
  };
  const seen: SeenRequest[] = [];
  const queues = new Map(
    Object.entries(answers).map(([url, a]) => [url, [a].flat()]),
  );
  const fetch: PluginFetch = (input, init) => {
    const url = String(input);
    seen.push({ url, at: now, headers: new Headers(init?.headers) });
    const queue = queues.get(url) ?? [];
    const answer =
      (queue.length > 1 ? queue.shift() : queue[0]) ??
      new Response("not found", { status: 404 });
    if (answer instanceof Error) {
      return Promise.reject(answer);
    }
    const template = typeof answer === "function" ? answer() : answer;
    return template
      .clone()
      .text()
      .then(
        (body) =>
          new Response(template.status === 304 ? null : body, {
            status: template.status,
            headers: template.headers,
          }),
      );
  };
  return {
    fetch,
    clock,
    seen,
    urls: () => seen.map((r) => r.url),
    times: (url) => seen.filter((r) => r.url === url).map((r) => r.at),
  };
}

/**
 * A response with headers.
 *
 * @param body The body.
 * @param status The status.
 * @param headers Response headers.
 * @returns The response.
 */
export function reply(
  body: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(status === 304 ? null : body, {
    status,
    headers: { "content-type": "text/html", ...headers },
  });
}

/**
 * A time limit on waiting for a site to answer.
 */
import type { PluginFetch } from "../plugin.ts";

/**
 * Sends a request, and gives up when no response has started in time. Only the
 * wait for the headers is limited: a large document may take longer to read.
 *
 * @param send The network.
 * @param url The URL.
 * @param init Request options. Their own signal still cancels.
 * @param timeoutMs The longest wait.
 * @returns The response. Rejects with a `TimeoutError` past the limit.
 */
export async function fetchWithin(
  send: PluginFetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    const message = `${url} didn't answer within ${timeoutMs / 1000} seconds`;
    controller.abort(new DOMException(message, "TimeoutError"));
  }, timeoutMs);
  const signal = init.signal
    ? AbortSignal.any([init.signal, controller.signal])
    : controller.signal;
  try {
    return await send(url, { ...init, signal });
  } finally {
    clearTimeout(timer);
  }
}

import { describe, expect, test } from "vitest";

import {
  createReplayFetch,
  fetchJson,
  fetchText,
  HttpError,
  responsesFromRaw,
} from "./fetch.ts";

const saved = new Map([
  ["https://example.gov/a", { mediaType: "application/json", body: '{"a":1}' }],
  [
    "https://example.gov/gone",
    { mediaType: "text/html", body: "gone", status: 404 },
  ],
]);

describe("createReplayFetch", () => {
  test("serves saved responses and records requests", async () => {
    const replay = createReplayFetch(saved);
    const { data, raw } = await fetchJson(replay, "https://example.gov/a");
    expect(data).toEqual({ a: 1 });
    expect(raw).toEqual({
      url: "https://example.gov/a",
      mediaType: "application/json",
      body: '{"a":1}',
    });
    await expect(replay.fetch("https://example.gov/missing")).rejects.toThrow(
      "no saved response for https://example.gov/missing",
    );
    await expect(
      replay.fetch("https://example.gov/a", { method: "POST" }),
    ).rejects.toThrow("only serves GET");
    expect(replay.requested).toEqual([
      "https://example.gov/a",
      "https://example.gov/missing",
      "https://example.gov/a",
    ]);
  });

  test("fetchText throws HttpError on non-2xx", async () => {
    const replay = createReplayFetch(saved);
    const error = await fetchText(replay, "https://example.gov/gone").catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({
      status: 404,
      url: "https://example.gov/gone",
    });
  });

  test("raw payloads replay as saved responses", async () => {
    const { raw } = await fetchText(
      createReplayFetch(saved),
      "https://example.gov/a",
    );
    const again = await fetchText(
      createReplayFetch(responsesFromRaw([raw])),
      raw.url,
    );
    expect(again.raw).toEqual(raw);
  });
});

describe("responsesFromRaw", () => {
  test("a raw payload's status replays too, so redirects survive", async () => {
    const replay = createReplayFetch(
      responsesFromRaw([
        {
          url: "https://example.gov/minutes",
          mediaType: "text/html",
          status: 302,
          body: "",
        },
      ]),
    );
    const response = await replay.fetch("https://example.gov/minutes", {
      redirect: "manual",
    });
    expect(response.status).toBe(302);
  });
});

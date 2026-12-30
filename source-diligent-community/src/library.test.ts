import {
  createReplayFetch,
  parseConfig,
  type PluginContext,
} from "@pma/source-sdk";
import {
  createMemoryCache,
  createMemoryLogger,
  type LogLine,
} from "@pma/source-sdk/testing";
import { expect, test } from "vitest";

import plugin, { type DiligentConfig } from "./index.ts";

const base = "https://portal.example.gov";
const yearGuid = "00000000-0000-4000-8000-000000000001";
const folderGuid = "00000000-0000-4000-8000-000000000002";

/**
 * A saved JSON response.
 *
 * @param body The value to serve.
 * @returns The saved response.
 */
function json(body: unknown): { mediaType: string; body: string } {
  return { mediaType: "application/json", body: JSON.stringify(body) };
}

/**
 * A library entry.
 *
 * @param guid Its GUID.
 * @param title Its title.
 * @param folder Whether it's a folder.
 * @returns The entry as the API lists it.
 */
function entry(guid: string, title: string, folder = false): unknown {
  return { guid, folder, title, extension: folder ? "" : ".pdf" };
}

/**
 * A context whose library has one good file, one unreadable one, and one
 * ignored one.
 *
 * @param logs Where log lines go.
 * @returns The plugin context.
 */
function contextWithOddFiles(logs: LogLine[]): PluginContext<DiligentConfig> {
  const { fetch } = createReplayFetch(
    new Map([
      [`${base}/api/documents?type=1`, json([entry(yearGuid, "2024", true)])],
      [
        `${base}/api/documents?type=1&id=${yearGuid}`,
        json([entry(folderGuid, "City Council", true)]),
      ],
      [
        `${base}/api/documents?type=1&id=${folderGuid}`,
        json([
          entry(
            "00000000-0000-4000-8000-000000000003",
            "01-16-24 City Council Work Session Agenda Packet.",
          ),
          entry(
            "00000000-0000-4000-8000-000000000004",
            "Council retreat notes",
          ),
          entry("00000000-0000-4000-8000-000000000005", "2024 Zoom Links"),
        ]),
      ],
    ]),
  );
  return {
    config: parseConfig(plugin, {
      baseUrl: base,
      timeZone: "America/Los_Angeles",
      library: [
        {
          path: "2024/City Council",
          meetingType: 22,
          ignore: ["2024 Zoom Links.pdf"],
        },
      ],
    }),
    fetch,
    log: createMemoryLogger(logs),
    cache: createMemoryCache(),
    now: () => new Date("2026-12-12T20:00:00Z"),
  };
}

test("file names that don't parse are logged as errors, not dropped silently", async () => {
  const logs: LogLine[] = [];
  const ctx = contextWithOddFiles(logs);
  const result = await plugin.listMeetings(ctx, {
    from: "2024-01-01",
    to: "2024-12-31",
  });

  expect(result.meetings.map((m) => m.ref)).toEqual([
    `library:${folderGuid}:2024-01-16:work`,
  ]);
  expect(logs.filter((l) => l.level === "error")).toEqual([
    {
      level: "error",
      message: "Document Library file name not understood",
      fields: {
        folder: "2024/City Council",
        file: "Council retreat notes.pdf",
        guid: "00000000-0000-4000-8000-000000000004",
      },
    },
  ]);
});

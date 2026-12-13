import { describe, expect, it } from "vitest";
import { z } from "zod";

import { definePlugin } from "./plugin.ts";
import { callPlugin, describePlugin } from "./sandbox.ts";

const plugin = definePlugin({
  id: "probe",
  version: "1.2.3",
  configSchema: z.object({ host: z.string() }),
  tenant: (config) => config.host,
  detect: (url) =>
    url.includes("probe.gov") ? { host: new URL(url).host } : undefined,
  async listMeetings(ctx) {
    ctx.log.info("listing", { host: ctx.config.host });
    await ctx.cache.put("seen", "yes");
    return { meetings: [{ ref: "1" }], raw: [] };
  },
  getMeeting() {
    return Promise.reject(new Error("page changed"));
  },
});

const memory = new Map<string, string>();
const host = {
  fetch: globalThis.fetch,
  now: "2026-12-13T00:00:00Z",
  cache: {
    get: (key: string) => Promise.resolve(memory.get(key)),
    put: (key: string, value: string) => {
      memory.set(key, value);
      return Promise.resolve();
    },
    delete: (key: string) => {
      memory.delete(key);
      return Promise.resolve();
    },
  },
};

describe("callPlugin", () => {
  it("checks settings, runs the call and returns its log", async () => {
    const result = await callPlugin(
      plugin,
      {
        method: "listMeetings",
        config: { host: "a" },
        range: { from: "2026-12-01", to: "2026-12-31" },
      },
      host,
    );
    expect(result).toStrictEqual({
      ok: true,
      value: { meetings: [{ ref: "1" }], raw: [] },
      log: [{ level: "info", message: "listing", fields: { host: "a" } }],
    });
    expect(memory.get("seen")).toBe("yes");
  });

  it("refuses bad settings and returns errors as data", async () => {
    expect(
      await callPlugin(plugin, { method: "tenant", config: {} }, host),
    ).toMatchObject({ ok: false, error: "invalid settings" });
    expect(
      await callPlugin(
        plugin,
        { method: "getMeeting", config: { host: "a" }, ref: "1" },
        host,
      ),
    ).toMatchObject({ ok: false, error: "Error: page changed" });
  });

  it("detects URLs and describes the plugin", async () => {
    expect(
      await callPlugin(
        plugin,
        { method: "detect", url: "https://www.probe.gov/meetings" },
        host,
      ),
    ).toMatchObject({ ok: true, value: { host: "www.probe.gov" } });
    expect(describePlugin(plugin)).toMatchObject({
      id: "probe",
      version: "1.2.3",
    });
  });
});

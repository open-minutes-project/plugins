/**
 * The conformance suite: runs a plugin against saved responses and checks
 * that its output is valid, stays inside its context, and is deterministic.
 * Framework-agnostic: it returns a report, and the plugin's own test asserts
 * on it.
 */
import { createReplayFetch, type SavedResponse } from "../fetch.ts";
import {
  checkPluginMetadata,
  type PluginContext,
  type SourcePlugin,
} from "../plugin.ts";
import type { DateRange } from "../primitives.ts";
import type { GetMeetingResult, ListMeetingsResult } from "../records.ts";
import { localDate } from "../time.ts";
import {
  parseConfig,
  parseGetMeetingResult,
  parseListMeetingsResult,
} from "../validate.ts";
import {
  createMemoryCache,
  createMemoryLogger,
  stableJson,
  type LogLine,
} from "./memory.ts";
import { checkRobustness } from "./robustness.ts";

/** One conformance case: settings, a moment in time, and saved responses. */
export interface Fixture {
  /** Shown in failure messages. */
  name: string;
  /** Source settings, as an admin would enter them. */
  config: unknown;
  /** Settings the plugin's `configSchema` must reject. */
  invalidConfigs?: unknown[];
  /** What `ctx.now()` returns, as an ISO instant. */
  now: string;
  /** Range passed to `listMeetings`. */
  range: DateRange;
  /** Refs to read with `getMeeting`. Defaults to every listed ref. */
  refs?: string[];
  /** Saved responses keyed by exact URL. */
  responses: ReadonlyMap<string, SavedResponse>;
}

/** Everything the plugin returned in one run. */
export interface ConformanceOutput {
  listing: ListMeetingsResult;
  meetings: Record<string, GetMeetingResult>;
}

/** The result of a conformance run. */
export interface ConformanceReport {
  /** True when `failures` is empty. */
  ok: boolean;
  /** One message per failed check. */
  failures: string[];
  /** Output of the first run, for snapshots. Absent if the plugin threw. */
  output?: ConformanceOutput;
  /** Saved responses the plugin never requested; worth pruning. */
  unusedResponses: string[];
  /** What the plugin logged during the first run. */
  logs: LogLine[];
}

interface RunResult {
  output: ConformanceOutput;
  requested: readonly string[];
  logs: LogLine[];
}

/**
 * Calls `getMeeting` for each ref and validates the results.
 *
 * @param plugin The plugin.
 * @param ctx The run's context.
 * @param refs Refs to read.
 * @param failures Collects a failure per ref that threw or was invalid.
 * @returns Valid results keyed by ref.
 */
async function getMeetings<Config>(
  plugin: SourcePlugin<Config>,
  ctx: PluginContext<Config>,
  refs: readonly string[],
  failures: string[],
): Promise<Record<string, GetMeetingResult>> {
  const meetings: Record<string, GetMeetingResult> = {};
  const results = await Promise.allSettled(
    refs.map(async (ref) =>
      parseGetMeetingResult(await plugin.getMeeting(ctx, ref)),
    ),
  );
  for (const [i, result] of results.entries()) {
    const ref = refs[i] ?? "";
    if (result.status === "fulfilled") {
      meetings[ref] = result.value;
    } else {
      failures.push(
        `getMeeting(${JSON.stringify(ref)}): ${describe(result.reason)}`,
      );
    }
  }
  return meetings;
}

/**
 * Runs `listMeetings` then `getMeeting` once, in a fresh context, with the
 * global `fetch` disabled.
 *
 * @param plugin The plugin.
 * @param config Parsed settings.
 * @param fixture The case.
 * @param failures Collects check failures.
 * @returns The output, or undefined if the plugin threw or returned bad data.
 */
async function runOnce<Config>(
  plugin: SourcePlugin<Config>,
  config: Config,
  fixture: Fixture,
  failures: string[],
): Promise<RunResult | undefined> {
  const replay = createReplayFetch(fixture.responses);
  const logs: LogLine[] = [];
  const now = new Date(fixture.now);
  const ctx: PluginContext<Config> = {
    config,
    fetch: replay.fetch,
    log: createMemoryLogger(logs),
    cache: createMemoryCache(),
    now: () => new Date(now),
  };

  const realFetch = globalThis.fetch;
  globalThis.fetch = (input) =>
    Promise.reject(
      new Error(
        `plugin called the global fetch for ${String(input instanceof Request ? input.url : input)}; use ctx.fetch`,
      ),
    );
  try {
    const listing = parseListMeetingsResult(
      await plugin.listMeetings(ctx, fixture.range),
    );
    const refs = fixture.refs ?? listing.meetings.map((m) => m.ref);
    const meetings = await getMeetings(plugin, ctx, refs, failures);
    return {
      output: { listing, meetings },
      requested: replay.requested,
      logs,
    };
  } catch (error) {
    failures.push(`listMeetings: ${describe(error)}`);
    return undefined;
  } finally {
    globalThis.fetch = realFetch;
  }
}

/**
 * Describes a thrown value for a failure message.
 *
 * @param error Anything thrown.
 * @returns A one-line (or, for validation errors, multi-line) message.
 */
function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Checks one run's output beyond its shape.
 *
 * @param fixture The case.
 * @param run The run.
 * @returns Failure messages.
 */
function checkRun(fixture: Fixture, run: RunResult): string[] {
  const failures: string[] = [];
  const { listing, meetings } = run.output;
  const requested = new Set(run.requested);
  const listed = new Set(listing.meetings.map((m) => m.ref));

  const checkRaw = (where: string, urls: readonly string[]): void => {
    for (const url of urls) {
      if (!requested.has(url)) {
        failures.push(`${where}: raw payload ${url} was never fetched`);
      }
    }
  };
  checkRaw(
    "listMeetings",
    listing.raw.map((r) => r.url),
  );

  for (const [ref, result] of Object.entries(meetings)) {
    const where = `getMeeting(${JSON.stringify(ref)})`;
    const m = result.meeting;
    checkRaw(
      where,
      result.raw.map((r) => r.url),
    );
    if (m.ref !== ref) {
      failures.push(`${where}: returned ref ${JSON.stringify(m.ref)}`);
    }
    if (listed.has(ref)) {
      const date = localDate(m.start, m.timeZone);
      if (date < fixture.range.from || date > fixture.range.to) {
        failures.push(
          `${where}: starts on ${date}, outside the listed range ${fixture.range.from}..${fixture.range.to}`,
        );
      }
    }
  }
  return failures;
}

/**
 * Checks that a plugin rejects the settings it should.
 *
 * @param plugin The plugin.
 * @param fixture The case.
 * @returns One message per bad settings it accepts.
 */
function checkInvalidConfigs<Config>(
  plugin: SourcePlugin<Config>,
  fixture: Fixture,
): string[] {
  return (fixture.invalidConfigs ?? []).flatMap((invalid, i) =>
    plugin.configSchema.safeParse(invalid).success
      ? [`configSchema accepted invalidConfigs[${i}]`]
      : [],
  );
}

/**
 * Runs a plugin against one fixture. Checks that:
 *
 * - its `id` and `version` are well formed;
 * - `configSchema` accepts the fixture's settings and rejects `invalidConfigs`;
 * - `listMeetings` and `getMeeting` return valid records with raw payloads it
 *   actually fetched, through `ctx.fetch` only;
 * - listed meetings start inside the requested range;
 * - two runs in fresh contexts give identical output;
 * - each call can be replayed from the raw payloads it returned;
 * - each call throws or warns when a page it reads turns into an error page.
 *
 * @param plugin The plugin under test.
 * @param fixture Settings, time and saved responses.
 * @returns A report; `failures` lists what went wrong.
 */
export async function runConformance<Config>(
  plugin: SourcePlugin<Config>,
  fixture: Fixture,
): Promise<ConformanceReport> {
  const failures = checkPluginMetadata(plugin);
  const fail = (): ConformanceReport => ({
    ok: false,
    failures: failures.map((f) => `[${fixture.name}] ${f}`),
    unusedResponses: [],
    logs: [],
  });

  let config: Config;
  try {
    config = parseConfig(plugin, fixture.config);
  } catch (error) {
    failures.push(describe(error));
    return fail();
  }
  failures.push(...checkInvalidConfigs(plugin, fixture));

  const first = await runOnce(plugin, config, fixture, failures);
  if (first === undefined) {
    return fail();
  }
  failures.push(...checkRun(fixture, first));

  const second = await runOnce(plugin, config, fixture, []);
  if (
    second === undefined ||
    stableJson(second.output) !== stableJson(first.output)
  ) {
    failures.push("output differs between two identical runs");
  }

  const input = { plugin, config, fixture, output: first.output };
  failures.push(...(await checkRobustness(input, failures)));

  const requested = new Set(first.requested);
  return {
    ok: failures.length === 0,
    failures: failures.map((f) => `[${fixture.name}] ${f}`),
    output: first.output,
    unusedResponses: [...fixture.responses.keys()].filter(
      (url) => !requested.has(url),
    ),
    logs: first.logs,
  };
}

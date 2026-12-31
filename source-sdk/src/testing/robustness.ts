/**
 * Conformance checks for what goes wrong after a plugin ships: replaying a
 * run from its raw payloads, and a site answering with something else than
 * the page a plugin expects.
 */
import {
  createReplayFetch,
  responsesFromRaw,
  type SavedResponse,
} from "../fetch.ts";
import type { PluginContext, SourcePlugin } from "../plugin.ts";
import type { RawPayload } from "../results.ts";
import type { ConformanceOutput, Fixture } from "./conformance.ts";
import {
  createMemoryCache,
  createMemoryLogger,
  stableJson,
  type LogLine,
} from "./memory.ts";

/** What some sites answer, with status 200, when a page is missing or down. */
const errorPage: SavedResponse = {
  mediaType: "text/html; charset=utf-8",
  body: "<!DOCTYPE html><html><head><title>Error</title></head><body><h1>Sorry, something went wrong</h1><p>The page you requested is not available.</p></body></html>",
};

/** One call a plugin answered, and what it returned. */
interface AnsweredCall<Config> {
  /** e.g. `getMeeting("101")`. */
  where: string;
  run: (ctx: PluginContext<Config>) => Promise<{ raw: RawPayload[] }>;
  result: { raw: RawPayload[] };
}

/** A plugin, its settings and the case they're checked with. */
interface RobustnessInput<Config> {
  plugin: SourcePlugin<Config>;
  config: Config;
  fixture: Fixture;
  /** What the plugin returned for the case. */
  output: ConformanceOutput;
}

/**
 * A fresh context that answers from saved responses only.
 *
 * @param input The case.
 * @param responses The responses.
 * @param logs Where log lines go.
 * @returns The context.
 */
function contextOver<Config>(
  input: RobustnessInput<Config>,
  responses: ReadonlyMap<string, SavedResponse>,
  logs: LogLine[],
): PluginContext<Config> {
  return {
    config: input.config,
    fetch: createReplayFetch(responses).fetch,
    log: createMemoryLogger(logs),
    cache: createMemoryCache(),
    now: () => new Date(input.fixture.now),
  };
}

/**
 * Every call the case made that was answered.
 *
 * @param input The case.
 * @returns The listing, then each meeting.
 */
function answeredCalls<Config>(
  input: RobustnessInput<Config>,
): AnsweredCall<Config>[] {
  const { plugin, fixture, output } = input;
  return [
    {
      where: "listMeetings",
      run: (ctx) => plugin.listMeetings(ctx, fixture.range),
      result: output.listing,
    },
    ...Object.entries(output.meetings).map(([ref, result]) => ({
      where: `getMeeting(${JSON.stringify(ref)})`,
      run: (ctx: PluginContext<Config>) => plugin.getMeeting(ctx, ref),
      result,
    })),
  ];
}

/**
 * Checks that each call gives the same answer from its own raw payloads, with
 * an empty cache: that's all the host keeps to parse a run again.
 *
 * @param input The case.
 * @returns One message per call that doesn't.
 */
async function checkReplay<Config>(
  input: RobustnessInput<Config>,
): Promise<string[]> {
  const problems = await Promise.all(
    answeredCalls(input).map(async ({ where, run, result }) => {
      const responses = responsesFromRaw(result.raw);
      try {
        const again = await run(contextOver(input, responses, []));
        return stableJson(again) === stableJson(result)
          ? []
          : [`${where}: replaying its raw payloads gives another result`];
      } catch (error) {
        return [
          `${where}: can't be replayed from its raw payloads: ${String(error)}`,
        ];
      }
    }),
  );
  return problems.flat();
}

/**
 * Checks that a call notices when a page it reads turns into an error page
 * with status 200: it must throw, or log a warning when it can do without the
 * page. Otherwise the host takes "nothing found" for an answer, and removes
 * what it had stored.
 *
 * @param input The case.
 * @returns One message per page a call reads without noticing.
 */
async function checkErrorPages<Config>(
  input: RobustnessInput<Config>,
): Promise<string[]> {
  const checks = answeredCalls(input).flatMap(({ where, run, result }) =>
    result.raw
      .filter((r) => r.status === undefined || r.status === 200)
      .map(async ({ url }) => {
        const responses = new Map([
          ...responsesFromRaw(result.raw),
          [url, errorPage] as const,
        ]);
        const logs: LogLine[] = [];
        try {
          await run(contextOver(input, responses, logs));
        } catch {
          return [];
        }
        return logs.some((l) => l.level === "warn" || l.level === "error")
          ? []
          : [`${where}: doesn't notice an error page at ${url}`];
      }),
  );
  const problems = await Promise.all(checks);
  return problems.flat();
}

/**
 * Checks what a plugin does with a run's raw payloads.
 * Only worth asking of one that otherwise works.
 *
 * @param input The case.
 * @param failures What failed so far.
 * @returns Failure messages.
 */
export async function checkRobustness<Config>(
  input: RobustnessInput<Config>,
  failures: readonly string[],
): Promise<string[]> {
  if (failures.length > 0) {
    return [];
  }
  return [...(await checkReplay(input)), ...(await checkErrorPages(input))];
}

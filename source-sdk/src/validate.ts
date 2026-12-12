/**
 * Validation the host runs on everything crossing the plugin boundary. The
 * conformance suite uses the same functions, so a plugin that passes it won't
 * be rejected by the host for shape.
 */
import type { z } from "zod";

import type { SourcePlugin } from "./plugin.ts";
import {
  getMeetingResult,
  listMeetingsResult,
  type GetMeetingResult,
  type ListMeetingsResult,
} from "./records.ts";

/** Plugin output, or settings, that failed validation. */
export class ValidationError extends Error {
  /** One line per issue, each prefixed with its path. */
  readonly issues: readonly string[];

  /**
   * @param what What was being validated, for the message.
   * @param issues One line per issue.
   */
  constructor(what: string, issues: readonly string[]) {
    super(`${what} is invalid:\n${issues.map((i) => `  ${i}`).join("\n")}`);
    this.name = "ValidationError";
    this.issues = issues;
  }
}

/**
 * Formats Zod issues as `path: message` lines.
 *
 * @param error A Zod error.
 * @returns One line per issue.
 */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    return path === "" ? issue.message : `${path}: ${issue.message}`;
  });
}

/**
 * Validates a source's settings against the plugin's `configSchema`.
 *
 * @param plugin The plugin the settings are for.
 * @param config Settings as stored, e.g. parsed JSON.
 * @returns The parsed settings.
 */
export function parseConfig<Config>(
  plugin: SourcePlugin<Config>,
  config: unknown,
): Config {
  const result = plugin.configSchema.safeParse(config);
  if (!result.success) {
    throw new ValidationError(
      `config for ${plugin.id}`,
      formatIssues(result.error),
    );
  }
  return result.data;
}

/**
 * Validates what `listMeetings` returned.
 *
 * @param value The plugin's return value.
 * @returns The parsed result.
 */
export function parseListMeetingsResult(value: unknown): ListMeetingsResult {
  const result = listMeetingsResult.safeParse(value);
  if (!result.success) {
    throw new ValidationError(
      "listMeetings result",
      formatIssues(result.error),
    );
  }
  return result.data;
}

/**
 * Validates what `getMeeting` returned.
 *
 * @param value The plugin's return value.
 * @returns The parsed result.
 */
export function parseGetMeetingResult(value: unknown): GetMeetingResult {
  const result = getMeetingResult.safeParse(value);
  if (!result.success) {
    throw new ValidationError("getMeeting result", formatIssues(result.error));
  }
  return result.data;
}

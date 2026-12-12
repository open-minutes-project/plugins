/**
 * robots.txt parsing and matching, per RFC 9309, plus the non-standard
 * `Crawl-delay` that many government sites still publish.
 */

/** One `Allow` or `Disallow` line. */
interface RobotsRule {
  allow: boolean;
  pattern: string;
  regex: RegExp;
}

/** The rules from one robots.txt that apply to one crawler. */
export interface RobotsPolicy {
  /** Rules from the matching groups, in file order. */
  readonly rules: readonly RobotsRule[];
  /** Seconds between requests the site asks for, if it says. */
  readonly crawlDelaySeconds?: number;
}

/** A policy that allows everything: no robots.txt, or a 4xx for it. */
export const allowAll: RobotsPolicy = { rules: [] };

/** A policy that allows nothing: robots.txt unreachable (RFC 9309 §2.3.1.4). */
export const disallowAll: RobotsPolicy = {
  rules: [{ allow: false, pattern: "/", regex: /^\//u }],
};

interface Group {
  agents: string[];
  rules: RobotsRule[];
  crawlDelaySeconds?: number;
}

/**
 * Normalizes percent-encoding so `/a%7eb` and `/a~b` compare equal.
 *
 * @param path A path, possibly with a query.
 * @returns The path with unreserved characters decoded.
 */
function normalizePath(path: string): string {
  return path.replaceAll(/%[0-9a-f]{2}/giu, (escape) => {
    const char = String.fromCodePoint(Number.parseInt(escape.slice(1), 16));
    return /[A-Za-z0-9\-._~]/u.test(char) ? char : escape.toUpperCase();
  });
}

/**
 * Compiles a path pattern (`*` wildcard, trailing `$` anchor) to a regex.
 *
 * @param pattern The pattern from an Allow or Disallow line.
 * @returns A regex anchored at the start of the path.
 */
function compilePattern(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split("*")
    .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/gu, String.raw`\$&`))
    .join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`, "u");
}

/**
 * Splits robots.txt into groups of user agents and their rules.
 *
 * @param text The robots.txt body.
 * @returns The groups, in file order.
 */
function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | undefined;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r\n|\r|\n/u)) {
    const line = rawLine.replace(/#.*$/u, "").trim();
    const colon = line.indexOf(":");
    if (colon <= 0) {
      continue;
    }
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (current === undefined || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current === undefined) {
      continue;
    }
    if ((key === "allow" || key === "disallow") && value !== "") {
      current.rules.push({
        allow: key === "allow",
        pattern: value,
        regex: compilePattern(normalizePath(value)),
      });
    } else if (key === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) {
        current.crawlDelaySeconds = seconds;
      }
    }
  }
  return groups;
}

/**
 * Picks the rules in a robots.txt that apply to a crawler: every group naming
 * its product token, or else every `*` group (RFC 9309 §2.2.1).
 *
 * @param text The robots.txt body.
 * @param productToken The crawler's name, e.g. `PublicMeetingsBot`.
 * @returns The policy for that crawler.
 */
export function parseRobots(text: string, productToken: string): RobotsPolicy {
  const groups = parseGroups(text);
  const token = productToken.toLowerCase();
  let matched = groups.filter((g) => g.agents.includes(token));
  if (matched.length === 0) {
    matched = groups.filter((g) => g.agents.includes("*"));
  }
  const delays = matched.flatMap((g) =>
    g.crawlDelaySeconds === undefined ? [] : [g.crawlDelaySeconds],
  );
  return {
    rules: matched.flatMap((g) => g.rules),
    ...(delays.length > 0 && { crawlDelaySeconds: Math.max(...delays) }),
  };
}

/**
 * Decides whether a URL may be fetched. The longest matching rule wins, and
 * `Allow` wins a tie (RFC 9309 §2.2.2). `/robots.txt` is always allowed.
 *
 * @param policy The crawler's policy for the URL's origin.
 * @param url The URL to check.
 * @returns Whether the crawler may fetch it.
 */
export function isAllowed(policy: RobotsPolicy, url: URL): boolean {
  if (url.pathname === "/robots.txt") {
    return true;
  }
  const path = normalizePath(`${url.pathname}${url.search}`);
  let best: RobotsRule | undefined;
  for (const rule of policy.rules) {
    if (!rule.regex.test(path)) {
      continue;
    }
    const longer =
      best === undefined || rule.pattern.length > best.pattern.length;
    const tieAllow =
      best !== undefined &&
      rule.pattern.length === best.pattern.length &&
      rule.allow;
    if (longer || tieAllow) {
      best = rule;
    }
  }
  return best?.allow ?? true;
}

/** robots.txt forbids a URL, or couldn't be read (which forbids everything). */
export class RobotsDisallowedError extends Error {
  readonly url: string;

  /**
   * @param url The URL that was refused.
   */
  constructor(url: string) {
    super(`robots.txt disallows ${url}`);
    this.name = "RobotsDisallowedError";
    this.url = url;
  }
}

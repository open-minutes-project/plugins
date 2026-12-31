/**
 * Records a conformance fixture from the live site. From the repository root:
 *
 *     pnpm record source-<plugin>/fixtures/<case>
 *
 * The directory must hold a `fixture.json` with `config`, `now` and `range`
 * (and optionally `refs`); its responses are replaced.
 */
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createPoliteFetch, type SourcePlugin } from "../src/index.ts";
import { recordFixture } from "../src/testing/record.ts";

const [arg] = process.argv.slice(2);
if (arg === undefined) {
  throw new Error("usage: pnpm record source-<plugin>/fixtures/<case>");
}
const dir = resolve(arg);
const entry = pathToFileURL(join(dir, "..", "..", "src", "index.ts"));
const { default: plugin } = (await import(entry.href)) as {
  default: SourcePlugin<unknown>;
};
// Meeting records are read as the app reads them: identified and rate-limited,
// even where robots.txt disallows them.
const polite = createPoliteFetch({ robots: "public-records" });
const { logs, saved } = await recordFixture(plugin, dir, (input, init) => {
  console.log(String(input));
  return polite(input, init);
});
for (const { level, message, fields } of logs) {
  console.log(`${level}: ${message}`, fields ?? "");
}
console.log(`Saved ${saved} responses. Now run: pnpm test -u`);

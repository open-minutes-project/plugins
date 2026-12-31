# Source SDK

The interface every source plugin implements, the records plugins return, and a
conformance kit to test them. Background and terms are in the Open Minutes app's
`PLAN.md` and `GLOSSARY.md`.

- `@pma/source-sdk`: the interface, record schemas, and helpers. Runs on
  Workers.
- `@pma/source-sdk/testing`: the conformance suite, fixture loader and recorder.
  Uses Node APIs, so import it from tests only.
- `@pma/source-sdk/testing/vitest`: `testFixtures`, the test every plugin runs.

[`source-example`](../source-example) is a complete plugin to copy.

## How a plugin works

A plugin is an object with an `id`, a `version`, a `configSchema`, a `tenant`,
and two methods. `detect` and `listBodies` are optional, and let an admin set up
a government from its URL. The host calls them; the plugin never stores anything
or reaches the network itself.

```ts
import {
  definePlugin,
  fetchJson,
  originUrl,
  timeZone,
  z,
} from "@pma/source-sdk";

export default definePlugin({
  id: "my-platform", // kebab-case, stable forever
  version: "1.0.0", // semver; bump when output changes
  configSchema: z.strictObject({ baseUrl: originUrl, timeZone }),
  // Which government a source reads, from its settings.
  tenant: (config) => new URL(config.baseUrl).host,
  async listMeetings(ctx, range) {
    // → { meetings: [{ ref, title?, start?, status? }], raw: [...] }
  },
  async getMeeting(ctx, ref) {
    // → { meeting: { ...full record }, raw: [...] }
  },
});
```

- **`configSchema`** validates one source's settings (a base URL, a platform's
  organization ID, which bodies to read). The admin enters them; the host parses
  them before every run and passes the result as `ctx.config`. Use `originUrl`
  for a site's address, and require `timeZone` unless the plugin serves one
  government: a default would be silently wrong elsewhere.
- **`listMeetings(ctx, range)`** returns every meeting whose local start date is
  in `range` (inclusive `YYYY-MM-DD` dates). Handle pagination inside. Each
  listing has a `ref`.
- **`getMeeting(ctx, ref)`** reads one meeting fully: bodies, times, agenda
  items, artifacts.

### Refs

A `ref` is any string the plugin can read a meeting back from. The host treats
it as opaque. Use the source's own key: a URL path (Clackamas County uses the
full path, since dates repeat), a platform meeting ID, or a prefixed form when
one plugin reads a source two ways (Happy Valley's portal meetings as
`meeting:{id}` and its Document Library PDFs as
`library:{folder guid}:{date}:{session}`).

### The context

| `ctx.`   | What                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config` | Parsed settings.                                                                                                                                              |
| `fetch`  | The host's polite `fetch` (see [below](#the-polite-fetch)): rate-limited per host, respects robots.txt, sends the app's User-Agent. Use it for every request. |
| `log`    | `debug/info/warn/error(message, fields?)`, kept with the import run.                                                                                          |
| `cache`  | Small string key-value store scoped to the source, for state between runs (e.g. last page number). Not for records.                                           |
| `now()`  | The current time. Use it instead of `Date.now()` so tests are repeatable.                                                                                     |

`fetchText(ctx, url, init?)` and `fetchJson(ctx, url, init?)` wrap `ctx.fetch`,
throw `HttpError` on non-2xx, and return the raw payload alongside the body.

### Reading text, dates and times

Use these rather than writing another month table. Each returns undefined for
what it can't read, so the plugin decides whether that's an error.

| Helper                          | What                                                                    |
| ------------------------------- | ----------------------------------------------------------------------- |
| `tidyText(text)`                | One line: whitespace collapsed, invisible characters dropped            |
| `writtenDate(month, day, year)` | `YYYY-MM-DD` from a written date; months may be cut short               |
| `calendarDate(y, m, d)`         | `YYYY-MM-DD` from numbers                                               |
| `readClockTime(text)`           | `HH:mm` from text such as `2:00 PM` or `9:30 a.m.`                      |
| `clockTime(hour, minute, half)` | The same from its parts                                                 |
| `addDays(date, n)`              | A date some days away                                                   |
| `startAt(date, time, zone)`     | A meeting's `start`, marked `startTimeUnknown` when `time` is undefined |

### Records

Schemas are in [`src/records.ts`](src/records.ts); the host rejects anything
that doesn't match. The rules that matter most:

- **Identifiers** are `{ scheme, value }` pairs (ADR 0002). Every meeting has at
  least one, stable across runs; the host finds the existing record through
  them. Identifiers are unique across the whole database, so a plugin for a
  platform many governments use names record schemes with
  `recordScheme(PLUGIN_ID, tenant, kind)`, e.g. `boardbook:1564:meeting`, and
  declares `tenant(config)`. A plugin for one government's own site may use
  `<plugin id>:<kind>`.
- **Bodies** are identifiers too (`my-platform:body` → `"council"`). A joint
  session lists every body convened (ADR 0003). The source's configuration maps
  them to bodies in the app.
- **Times** are UTC instants (`...Z`) plus the meeting's IANA `timeZone`. Use
  `zonedToUtc("2026-12-03T19:00", "America/Los_Angeles")` when the source gives
  local times. When it gives a date but no time, spread
  `startAt(date, undefined, timeZone)`: it sets `startTimeUnknown`, so the host
  shows the date alone instead of midnight.
- **Status** is `scheduled`, `held`, `cancelled` or `rescheduled`. Never mark a
  meeting `held` because its date has passed; only when the source says so or an
  artifact (minutes, a recording) proves it.
- **Closed sessions** set `closed: true` and `closedAuthority` (e.g.
  `ORS 192.660(2)(e)`). When only part of a meeting is closed (an executive
  session on an open meeting's agenda), set them on those agenda items instead
  and leave the meeting open.
- **Agenda items** have a `key` unique within the meeting, so artifacts can
  point at them with `agendaItemKey`. Link a `matter` only when the source gives
  a durable reference such as a file number (ADR 0005).
- **Artifacts** are typed (`agenda`, `packet`, `minutes`, `attachment`, `video`,
  `audio`, `transcript`) with the body's own label as `title` (ADR 0004).
  Minutes carry `stage: "draft" | "approved"`; transcripts carry an `origin`.
  When an artifact is a section of a page rather than its own file, put its text
  in `inline` so the host can hash it.
- **Extras** hold platform-only fields as JSON. Write your own keys; the host
  namespaces them under the plugin ID (ADR 0006).
- **Raw payloads** are the text responses the records came from (`raw` on both
  results). The host stores them so a fixed parser can re-run without fetching
  again. Binary documents are artifacts, not raw payloads. If the plugin acts on
  a non-200 response (reading a redirect as "no minutes yet"), return it too
  with its `status`, so a replay sees the same answer.

### Runtime rules

Plugins are bundled into the ingest Worker. Use web-standard APIs only (plus
`nodejs_compat`), no file system and no native dependencies. Lint rejects
`node:` imports in `src/` outside tests. Parse source responses with a schema
too, so a changed site fails loudly instead of importing nothing.

## Testing with the conformance kit

Save real responses as fixtures and run the suite against them. Each fixture is
a directory under the plugin's `fixtures/`:

```
fixtures/<case>/
  fixture.json      settings, time, range, and URL → file map
  responses/…       saved response bodies
  output.json       snapshot of the plugin's output (written by the test)
  problems.json     snapshot of its warnings and errors, when it logs any
```

`fixture.json`:

```json
{
  "description": "What this case covers",
  "config": {
    "baseUrl": "https://meetings.example.gov",
    "timeZone": "America/Los_Angeles"
  },
  "invalidConfigs": [{ "baseUrl": "https://meetings.example.gov" }],
  "now": "2026-12-12T20:00:00Z",
  "range": { "from": "2026-12-01", "to": "2026-12-31" },
  "refs": ["101"],
  "responses": {
    "https://meetings.example.gov/api/meetings/101": {
      "file": "responses/meeting-101.json",
      "mediaType": "application/json"
    }
  }
}
```

`refs` is optional and defaults to every listed meeting. Response URLs must
match exactly what the plugin requests; an unknown URL fails with its name.

### Recording a fixture

Write a `fixture.json` without `responses`, then let the recorder run the plugin
against the live site and save what it reads, with the app's own polite `fetch`:

```sh
pnpm record source-<plugin>/fixtures/<case>
pnpm test -u
```

It replaces the fixture's earlier responses. Read what it saved before
committing: this repository is public, so trim anything that isn't a public
meeting record, such as meeting passcodes.

### The test

```ts
import { testFixtures } from "@pma/source-sdk/testing/vitest";

import plugin from "./index.ts";

testFixtures(plugin, new URL("../fixtures/", import.meta.url));
```

It runs `runConformance` on every fixture, which checks that:

- `id` is kebab-case and `version` is semver;
- `configSchema` accepts `config` and rejects every `invalidConfigs` entry;
- both methods return valid records, with raw payloads the plugin actually
  fetched through `ctx.fetch` (the global `fetch` is disabled during the run);
- `getMeeting` returns the `ref` it was asked for, and listed meetings start
  inside the range in their own time zone;
- two runs in fresh contexts give identical output;
- each call gives the same answer when replayed from the raw payloads it
  returned, with an empty cache;
- each call throws, or logs a warning, when a page it reads is replaced by an
  error page with status 200. Look for something every real page has (a wrapper,
  a heading) and throw without it: the host takes an empty answer at its word,
  and removes the agenda items it had stored.

The snapshot catches parser changes: review the diff in `output.json`, then
accept it with `pnpm test -u`. When a site is redesigned, save new fixtures and
the old snapshot shows what changed.

## For the host

The ingest Worker uses the same pieces: `parseConfig`, `parseListMeetingsResult`
and `parseGetMeetingResult` validate everything crossing the boundary, and
`createReplayFetch(responsesFromRaw(raw))` re-runs a plugin over stored raw
payloads without the network.

### The polite fetch

`createPoliteFetch(options)` builds the `ctx.fetch` plugins get. Make one per
Worker isolate (or per import run) and share it across plugins:

```ts
import { createPoliteFetch } from "@pma/source-sdk";

const fetch = createPoliteFetch({ store: responseCache });
```

- **Identifies itself**: every request carries `defaultUserAgent`,
  `OpenMinutes/1.0 (open-minutes-project)`, overriding any User-Agent a plugin
  sets. Keep web addresses out of it: some vendors' firewalls refuse a
  User-Agent that contains one.
- **Obeys robots.txt** (RFC 9309), read once per origin per 24 hours. Groups
  naming `OpenMinutes` win over `*`; the longest rule wins. A 4xx for robots.txt
  allows everything; a 5xx, 429 or network error forbids everything. A refused
  URL throws `RobotsDisallowedError`, so the run logs it rather than importing a
  gap silently. The ingest Worker runs in `robots: "public-records"` mode
  instead (ADR 0010): meeting records are fetched even where robots.txt
  disallows them, still identified and rate-limited, and each override is
  logged. Plugins don't choose the mode, and must only request meeting records
  and the listings that lead to them.
- **Rate-limits per host**: requests to one host start at least 1 second apart,
  or the site's `Crawl-delay` (capped at 30 seconds). The limits live in memory,
  so they space requests within one invocation; run one import per source at a
  time so separate invocations don't double up.
- **Retries** GET and HEAD after a 429, 500, 502, 503, 504 or network error, up
  to twice, waiting `Retry-After` (and holding the whole host) or backing off 2
  s, 4 s. A `Retry-After` over a minute isn't waited out: the response is
  returned as is.
- **Gives up** on a site that hasn't started to answer after 60 seconds, and
  tries again as after a network error. Reading the body isn't limited, so large
  documents still download.
- **Caches** when given a `store` (the same `get`/`put` shape as the plugin
  cache, e.g. KV): textual 200 responses with an `ETag`, `Last-Modified` or
  `max-age`, up to 1 MB, unless marked `no-store`. Fresh entries skip the
  network; stale ones are revalidated with `If-None-Match`/`If-Modified-Since`,
  so an unchanged page costs the source a 304. Served entries carry
  `x-polite-cache: hit` or `revalidated`.

Every option (intervals, retries, clock, the underlying `fetch`) can be set, so
tests run against a fake network without waiting.

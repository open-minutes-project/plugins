# Clackamas County source plugin

Reads Clackamas County meetings from the county's Drupal site,
`www.clackamas.us/meetings/…`. What the site looks like and why the plugin reads
it this way is in
[docs/research/initial-bodies.md](../../docs/research/initial-bodies.md#clackamas-county);
the plugin interface is in the
[SDK README](../../packages/source-sdk/README.md).

- [`src/index.ts`](src/index.ts): the plugin. One source reads one listing and
  pages back through it (newest first, `?page=N`) until it passes the requested
  range.
- [`src/page.ts`](src/page.ts) and [`src/materials.ts`](src/materials.ts): one
  meeting page. One parser handles both layouts, detected from the markup: the
  inline layout (business meetings from 2025-10-16, and C4 and policy sessions)
  and the older Drupal link fields.
- [`src/agenda.ts`](src/agenda.ts): agenda HTML into numbered items (`VI.C.2`),
  each item's documents, and the joint bodies whose sections appear. It reads
  nested lists, older paragraph headings, and C4's time tables.
- [`fixtures/`](fixtures): saved pages from the live site, December 2026.

## What it returns

- **Refs and identifiers** are the meeting page's full path, e.g.
  `/meetings/bcc/presentation/2026-12-15-1`. Never the date alone: a second
  meeting on the same day gets a `-0`, `-1` suffix. Identifier scheme:
  `clackamas-county:path`.
- **Bodies** (scheme `clackamas-county:body`): the source's own `body`, plus
  `housing-authority`, `wes` and `ncprd` when the agenda has a section for them
  ("WATER ENVIRONMENT SERVICES CONSENT AGENDA") or the title names them
  ("Executive Sessions: BCC, WES and NCPRD"). Items and documents in such a
  section carry that body too.
- **Artifacts**:
  - The inline agenda and minutes are page sections (`…#agenda`, `…#minutes`)
    with their HTML in `inline`, so the host hashes them. Minutes are `draft`
    while the heading says "Draft minutes". In the field layout, the body-text
    agenda is an inline artifact at the page URL.
  - Agenda item documents are `attachment`s pointing at their item. Links on
    `dochub.clackamas.us` are rewritten to `docs.clackamas.us`, which serves the
    same files. `/node/…` short links are kept as published; they 301 to
    `docs.clackamas.us`, so the host must follow redirects when it downloads.
  - YouTube links are `video` artifacts with `youtubeId` in extras, and
    `startSeconds` when one video covers several policy sessions.
  - Policy session MP3s (2017 to early 2020) are `audio`.
- **Status**: `cancelled` when the title says so ("CANCELED", "IN RECESS",
  "There will be no…"); `held` only when minutes, video or audio exist;
  otherwise `scheduled`.
- **Executive sessions** (titles starting "Executive Session") are
  `closed: true`, with every ORS 192.660 citation from the page joined in
  `closedAuthority`.
- **Extras**: `layout` (`inline` or `fields`) on the meeting; `withdrawn` on
  struck-through items; `time` on C4 items.

## Settings

| Key        | What                                                  |
| ---------- | ----------------------------------------------------- |
| `listing`  | Listing path, e.g. `/meetings/bcc/business`           |
| `body`     | Code of the listing's own body, e.g. `bcc`            |
| `baseUrl`  | The site, default `https://www.clackamas.us`          |
| `timeZone` | Default `America/Los_Angeles`                         |
| `maxPages` | Most listing pages per call, default 100 (loop guard) |

## Sources to configure

One source per listing. Map `clackamas-county:body` values to the app's bodies:
`bcc` → Board of County Commissioners, `c4` → C4, `c4-metro` → C4 Metro
Subcommittee, `housing-authority` → Housing Authority of Clackamas County, `wes`
→ Water Environment Services, `ncprd` → North Clackamas Parks and Recreation
District.

| Source                | `listing`                    | `body`     | Listing starts |
| --------------------- | ---------------------------- | ---------- | -------------- |
| BCC business meetings | `/meetings/bcc/business`     | `bcc`      | 2012-01-05     |
| BCC policy sessions   | `/meetings/bcc/presentation` | `bcc`      | 2017-01-10     |
| BCC issues & updates  | `/meetings/bcc/issues`       | `bcc`      | 2021-03-23     |
| BCC land use hearings | `/meetings/bcc/landuse`      | `bcc`      | 2018-08-01     |
| Other BCC meetings    | `/meetings/bcc/other`        | `bcc`      | 2020-03-16     |
| C4                    | `/meetings/c4/c4meetings`    | `c4`       | 2024-03-07     |
| C4 Metro Subcommittee | `/meetings/c4/metro`         | `c4-metro` | 2024-04-17     |

The Housing Authority, WES and NCPRD have no listings here; their meetings come
in through the BCC sources. NCPRD's own site (`ncprd.org`) is a separate JSON
API and a separate plugin.

## Limits

- The site caches listings for up to six hours, so a new meeting can take that
  long to appear.
- Agendas from before about 2016 are plain numbered paragraphs; only their bold
  section headings become items. Their documents, where there are any, come from
  the link fields.
- Agenda items don't link matters: the site has no durable item or file IDs
  beyond the document UUIDs.
- The 2010–2016 year index pages (`/bcc/business2010` …) and Internet Archive
  video are the archive backfill milestone, not this plugin's listings.

## Refreshing fixtures

Each fixture's `responses/` are pages saved from the live site with the app's
User-Agent, one request a second. To add a case, save the listing and meeting
pages the plugin requests under `responses/`, list them in `fixture.json`, and
run `pnpm test -u` to write `output.json`; review the snapshot before
committing.

# City of Portland source plugin

Reads Portland City Council and its committees from the city's Drupal site,
`www.portland.gov/council/agenda/…`. The plugin interface is in the
[SDK README](../source-sdk/README.md).

- [`src/index.ts`](src/index.ts): the plugin. One source reads every agenda in
  the listing `/council/agenda/all?committee=All` (newest first, 20 a page,
  `&page=N`), then each agenda page in the range for its sessions.
- [`src/page.ts`](src/page.ts): one agenda page and its sessions.
- [`src/items.ts`](src/items.ts) and [`src/fields.ts`](src/fields.ts): a
  session's agenda items, their council documents, actions and votes.
- [`src/paths.ts`](src/paths.ts): agenda paths, refs and identifiers.
- [`fixtures/`](fixtures): saved pages from the live site, December 2026,
  trimmed to the breadcrumb and `<main>` (the parts the plugin reads).

## What the site looks like

- **Agenda pages** are `/council/agenda/{YYYY}/{M}/{D}` for City Council and
  `/council/agenda/{committee}/{YYYY}/{M}/{D}` for a committee, with `-0`, `-1`
  when two fall on one day. One Council agenda often holds two sessions (a
  Wednesday and the Thursday after), each a `.relation--type-council-session`
  block with its UTC start in `<time datetime>` and an embedded YouTube video.
- **Items** follow each session under section headings ("Consent agenda",
  "Regular agenda"). Most embed a council document: a title linking its page,
  its type, and labelled fields ("Document number", "Introduced by", "City
  department", "Ordinance number"). After the meeting the clerk adds the
  "Council action", motions, and the roll call; committee sessions also get a
  "Session status" ("Adjourned"), members in attendance, and notes.
- **Committees** change with Council's terms: the ones that ran from January 15,
  2025 to March 30, 2026 keep that range in their names and slugs.
- There are no agenda or minutes files: the page is the agenda and the record of
  actions. Committee minutes are approved later as items linking
  `efiles.portlandoregon.gov`.

## What it returns

- **Refs** are the agenda page path plus the session's relation ID,
  `/council/agenda/2026/12/16#26617`. The identifier is that relation ID
  (`portland-gov:session`), stable while the clerk edits the agenda.
- **Bodies** (scheme `portland-gov:body`): `council`, or the committee's slug
  from the path, such as `public-works-committee` or `committee-whole`.
  `listBodies` reads the listing's committee filter, past committees included.
- **Title** is City Council or the committee's name, without its term.
- **Status**: `held` once the session is "Adjourned" or any item has an action
  or vote; `cancelled` when the session status or the agenda title says so;
  otherwise `scheduled`.
- **Agenda items** keep the site's number as `order` and the relation ID as
  `key`. An item with a council document number (`2026-447`) links a matter with
  scheme `portland-gov:document`. Section, document type, labelled fields,
  action notes and votes are in extras. Items under an executive session heading
  are `closed`, with their ORS citation.
- **Artifacts**: the session's part of the page as an inline `agenda`
  (`…#relation-{id}`), the YouTube `video` (`youtubeId` in extras), and each
  item's council document page and other links as `attachment`s.
- **Extras**: the agenda's title, session status, members in attendance and
  session notes.

## Settings

| Key        | What                                                  |
| ---------- | ----------------------------------------------------- |
| `baseUrl`  | The site, default `https://www.portland.gov`          |
| `timeZone` | Default `America/Los_Angeles`                         |
| `maxPages` | Most listing pages per call, default 100 (loop guard) |

All settings have defaults, so a source's config can be `{}`. Map the bodies to
track with the source's body mappings; meetings of unmapped committees are
skipped.

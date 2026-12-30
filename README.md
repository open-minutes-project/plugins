# Open Minutes source plugins

Source plugins for the [Open Minutes Project](https://openminutesproject.org),
which collects public meeting records (agendas, minutes, recordings and
transcripts) from the sites governments publish them on. Each plugin reads one
kind of site and returns meetings in a common shape.

| Package                                                  | Reads                                           |
| -------------------------------------------------------- | ----------------------------------------------- |
| [`source-sdk`](source-sdk)                               | The interface plugins implement, and a test kit |
| [`source-example`](source-example)                       | A complete plugin to copy                       |
| [`source-boardbook`](source-boardbook)                   | BoardBook Premier (school boards)               |
| [`source-diligent-community`](source-diligent-community) | Diligent Community (formerly iCompass)          |
| [`source-civicclerk`](source-civicclerk)                 | CivicClerk portals                              |
| [`source-clackamas-county`](source-clackamas-county)     | clackamas.us meeting pages                      |
| [`source-portland-gov`](source-portland-gov)             | portland.gov City Council and committee agendas |
| [`source-legistar`](source-legistar)                     | Granicus Legistar's Web API                     |
| [`source-primegov`](source-primegov)                     | PrimeGov public portals                         |
| [`source-granicus`](source-granicus)                     | Granicus meeting archives (ViewPublisher pages) |

Name a plugin `source-<platform>` for a vendor platform (BoardDocs, Legistar) or
`source-<jurisdiction>` for one government's own site. Start from
`source-example`; the [SDK README](source-sdk/README.md) explains how a plugin
works and how to test it against saved fixtures.

## Rules for plugins

- Plugins run on Cloudflare Workers, each in its own sandbox: use web-standard
  APIs only. Lint rejects `node:` imports outside tests.
- Fetch only through `ctx.fetch`. The host identifies itself, rate-limits per
  host and logs every request; plugins never reach the network another way, and
  read nothing beyond the public meeting records.
- Settings that pick which bodies or meetings to read belong to the host (body
  mappings, title rules, recording channels), not to a plugin. Implement
  `detect` and `listBodies` so a government can be set up without code.
- Every plugin has fixtures (saved responses plus the expected output) and
  passes the SDK's conformance suite.

## Setup

1. Install [mise](https://mise.jdx.dev/), then run `mise install` for the pinned
   Node and pnpm.
2. `pnpm install`

| Command          | What                                  |
| ---------------- | ------------------------------------- |
| `pnpm check`     | Lint (oxlint), format check, spelling |
| `pnpm fix`       | Auto-fix lint and formatting          |
| `pnpm typecheck` | TypeScript in every package           |
| `pnpm test`      | Unit and fixture tests (Vitest)       |
| `pnpm record`    | Save a fixture from a live site       |

CI runs `pnpm check`, `pnpm typecheck` and `pnpm test` on every pull request and
on `main`.

## How the app uses this repo

The Open Minutes app clones this repository into its `plugins/` folder at the
commit pinned in its `plugins.json`, and bundles each `source-*` package into
the sandboxes its import Worker runs. A change here reaches the site once the
app bumps that pin (`pnpm plugins:update` there).

History before this repository was created comes from the app's repository, so
issue and pull request numbers in older commit messages refer to that
repository.

## License

[GNU Affero General Public License v3.0 or later](LICENSE) (AGPL-3.0-or-later).
Versions published before this change remain available under the MIT license.

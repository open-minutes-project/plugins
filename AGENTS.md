# Agent guide

Read [README.md](README.md) for what this repo is and the rules for plugins, and
[source-sdk/README.md](source-sdk/README.md) for how to write and test a plugin.

## Done means green

Before pushing, run what CI runs: `pnpm check`, `pnpm typecheck`, `pnpm test`.

## Conventions

- This repository is public. Never commit secrets, tokens or private data.
  Fixtures hold only public meeting records.
- TypeScript, run directly by Node (type stripping): use only erasable syntax
  (no `enum`, no parameter properties).
- Each package's `exports` point at `src/` (no build step). Plugins depend on
  `@pma/source-sdk` with `workspace:*`.
- oxlint runs with the pedantic category (300 lines per file, 50 per function):
  exported and top-level functions need a JSDoc with `@param` and `@returns`.
- Add new real words to `project-words.txt` (kept sorted) when cspell flags
  them.
- Changes to `source-sdk` affect the app too (its import Worker uses the SDK),
  so keep them backward compatible or land the app change alongside.

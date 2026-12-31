# Example source plugin

A complete plugin for a made-up JSON meetings API at
`https://meetings.example.gov`. Copy it to start a new plugin; the
[SDK README](../source-sdk/README.md) explains each part.

- [`src/index.ts`](src/index.ts): the plugin. It validates the API's responses
  with schemas, converts local times to UTC, tags joint sessions with every
  body, links matters only from file numbers, and marks a meeting `held` only
  when minutes or a recording exist.
- [`fixtures/december-2026`](fixtures/december-2026): saved responses for one
  month with a joint session, a cancellation, a reschedule, and an executive
  session, plus the snapshot of the plugin's output.
- [`src/index.test.ts`](src/index.test.ts): runs the conformance suite on every
  fixture.

Settings:

| Key        | What                                                      |
| ---------- | --------------------------------------------------------- |
| `baseUrl`  | Where the API lives, without a trailing slash             |
| `timeZone` | Zone of the API's local times, e.g. `America/Los_Angeles` |
| `bodies`   | Body codes to list; all if absent                         |

`baseUrl` is a setting so the same plugin can read a static copy of the
fixtures, e.g. to demonstrate an import end to end.

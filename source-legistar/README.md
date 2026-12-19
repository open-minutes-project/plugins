# Legistar source plugin

Reads a government's records from Granicus Legistar, which many US cities,
counties and regional governments use for agendas, minutes and votes. Each
customer is a _client_ with a public site at `{client}.legistar.com` (Oregon
Metro's is `oregonmetro.legistar.com`) and the same records in Legistar's public
Web API at `https://webapi.legistar.com/v1/{client}`. This plugin reads the API,
which needs no key for most clients.

## Settings

| Setting    | Default                          | What                                       |
| ---------- | -------------------------------- | ------------------------------------------ |
| `client`   | (required)                       | The subdomain of `{client}.legistar.com`   |
| `apiBase`  | `https://webapi.legistar.com/v1` | The Web API, without a trailing slash      |
| `timeZone` | `America/Los_Angeles`            | Zone of the client's local dates and times |

`detect` reads the client from a `{client}.legistar.com` page or a Web API URL.
`listBodies` lists the client's active bodies from `GET /bodies`.

## What it reads

- `GET /events?$filter=EventDate ge datetime'{from}' and EventDate lt datetime'{day after to}'`,
  1,000 rows a page (the API's limit), lists meetings. The ref is the `EventId`.
- `GET /events/{id}` and
  `GET /events/{id}/eventitems?AgendaNote=1&MinutesNote=1&Attachments=1` read
  one meeting.

Every request sends `Accept: application/json`, since the API answers XML to a
browser's `Accept` header.

From those it returns:

- **Bodies** as two identifiers: `legistar:body` → `{client}:{BodyId}`, which is
  durable, and `legistar:body-name` → `{client}:{BodyName}`, so a source can be
  mapped by name before anyone has looked up the IDs. The host uses whichever
  the source maps.
- **Times.** `EventDate` is the local date at midnight and `EventTime` the local
  time as written (`2:00 PM`). An event with no readable time starts at local
  midnight.
- **Status.** Legistar has no cancelled flag, so a meeting is `cancelled` when
  its comment, location or agenda status says "cancelled". It's `held` once it
  has minutes or a recording, otherwise `scheduled`. "Rescheduled" isn't read,
  because clerks write it on the new meeting too.
- **Agenda items** from event items with a title, in agenda order, with items
  only on the minutes last. Each has its `EventItemId` as an identifier, its
  agenda number as `order`, its agenda note as `description`, and its matter
  (`legistar:{client}:matter` → `MatterId`) when it has one. Extras keep the
  matter's file number, type and status, the action, the result (`Pass`/`Fail`),
  the tally, the mover and seconder, and whether it was on the consent agenda.
  An item titled "Executive Session …" is `closed`, with the statutes its title
  cites as `closedAuthority`.
- **Artifacts:** the agenda (`EventAgendaFile`), the minutes
  (`EventMinutesFile`, `approved` when `EventMinutesStatusName` is `Final`,
  otherwise `draft`), the recording (`EventVideoPath`), and each matter
  attachment as an `attachment` of its agenda item. A matter on the agenda twice
  lists its attachments once.
- **Source page:** `EventInSiteURL` (the meeting's page on the Legistar site),
  or the client's calendar.

## Not yet

- Roll call votes (`GET /eventitems/{id}/votes`): the records have no place for
  them yet, so only the tally is kept.
- The agenda packet: Legistar builds it on the site (`View.ashx?M=PA`) and the
  API doesn't link it.
- Clients that require an API token.

## Fixtures

`fixtures/december-2026` is synthetic: responses in the Web API's shape for a
made-up client, because the API couldn't be reached from where the plugin was
written. Replace it with saved responses from a real client (the host keeps
every run's raw payloads) once there are some.

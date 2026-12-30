# Legistar source plugin

Reads a government's records from Granicus Legistar, which many US cities,
counties and regional governments use for agendas, minutes and votes. Each
customer is a _client_ with a public site at `{client}.legistar.com` (Oregon
Metro's is `oregonmetro.legistar.com`) and the same records in Legistar's public
Web API at `https://webapi.legistar.com/v1/{client}`. This plugin reads the API,
which needs no key for most clients.

## Settings

| Setting    | Default                          | What                                                             |
| ---------- | -------------------------------- | ---------------------------------------------------------------- |
| `client`   | (required)                       | The subdomain of `{client}.legistar.com`                         |
| `apiBase`  | `https://webapi.legistar.com/v1` | The Web API, without a trailing slash                            |
| `timeZone` | (required)                       | Zone of the client's dates and times, e.g. `America/Los_Angeles` |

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
  time as written (`2:00 PM`). An event with no readable time gets
  `startTimeUnknown`.
- **Status.** Legistar has no cancelled flag, so a meeting is `cancelled` when
  its comment, location or agenda status says "cancelled". It's `held` once it
  has minutes or a recording, otherwise `scheduled`. "Rescheduled" isn't read,
  because clerks write it on the new meeting too.
- **Agenda items** from event items with a title, in agenda order, with items
  only on the minutes last. Each has its `EventItemId` as an identifier, its
  agenda number as `order`, its agenda note as `description`, and its matter
  (`legistar:{client}:matter` → `MatterId`) when it has one. The matter gets no
  title, so the host uses the item's: clients use `EventItemMatterName` as they
  like, and Metro puts a staff member's name there. Extras keep the matter's
  file number, type and status, the action, the result (`Pass`/`Fail`), the
  tally, the mover and seconder, and whether it was on the consent agenda. An
  item titled "Executive Session …" is `closed`, with the statutes its title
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

- `oregon-metro-november-2026`: real responses for Oregon Metro, taken from the
  raw payloads the app keeps of its imports, since the API refuses most
  networks. A held council meeting with a resolution, its vote and attachments,
  and a cancelled work session. The list is cut to three events, and the minutes
  notes, which the plugin doesn't read, are left out.
- `december-2026`: synthetic responses for a made-up client, for what the real
  ones don't show: a recording, a consent item, a matter on the agenda twice and
  an executive session.

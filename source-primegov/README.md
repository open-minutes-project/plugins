<!-- cspell:ignore Committeees -->

# PrimeGov source plugin

Reads meetings from [PrimeGov](https://www.primegov.com) (Granicus) public
portals at `{government}.primegov.com/public/portal`. The first sources are the
City of Gresham (`gresham.primegov.com`) and Multnomah County
(`multco.primegov.com`, from December 2026).

The portal's pages read a small JSON API, which the plugin reads too, checking
each response with a schema. The [SDK README](../source-sdk/README.md) covers
the interface and the conformance kit.

## Settings

| Key        | What                                                         |
| ---------- | ------------------------------------------------------------ |
| `baseUrl`  | The portal's origin, e.g. `https://gresham.primegov.com`     |
| `timeZone` | Zone of the portal's local times, e.g. `America/Los_Angeles` |

Pasting a portal URL into the admin's "Add a government" flow fills in `baseUrl`
(`detect`), and `listBodies` reads the portal's committees.

## What it reads

| Request                                                 | Gives                                        |
| ------------------------------------------------------- | -------------------------------------------- |
| `/api/v2/PublicPortal/ListArchivedMeetings?year={y}`    | One year's meetings with their documents     |
| `/api/v2/PublicPortal/ListUpcomingMeetings`             | Meetings still to come                       |
| `/Portal/Meeting?meetingTemplateId={id}`                | An HTML agenda, packet or minutes: the items |
| `/api/committee/GetCommitteeesListByShowInPublicPortal` | The committees, for `listBodies`             |

`listMeetings` reads each year the range touches plus the upcoming list.
PrimeGov has no endpoint for one meeting, so `getMeeting` reads the meeting's
year listing again (and the upcoming list when it isn't there), then one HTML
document for the agenda items: the HTML agenda, else the HTML packet, else the
HTML minutes. These pages run to several hundred KB.

## Records

- **Refs** are `{year}/{meeting id}`, e.g. `2026/918`. The meeting's identifier
  (`primegov:{host}:meeting`) is the bare ID.
- **Bodies** are the portal's committees: `primegov:body` →
  `{host}:committee:{id}`, e.g. `gresham.primegov.com:committee:1`. Meeting
  types (work session, business meeting) are not bodies; the host's title rules
  route meetings where a government files several bodies under one committee.
- **Artifacts** are the compiled documents, by template name: agendas, packets
  and minutes, and anything else (an action summary, a cancellation notice) as
  an attachment. HTML copies of a PDF are left out. Item attachments come from
  the HTML document. Swagit `videos/…` links are recordings; Swagit `events/…`
  links are a stream page without a video and are skipped.
- **Status** is `cancelled` when the title says so ("Cancelled …", or "NO
  MEETING" on a skipped regular date) or a cancellation notice is posted, `held`
  when there are minutes or a recording, else `scheduled`.
- **Closed sessions**: meetings titled "Executive Session" are closed. Their
  agendas are PDFs only, so no authority is read.

## Fixtures

Both fixtures were saved from the live portals in December 2026. To keep them
small, the year listing is cut to the meetings in range and the HTML pages to
their `td.agenda-item` cells, which is all the parser reads.

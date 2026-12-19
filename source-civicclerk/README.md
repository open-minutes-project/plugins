# CivicClerk source plugin

Reads [CivicClerk](https://www.civicplus.com/civicclerk/) public portals, such
as `https://oregoncityor.portal.civicclerk.com`, through the public API the
portal itself calls (`https://<tenant>.api.civicclerk.com/v1`, an OData
service). Used by Oregon City and Wilsonville, Oregon, and Vancouver,
Washington, among many others.

## What it reads

- **Events** (`/v1/Events`): one per meeting. Refs are event IDs. `listMeetings`
  filters on `startDateTime` and follows `@odata.nextLink`; `getMeeting` asks
  for one event with `$filter=id eq <ref>`.
- **Published files** on each event: `Agenda` becomes the agenda,
  `Agenda Packet` the packet, `Minutes` the minutes (a `draft` stage only when
  the file name says so), and anything else (written testimony, for example) an
  attachment. Each links to
  `/v1/Meetings/GetMeetingFileStream(fileId=<id>,plainText=false)`, the PDF the
  portal's viewer shows.
- **Recordings**: the event's `externalMediaUrl` (usually YouTube) or
  `youtubeVideoId`, as a video.
- **Bodies**: each event's category (`/v1/EventCategories`), as
  `civicclerk:category` → the category ID. `listBodies` lists the public
  categories.

Agenda items aren't read yet. The portal has them at `/v1/Meetings/<agendaId>`
(with attachments behind signed URLs); the event's `agendaId` is kept in extras
for when they are.

## Quirks

- **Times are local** but written with a `Z`: a 7 PM meeting is
  `2026-12-02T19:00:00Z`. The plugin drops the `Z` and converts from `timeZone`.
  Date filters compare the same local strings.
- **Cancellations** show only in text: the event name, description or agenda
  name says "CANCELLED" (or "CANCELED"). The plugin marks the meeting cancelled
  and drops a trailing "- CANCELLED" from the title.
- **Placeholders**: clerks sometimes leave an empty event beside the real one
  (Vancouver's Lodging Tax Advisory Committee on 2026-11-06). Past events with
  no files and no recording are skipped; future ones are listed as scheduled.
- A meeting is `held` only once minutes or a recording are published.

## Settings

| Key          | What                                                             |
| ------------ | ---------------------------------------------------------------- |
| `tenant`     | The portal host's first label, e.g. `oregoncityor`               |
| `timeZone`   | Zone of the portal's local times (default `America/Los_Angeles`) |
| `categories` | Event category IDs to list; all if absent (body mappings decide) |

`detect` reads the tenant from a portal or API URL.

## Fixtures

Responses keep only the fields the plugin reads, copied from the live API on
2026-12-19 (Oregon City, Vancouver and Wilsonville).

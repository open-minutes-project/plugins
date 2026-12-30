# Diligent Community source plugin

Reads a [Diligent Community](https://www.diligent.com/) meetings portal
(formerly iCompass), such as Happy Valley's at
`https://happyvalleyor.community.highbond.com`. Any other iCompass or Diligent
Community customer should work with the same plugin. Research behind it is in
the Open Minutes app's `docs/research/initial-body-sources.md`.

It reads a portal two ways, and one source can use either or both:

| Path             | Ref                                            | Covers (Happy Valley)    |
| ---------------- | ---------------------------------------------- | ------------------------ |
| Portal meetings  | `meeting:{Id}`                                 | 2025-08-19 onward        |
| Document Library | `library:{folder guid}:{YYYY-MM-DD}:{session}` | 2024-01-16 to 2025-07-15 |

## Portal meetings

The portal's own pages call a JSON API with no key:

- `GET /Services/MeetingsService.svc/meetings?from=…&to=…&loadall=true` lists
  meetings. The plugin keeps the configured `MeetingTypeId`s (one per body). A
  name starting `CANCELLED -` makes the meeting `cancelled`.
- `GET /Services/MeetingsService.svc/meetings/{id}/meetingData` gives the name
  (which ends with the date), time and location.
- `GET /Services/MeetingsService.svc/meetings/{id}/meetingDocuments` lists the
  documents: `DocumentType` 1 is the agenda, with its HTML inline; 4 the agenda
  packet PDF; 53 the approved minutes PDF, whose `Html` field is the ID of an
  HTML rendering; 10 the minutes PDF before approval.

`meetingData` has no date of its own. Most names end with one, but some don't
(Seattle's `Board Special Meeting: Public Hearing`), so those meetings' refs
carry the date the listing gave: `meeting:93:2027-01-09`.

From those it returns:

- **Agenda items** from the agenda HTML: each heading and item, its number,
  title, description (presenter, purpose), and its document links as
  `attachment` artifacts.
- **Executive sessions**: an agenda section titled "Executive Session …" is
  marked `closed` with the statutes it cites as `closedAuthority` (e.g.
  `ORS 192.660(2)(e), ORS 192.660(2)(p)`), and items under it are `closed` too.
  The meeting is closed as a whole only if every section is an executive
  session, apart from calling to order and adjourning.
- **Public speakers' names** are left out: tables under testimony, public
  comment and speaker headings (Seattle's `Testimony List`) aren't put in the
  item's description. The agenda document has them.
- **Agenda, packet and minutes** artifacts. Type 53 minutes are `approved`; type
  10 are `draft`, and are dropped once approved ones exist. Either marks the
  meeting `held`.
- **Recording and transcript.** The minutes end with a Zoom cloud recording link
  (`…zoom.us/rec/share/…`), read from the minutes' HTML rendering. It becomes a
  `video` artifact and a `transcript` artifact (`platform_captions`, WebVTT)
  with the same URL: Zoom's player loads the transcript from the share page, so
  there's no separate URL to give. Both carry
  `extras: { platform: "zoom", expires: true }`, plus the passcode when the
  minutes print one. These links expire after Zoom's retention period (about 12
  to 16 months), so the host must archive them promptly (#45).

## Document Library

Older records are flat PDFs in the portal's Document Library, in folders like
`2024/City Council`:

- `GET /api/documents?type=1` lists the root; `&id={folder guid}` lists a
  folder.
- Files are served at `/document/{guid}`.

Each configured folder's files are grouped into meetings by the date and session
in their names, for example `01-16-24 City Council Work Session Agenda Packet`
or `7_15_2025 City Council - Regular Session Agenda Packet`:

- Sessions are `work`, `regular`, `special` or (when the name has none)
  `meeting`. A work session and a regular session on the same date are separate
  meetings.
- `Agenda Packet` files become `packet` artifacts and `Minutes` files become
  `minutes` (approved), titled with the file's own name.
- "(Joint with …)" adds the named body as a `diligent-community:body-name`
  identifier.
- A file whose name doesn't parse is logged as an error on the import run, not
  skipped silently. List files that aren't meeting records (such as
  `2025 Zoom Links.pdf`) under `ignore`.
- File names carry no time, so each folder sets start times in `times`; a
  meeting without one has an unknown start time (`startTimeUnknown`, and
  `extras.startTime: "unknown"`).

The library has no agendas or recordings, so these meetings have no agenda items
and are `held` only when their minutes are present.

## Bodies

Every meeting lists its body as `diligent-community:meeting-type` with the
portal's `MeetingTypeId` (Happy Valley: City Council 22, Urban Renewal Agency
23, Planning Commission 50). Library folders name theirs with `meetingType`, so
the same body maps the same way from both paths.

## Settings

| Key            | What                                                                     |
| -------------- | ------------------------------------------------------------------------ |
| `baseUrl`      | The portal's origin, e.g. `https://happyvalleyor.community.highbond.com` |
| `timeZone`     | Zone of the portal's local times, e.g. `America/Los_Angeles`             |
| `meetingTypes` | Portal meeting type IDs to list; leave out to list every type            |
| `library`      | Document Library folders to import; leave out to skip the library        |

A source that sets only `library` reads only the library. Otherwise portal
listings carry each meeting's type as its body, so the host skips types the
source doesn't map without reading them: `meetingTypes` is only a narrower
listing. Pasting a portal URL into "Add a government" fills in `baseUrl`
(`detect`), and `listBodies` names each meeting type seen in the last two years.

Each `library` entry:

| Key           | What                                                                    |
| ------------- | ----------------------------------------------------------------------- |
| `path`        | Folder titles from the root joined with `/`, e.g. `2024/City Council`   |
| `meetingType` | The body's portal meeting type ID                                       |
| `times`       | Local start times: `default`, and optional `work`, `regular`, `special` |
| `ignore`      | File names to skip, e.g. `2025 Zoom Links.pdf`                          |

Happy Valley, both paths in one source:

```json
{
  "baseUrl": "https://happyvalleyor.community.highbond.com",
  "meetingTypes": [22, 23, 50],
  "library": [
    {
      "path": "2024/City Council",
      "meetingType": 22,
      "times": { "default": "18:00", "work": "18:00", "regular": "19:00" },
      "ignore": ["2024 Zoom Links.pdf"]
    },
    {
      "path": "2025/City Council",
      "meetingType": 22,
      "times": { "default": "18:00", "work": "18:00", "regular": "19:00" },
      "ignore": ["2025 Zoom Links.pdf"]
    },
    {
      "path": "2024/Planning Commission",
      "meetingType": 50,
      "times": { "default": "18:00" }
    },
    {
      "path": "2025/Planning Commission",
      "meetingType": 50,
      "times": { "default": "18:00" }
    },
    {
      "path": "2024/Urban Renewal Agency",
      "meetingType": 23,
      "times": { "default": "19:00" }
    },
    {
      "path": "2025/Urban Renewal Agency",
      "meetingType": 23,
      "times": { "default": "19:00" }
    }
  ]
}
```

The times come from the 2024 minutes (Council work sessions at 6 p.m., regular
sessions at 7, Planning Commission at 6, URA at 7). Special meetings vary (one
was at 2 p.m.) and fall back to `default`.

The two paths don't overlap: the library ends 2025-07-15 and portal meetings
start 2025-08-19.

## Fixtures

Saved from the live portal on 2026-12-12:

- `portal-november-2026`: two Council meetings with minutes and recordings, one
  with an executive session, and a Planning Commission meeting without minutes.
- `portal-two-statutes`: an older agenda layout, and an executive session citing
  two statutes.
- `portal-cancelled`: a cancelled meeting.
- `library-2024`: a year of Council, Planning Commission and URA files,
  including joint sessions, a special meeting and a misspelled file name.
- `library-and-portal-2025`: one source reading both paths around the July 2025
  switch to portal meetings, including the `7_15_2025` date format.

`src/library.test.ts` checks that an unreadable file name is logged as an error.

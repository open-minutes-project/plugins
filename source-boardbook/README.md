# BoardBook Premier source plugin

Reads meetings from [BoardBook Premier](https://meetings.boardbook.org) (Sparq
Data Solutions), which many school districts use for agendas and minutes. The
first source is North Clackamas School District (organization 1564); the
platform research is in the Open Minutes app's
`docs/research/initial-body-sources.md`.

BoardBook has no API or feed, so the plugin reads its server-rendered pages,
checks each with a schema, and fails loudly when the markup changes. The
[SDK README](../source-sdk/README.md) covers the interface and the conformance
kit.

## Settings

| Key            | What                                                             |
| -------------- | ---------------------------------------------------------------- |
| `organization` | BoardBook organization number, from `/Public/Organization/{org}` |
| `baseUrl`      | BoardBook's host (default `https://meetings.boardbook.org`)      |
| `timeZone`     | Zone of the organization's local times (default Pacific)         |

NCSD's source is `{ "organization": 1564 }`. Pasting an organization page's URL
into the admin's "Add a government" flow fills it in (`detect`), and
`listBodies` reads the board and committees from the same page.

Version 3 dropped `bodyRules` and `youtube`: routing meetings by title and
matching recordings on a YouTube channel are host features for every plugin (the
source's title rules and each body's recording channels).

## What it reads

For `listMeetings`, one request: the organization page, which lists every
meeting back to 2015 (about 750 KB for NCSD). For `getMeeting`, up to four:

| Page                                                 | Gives                                                                |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| `/Public/Agenda/{org}?meeting={id}`                  | Title, date and time, agenda items with descriptions and attachments |
| `/Meeting/Supplementals/{org}?meeting={id}`          | "Extras": translated agendas and handouts                            |
| `/Documents/CustomMinutesForMeeting/{org}?meeting=…` | Minutes uploaded as a file (redirects away when there are none)      |
| `/Public/Minutes/{org}?meeting={id}`                 | Minutes written in BoardBook, only asked when there's no file        |

The minutes pages are fetched with `redirect: "manual"`: a redirect means "no
minutes", so the plugin never follows it to the 750 KB listing.

## Records

- **Refs** are the meeting ID, plus what only the listing shows: the committee
  (`544133?unit=4986`), a cancellation (`…&cancelled`), draft status and a
  recording URL. The meeting's identifier (`boardbook:meeting`) is always the
  bare ID, so a ref that gains `&cancelled` still finds the same meeting.
- **Bodies** (`boardbook:body`) are the organization number for the board and
  `{org}:unit:{n}` for a committee; listings carry them too, so the host skips
  unmapped committees without reading their meetings. NCSD files budget
  committee meetings under the board; the source's title rule routes them. Joint
  sessions with other governments (e.g. "Happy Valley City Council Joint Session
  with …") are tagged with the board only; the other body isn't on BoardBook.
- **Agenda items** keep BoardBook's item ID as key and identifier. A leading
  time ("6:50") goes to `extras.time`, a leading number or letter ("3.", "B.")
  to `order`, and the parent item to `extras.parentKey`. Items with no text are
  dropped and their attachments kept on the meeting.
- **Artifacts:**
  - `agenda`: the agenda page, with its item text `inline` (the page itself
    carries a per-request token, so hashing it would always look changed).
  - `packet`: `/Public/DownloadAgenda/…`, one PDF of the agenda and attachments.
  - `minutes`: an uploaded file (`/Documents/DownloadPDF/{file}`) or the PDF
    BoardBook generates (`/Public/DownloadMinutes/…`). Minutes labeled draft,
    preliminary or unapproved in the meeting listing have `stage: "draft"`.
    Other posted minutes default to approved. Drafts on a later consent agenda
    stay attachments.
  - `attachment`: item attachments and Extras, as `/Documents/DownloadPDF/…`,
    which serves Word files converted to PDF too.
- **Status** is `cancelled` from the listing, `held` once minutes or a recording
  exist, and `scheduled` otherwise. The host's recordings step also marks a
  meeting `held` when it finds the recording.
- **Executive sessions** are their own meetings titled "… Executive Session".
  They're `closed`, with `closedAuthority` read from the agenda ("Convened under
  Oregon Laws ORS 192.660 (2)(f)"), the citing words as written.

### Recordings

The listing can link to a single recording or a shared page. Version 3.3 carries
a validated video URL in the meeting ref so imports need no extra request. The
app still matches channel uploads for meetings without a video.

- [Portland](https://meetings.boardbook.org/Public/Organization/915) uses “Video
  Recording” for both individual videos and shared pages. Normalize YouTube
  links to one watch URL per video ID, dropping tracking and start times. Skip
  channels, playlists and placeholders. A same-day broadcast can cover several
  meetings. Warn and skip links reused across dates, even outside the requested
  range.
- [Rio Vista](https://meetings.boardbook.org/Public/Organization/916) uses
  “Recorded Meeting URL” for MP4 files.
  [Goliad](https://meetings.boardbook.org/Public/Organization/2600) uses the
  same label for Drive folders. Only the files count.
- [Davis](https://meetings.boardbook.org/Public/Organization/914) publishes
  “Live-streamed via YouTube” in meeting notes. Require a minutes artifact
  (draft or approved) before linking that broadcast. A stream announcement alone
  cannot establish that the meeting happened. Explicit recordings do not require
  minutes.

Cancelled meetings and meetings that have yet to start get no video. The plugin
does not check playback or download video.

## Fixtures

`portland-2026` contains trimmed public responses for meeting 782197, with one
agenda item, the stream and recording links, and both minutes redirects.

The North Clackamas fixtures were recorded from the live site on 2026-12-12 with
[`scripts/record-fixture.ts`](scripts/record-fixture.ts), which runs the plugin
against the network and saves every response:

```sh
node source-boardbook/scripts/record-fixture.ts source-boardbook/fixtures/<case>
```

The listing in each fixture was then trimmed to the rows of the years it covers.

- `recent-2026`: six meetings with and without minutes, two executive sessions,
  and a budget committee meeting the board files under itself.
- `committee-2022`: an Ad Hoc Committee meeting cancelled in the listing, and
  board meetings with uploaded minutes.
- `early-2015`: the first meeting, with minutes generated by BoardBook.

## Known gaps

- Some districts write the time as words, e.g. "June 23, 2026 Directly After
  Executive Session - …". The plugin uses any clock time in those words, else
  midnight, and keeps the words in the meeting's `extras.timeNote`.

- The agenda page doesn't show the meeting's location, so meetings have none.
- A stored raw payload set holds only the 200 responses. Replaying it for a
  meeting whose minutes check redirected needs those redirects saved too.
- BoardBook's nightly maintenance window is midnight to 5 a.m. Central: schedule
  imports outside it.

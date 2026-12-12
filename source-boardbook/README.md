# BoardBook Premier source plugin

Reads meetings from [BoardBook Premier](https://meetings.boardbook.org) (Sparq
Data Solutions), which many school districts use for agendas and minutes. The
first source is North Clackamas School District (organization 1564); the
platform research is in
[docs/research/initial-body-sources.md](../../docs/research/initial-body-sources.md#north-clackamas-school-district-4).

BoardBook has no API or feed, so the plugin reads its server-rendered pages,
checks each with a schema, and fails loudly when the markup changes. The
[SDK README](../../packages/source-sdk/README.md) covers the interface and the
conformance kit.

## Settings

| Key            | What                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `organization` | BoardBook organization number, from `/Public/Organization/{org}`                                   |
| `baseUrl`      | BoardBook's host (default `https://meetings.boardbook.org`)                                        |
| `timeZone`     | Zone of the organization's local times (default Pacific)                                           |
| `bodyRules`    | Optional. `[{ titleIncludes, bodies }]`: routes meetings whose title contains the text, first wins |
| `youtube`      | Optional. `{ channelId, titleIncludes?, lookbackDays? }`: match recordings on a YouTube channel    |

NCSD's source:

```json
{
  "organization": 1564,
  "bodyRules": [
    { "titleIncludes": "Budget Committee", "bodies": ["budget-committee"] }
  ],
  "youtube": { "channelId": "UCzbqv6ZzSAwdI9zaydC1NuQ" }
}
```

## What it reads

For `listMeetings`, one request: the organization page, which lists every
meeting back to 2015 (about 750 KB for NCSD). For `getMeeting`, up to five:

| Page                                                 | Gives                                                                |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| `/Public/Agenda/{org}?meeting={id}`                  | Title, date and time, agenda items with descriptions and attachments |
| `/Meeting/Supplementals/{org}?meeting={id}`          | "Extras": translated agendas and handouts                            |
| `/Documents/CustomMinutesForMeeting/{org}?meeting=…` | Minutes uploaded as a file (redirects away when there are none)      |
| `/Public/Minutes/{org}?meeting={id}`                 | Minutes written in BoardBook, only asked when there's no file        |
| The YouTube channel's Atom feed                      | The recording, for recent open meetings when `youtube` is set        |

The minutes pages are fetched with `redirect: "manual"`: a redirect means "no
minutes", so the plugin never follows it to the 750 KB listing.

## Records

- **Refs** are the meeting ID, plus what only the listing shows: the committee
  (`544133?unit=4986`) and a cancellation (`…&cancelled`). The meeting's
  identifier (`boardbook:meeting`) is always the bare ID, so a ref that gains
  `&cancelled` still finds the same meeting.
- **Bodies** (`boardbook:body`) are the organization number for the board and
  `{org}:unit:{n}` for a committee, unless a `bodyRules` entry matches the
  title. NCSD files budget committee meetings under the board, hence the rule.
  Joint sessions with other governments (e.g. "Happy Valley City Council Joint
  Session with …") are tagged with the board only; the other body isn't on
  BoardBook.
- **Agenda items** keep BoardBook's item ID as key and identifier. A leading
  time ("6:50") goes to `extras.time`, a leading number or letter ("3.", "B.")
  to `order`, and the parent item to `extras.parentKey`. Items with no text are
  dropped and their attachments kept on the meeting.
- **Artifacts:**
  - `agenda`: the agenda page, with its item text `inline` (the page itself
    carries a per-request token, so hashing it would always look changed).
  - `packet`: `/Public/DownloadAgenda/…`, one PDF of the agenda and attachments.
  - `minutes`: an uploaded file (`/Documents/DownloadPDF/{file}`) or the PDF
    BoardBook generates (`/Public/DownloadMinutes/…`). Always
    `stage: "approved"`: NCSD posts minutes on the meeting only after approving
    them; drafts appear as attachments on the approving meeting's consent
    agenda.
  - `attachment`: item attachments and Extras, as `/Documents/DownloadPDF/…`,
    which serves Word files converted to PDF too.
  - `video`: the matched YouTube upload.
- **Status** is `cancelled` from the listing, `held` once minutes or a recording
  exist, and `scheduled` otherwise.
- **Executive sessions** are their own meetings titled "… Executive Session".
  They're `closed`, with `closedAuthority` read from the agenda ("Convened under
  Oregon Laws ORS 192.660 (2)(f)" → `ORS 192.660(2)(f)`), and get no video.

### Recordings

BoardBook links only to the district's channel, not to each video. The plugin
reads the channel's public feed (the 15 newest uploads) and picks the upload
whose title contains `titleIncludes` (default "Board Meeting") and names the
meeting's date ("Board Meeting November 19, 2026"). Failing that, it takes an
undated "Board Meeting" published within three days after the meeting started:
NCSD's December 10, 2026 upload is titled just "Board Meeting".

Only meetings from the last `lookbackDays` (default 60) are checked, since older
uploads have left the feed. Recordings from 2020 to mid-2026 can be backfilled
from DistrictView (CC0) or the YouTube Data API; that's not part of this plugin.

## Fixtures

Recorded from the live site on 2026-12-12 with
[`scripts/record-fixture.ts`](scripts/record-fixture.ts), which runs the plugin
against the network and saves every response:

```sh
node plugins/source-boardbook/scripts/record-fixture.ts plugins/source-boardbook/fixtures/<case>
```

The listing in each fixture was then trimmed to the rows of the years it covers.

- `recent-2026`: six meetings with and without minutes, two executive sessions,
  a budget committee meeting, and dated and undated recordings.
- `committee-2022`: an Ad Hoc Committee meeting cancelled in the listing, and
  board meetings with uploaded minutes.
- `early-2015`: the first meeting, with minutes generated by BoardBook.

## Known gaps

- The agenda page doesn't show the meeting's location, so meetings have none.
- A stored raw payload set holds only the 200 responses. Replaying it for a
  meeting whose minutes check redirected needs those redirects saved too.
- BoardBook's nightly maintenance window is midnight to 5 a.m. Central: schedule
  imports outside it.

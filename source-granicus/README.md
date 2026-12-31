# Granicus source plugin

Reads meeting archives from [Granicus](https://granicus.com) view pages at
`{government}.granicus.com/ViewPublisher.php?view_id=N`. The first source is
Multnomah County's Board Meetings archive (`multnomah.granicus.com`, view 3),
which runs from November 2010 to December 2026, when the county moved to
PrimeGov. Other Granicus products have their own plugins:
[`source-legistar`](../source-legistar) and
[`source-primegov`](../source-primegov).

The [SDK README](../source-sdk/README.md) covers the interface and the
conformance kit.

## Settings

| Key        | What                                                                 |
| ---------- | -------------------------------------------------------------------- |
| `baseUrl`  | The site's origin, e.g. `https://multnomah.granicus.com`             |
| `viewId`   | The view to read: `N` in `ViewPublisher.php?view_id=N`               |
| `timeZone` | Zone of the site's local dates and times, e.g. `America/Los_Angeles` |

Pasting a view page's URL into the admin's "Add a government" flow fills in
`baseUrl` and `viewId` (`detect`).

## What it reads

| Request                                              | Gives                                          |
| ---------------------------------------------------- | ---------------------------------------------- |
| `/ViewPublisher.php?view_id={v}`                     | Every past meeting in the view, one row each   |
| `/GeneratedAgendaViewer.php?view_id={v}&clip_id={c}` | One meeting's agenda: time, items, attachments |

The view page has no paging: Multnomah County's holds 1,565 meetings in 10 MB,
mostly whitespace. Granicus has no page for one meeting's row, so `getMeeting`
reads the view page again. Rows are cut out of the text and only the ones needed
are parsed.

A row's agenda link (`AgendaViewer.php`) redirects to the generated agenda,
which the plugin requests directly. A row without an agenda link has no items.

The RSS feeds aren't used: they stop at 100 meetings, and the dates in the
agenda feed often differ from the meeting's.

## Records

- **Refs** are Granicus clip IDs, e.g. `3596`. A clip has the same ID in every
  view of a site, so the meeting's identifier (`granicus:{host}:meeting`) leaves
  the view out.
- **Bodies**: rows name no body, so the view stands for one: `granicus:body` →
  `{host}:view:{id}`. `listBodies` returns it, named with the page's title. The
  app's title rules can route meetings of other bodies filed in the same view.
- **Times**: rows give only a date. `getMeeting` takes the time from the agenda,
  and says where it came from in `extras.startTime`:
  - `scheduled`: an item gives the meeting's date and time, such as "REGULAR
    MEETING - Thursday, July 18, 2019 @ 9:30 a.m.". In a section's heading,
    words may come between them ("May 29, 2018 - Budget Work Session #15 @ 10:00
    a.m."). A section's heading with a time but no date ("Time: 3:30 - 5:00
    p.m.") counts when it's in the hour up to the agenda heading's time. Times
    of single items, sign-up deadlines and times beside another date don't
    count.
  - `agenda-heading`: the time at the top of the agenda. It can be when the
    recording started, a few minutes after the scheduled time.
  - `unknown`: no agenda, no time on it, or only a heading time before 6 a.m.,
    which can be wrong by 12 hours. The meeting gets `startTimeUnknown`.

  The view page has no times, so `listMeetings` marks every one unknown.

- **Agenda items** are the agenda's numbered rows, and its bold, underlined
  lines, which have no number of their own (`order`). Attachments belong to the
  item before them. Text that is neither is logged as a warning with the clip
  ID, and the rest of the meeting is still imported.
- **Artifacts**: the agenda, minutes, recording (the player page, with the MP4's
  address in `extras.mp4Url`), its MP3, and files attached to agenda items. The
  minutes link is Granicus's `MinutesViewer.php`, which redirects to a Google
  Docs viewer showing the PDF. The PDF's own address is only in that redirect. A
  row with several minutes lists them in a drop-down menu; each is an artifact
  titled with its label.
- **Status** is `cancelled` or `rescheduled` when the title says so, `held` when
  there are minutes or a recording of a minute or more, else `scheduled`. Every
  row links a player, even when there's nothing to play: a row with no MP4 and a
  duration of `00h 00m` gets no recording.
- **Upcoming meetings** have no ID on the page, so they're skipped and counted
  in the log.

## Fixtures

All three were saved from Multnomah County's site in December 2026: a recent
meeting, one from 2019, and the oldest. The view page is cut to its title,
heading and the rows around the meeting. The agendas are whole except for the
analytics script. Phone numbers, access codes and passwords for joining meetings
are replaced with `REDACTED`.

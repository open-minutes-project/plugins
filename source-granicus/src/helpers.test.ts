import { describe, expect, test } from "vitest";

import { orderOf, parseAgenda } from "./agenda.ts";
import { configSchema } from "./config.ts";
import plugin from "./index.ts";
import { clipArtifacts, startOf, statusOf, titleStatus } from "./meeting.ts";
import { readClip, readView, viewTitle, type Clip } from "./view.ts";

const SITE = "https://multnomah.granicus.com";
const config = configSchema.parse({
  baseUrl: SITE,
  viewId: 3,
  timeZone: "America/Los_Angeles",
});

const clip: Clip = {
  clipId: "2910",
  date: "2024-05-02",
  title: "Budget Worksession #3",
  durationMinutes: 0,
  minutes: [],
};

/**
 * A past meeting's row, as the view page lays it out.
 *
 * @param clipId The clip.
 * @param date The date as printed.
 * @returns The row.
 */
function rowHtml(clipId: string, date: string): string {
  return `<tr>
    <td class="listItem" headers="Name" id="A" scope="row"> Briefing &amp;
      Work Session </td>
    <td class="listItem" headers="Date A"><span style="display:none;">1714633200</span>${date}</td>
    <td class="listItem" headers="Duration A">01h&nbsp;05m</td>
    <td class="listItem"><a href="//multnomah.granicus.com/AgendaViewer.php?view_id=3&clip_id=${clipId}">Agenda</a></td>
    <td class="listItem">&nbsp;</td>
  </tr>`;
}

/**
 * Parses a row whose minutes cell is a drop-down menu.
 *
 * @param options The menu's options after its prompt.
 * @returns What the row says.
 */
function readMenuRow(options: string): Clip {
  const html = rowHtml("12", "May 2, 2024").replace(
    "&nbsp;</td>",
    `<select name="multiDocSelect"><option value="">Minutes</option>${options}</select></td>`,
  );
  return readClip(readView(html).rows[0]!, SITE);
}

describe("readView", () => {
  test("cuts out past rows and counts upcoming ones", () => {
    const page = `<table><tr><th>Name</th></tr>
      <tr><td headers="EventName">Next</td></tr>
      ${rowHtml("12", "May  2, 2024")}${rowHtml("12", "May  2, 2024")}
      ${rowHtml("9", "Apr 30, 2024")}</table>`;
    const { rows, upcoming } = readView(page);
    expect(upcoming).toBe(1);
    expect(rows.map((r) => [r.clipId, r.date])).toEqual([
      ["12", "2024-05-02"],
      ["9", "2024-04-30"],
    ]);
    expect(readClip(rows[0]!, SITE)).toEqual({
      clipId: "12",
      date: "2024-05-02",
      title: "Briefing & Work Session",
      durationMinutes: 65,
      minutes: [],
      agendaUrl: `${SITE}/AgendaViewer.php?view_id=3&clip_id=12`,
    });
  });

  test.each([
    ["no rows", "<table></table>", "no past meetings"],
    ["no date", rowHtml("12", "soon"), "no date for clip 12"],
    ["no ID", rowHtml("", "May 2, 2024"), "0 clip IDs"],
    ["no name", "<tr><td>?clip_id=1</td></tr>", "no name cell"],
  ])("fails on a changed layout: %s", (_, page, message) => {
    expect(() => readView(page)).toThrow(message);
  });

  test("fails on a row without a duration", () => {
    const html = rowHtml("12", "May 2, 2024").replace("01h&nbsp;05m", "");
    expect(() => readClip(readView(html).rows[0]!, SITE)).toThrow(
      "durationMinutes",
    );
  });

  test("viewTitle", () => {
    expect(viewTitle("<title>Boards &amp; Council</title>")).toBe(
      "Boards & Council",
    );
    expect(() => viewTitle("<p></p>")).toThrow("no title");
  });
});

describe("several minutes in a menu", () => {
  const address = "//multnomah.granicus.com/MinutesViewer.php?clip_id=12";

  test("each is an artifact", () => {
    const row = readMenuRow(
      `<option value="${address}&amp;doc_id=a">TSCC Minutes</option><option value="${address}&amp;doc_id=b">Library Minutes</option>`,
    );
    expect(row.minutes).toEqual([
      { title: "TSCC Minutes", url: `https:${address}&doc_id=a` },
      { title: "Library Minutes", url: `https:${address}&doc_id=b` },
    ]);
    expect(clipArtifacts(config, row).map((a) => [a.type, a.title])).toEqual([
      ["agenda", "Agenda"],
      ["minutes", "TSCC Minutes"],
      ["minutes", "Library Minutes"],
      ["video", "Video"],
    ]);
  });

  test("another menu fails", () => {
    expect(() =>
      readMenuRow(`<option value="/Other.php?id=1">Other</option>`),
    ).toThrow("a menu isn't of minutes");
  });
});

describe("status and artifacts", () => {
  test.each([
    ["Budget Worksession #3 - RESCHEDULED", "rescheduled"],
    ["Cancelled: Board Briefing", "cancelled"],
    ["Board Briefing - CANCELED", "cancelled"],
    ["Regular Board Meeting", undefined],
  ])("titleStatus %s → %s", (title, status) => {
    expect(titleStatus(title)).toBe(status);
  });

  test("an empty player proves nothing and isn't a recording", () => {
    expect(statusOf(clip)).toBe("scheduled");
    expect(clipArtifacts(config, clip)).toEqual([]);
  });

  test("a recording under a minute is linked, but proves nothing", () => {
    const mp4Url = "https://archive-video.granicus.com/multnomah/a.mp4";
    const short = { ...clip, mp4Url };
    expect(statusOf(short)).toBe("scheduled");
    expect(clipArtifacts(config, short)).toEqual([
      {
        type: "video",
        title: "Video",
        url: `${SITE}/MediaPlayer.php?view_id=3&clip_id=2910`,
        extras: { mp4Url },
      },
    ]);
  });

  test("minutes or a recording prove a meeting was held", () => {
    expect(statusOf({ ...clip, durationMinutes: 3 })).toBe("held");
    expect(
      statusOf({ ...clip, minutes: [{ title: "Minutes", url: `${SITE}/m` }] }),
    ).toBe("held");
  });
});

describe("startOf", () => {
  const zone = "America/Los_Angeles";
  const agenda = {
    date: clip.date,
    time: "10:06",
    items: [],
    files: [],
    unread: [],
  };

  test("uses the heading's time when no item schedules one", () => {
    expect(startOf(clip, agenda, zone)).toEqual({
      start: "2024-05-02T17:06:00.000Z",
      source: "agenda-heading",
    });
  });

  test("prefers a scheduled time", () => {
    const items = [{ key: "1", title: "WORK SESSION - May 2, 2024 @ 10 a.m." }];
    expect(startOf(clip, { ...agenda, items }, zone)).toEqual({
      start: "2024-05-02T17:00:00.000Z",
      source: "scheduled",
    });
  });

  test("is local midnight, marked unknown, without a usable time", () => {
    const unknown = {
      start: "2024-05-02T07:00:00.000Z",
      startTimeUnknown: true,
      source: "unknown",
    };
    expect(startOf(clip, undefined, zone)).toEqual(unknown);
    expect(startOf(clip, { ...agenda, date: "2024-05-01" }, zone)).toEqual(
      unknown,
    );
  });
});

/**
 * An agenda item's table.
 *
 * @param n Its number, as printed.
 * @param title Its title cell.
 * @returns The table.
 */
function item(n: string, title: string): string {
  return `<table><tr><td class="numberspace">${n}</td><td>${title}</td></tr></table>`;
}

/**
 * A file attached to an agenda.
 *
 * @param n Its ID.
 * @returns The link.
 */
function file(n: number): string {
  return `<div><a href="${SITE}/MetaViewer.php?meta_id=${n}" name="document${n}">F${n}</a></div>`;
}

/**
 * Bold, underlined text without a number.
 *
 * @param text The text.
 * @returns The block.
 */
function bold(text: string): string {
  return `<div><strong><u>${text}</u></strong></div><br/>`;
}

const heading = "<center><div>Agenda<br/>May 2, 2024</div>10:06 a.m.</center>";

describe("parseAgenda: items without a number", () => {
  test("reads bold, unnumbered blocks as items, and notes other text", () => {
    const html = `${heading}${bold("BRIEFINGS @ 10 am")}
      ${item("IV.", "Agenda")}<blockquote>${item("R.5", "Budget")}
      <blockquote>${file(1)}</blockquote>
      ${bold('<a name="agenda8"><em>POSTPONED</em> - R.6 Fund</a>')}
      <blockquote>${file(2)}</blockquote></blockquote>
      <p>See <b>note</b></p>`;
    const { items, files, unread } = parseAgenda(html, SITE);
    expect(items.map((i) => [i.key, i.order, i.section, i.title])).toEqual([
      ["item-1", undefined, true, "BRIEFINGS @ 10 am"],
      ["item-2", "IV", true, "Agenda"],
      ["item-3", "R.5", undefined, "Budget"],
      ["8", undefined, undefined, "POSTPONED - R.6 Fund"],
    ]);
    expect(files.map((f) => f.itemKey)).toEqual(["item-3", "8"]);
    expect(unread).toEqual(["See note"]);
  });
});

describe("parseAgenda", () => {
  test("ties sub-items and files to the item before their blockquote", () => {
    const html = `${heading}${file(1)}${item("I.", '<a name="agenda7">Call</a>')}
      <blockquote>${item("a.", "Notes")}<blockquote>${file(2)}</blockquote>
      ${file(3)}<blockquote></blockquote></blockquote>`;
    const { date, time, items, files } = parseAgenda(html, SITE);
    expect([date, time]).toEqual(["2024-05-02", "10:06"]);
    expect(items).toEqual([
      { key: "7", metaId: "7", order: "I", title: "Call", section: true },
      { key: "item-2", order: "I.a", title: "Notes" },
    ]);
    expect(files.map((f) => [f.title, f.itemKey])).toEqual([
      ["F1", undefined],
      ["F2", "item-2"],
      ["F3", "7"],
    ]);
  });

  test("fails without a dated heading", () => {
    expect(() => parseAgenda("<p>Not found</p>", SITE)).toThrow("date");
  });

  test("orderOf", () => {
    expect(orderOf("R.1", { key: "1", order: "IV", title: "x" })).toBe("R.1");
    const unnumbered = { key: "1", title: "x" };
    expect(orderOf("a.", unnumbered)).toBe("a");
    expect(orderOf(" ", unnumbered)).toBeUndefined();
  });
});

describe("detect", () => {
  test.each([
    [`${SITE}/ViewPublisher.php?view_id=3`, { baseUrl: SITE, viewId: 3 }],
    [
      "http://Multnomah.granicus.com/ViewPublisher.php?view_id=3&x=1",
      { baseUrl: SITE, viewId: 3 },
    ],
    [`${SITE}/ViewPublisher.php`, undefined],
    [`${SITE}/MediaPlayer.php?view_id=3&clip_id=16`, undefined],
    ["https://example.gov/ViewPublisher.php?view_id=3", undefined],
  ])("%s", (url, settings) => {
    expect(plugin.detect?.(url)).toEqual(settings);
  });
});

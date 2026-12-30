import { describe, expect, test } from "vitest";

import { parseItems } from "./agenda.ts";
import { configSchema } from "./config.ts";
import { documentUrl, typeOf, videoArtifact } from "./documents.ts";
import plugin from "./index.ts";
import { isCancelled } from "./meeting.ts";
import { formatRef, parseRef } from "./ref.ts";

const config = configSchema.parse({
  baseUrl: "https://gresham.primegov.com",
  timeZone: "America/Los_Angeles",
});

describe("typeOf", () => {
  test.each([
    ["Agenda", "agenda"],
    ["HTML Agenda", "agenda"],
    ["Packet", "packet"],
    ["HTML Packet", "packet"],
    ["Minutes", "minutes"],
    ["Action Summary", "attachment"],
    ["Notice of Cancellation", "attachment"],
  ])("%s → %s", (name, type) => {
    expect(typeOf(name)).toBe(type);
  });
});

describe("documentUrl", () => {
  const doc = {
    id: 6833,
    templateId: 5638,
    templateName: "Agenda",
    compileOutputType: 1,
    link: null,
  };

  test("files are compiled documents", () => {
    expect(documentUrl(config, doc)).toBe(
      "https://gresham.primegov.com/Public/CompiledDocument?meetingTemplateId=5638&compileOutputType=1",
    );
  });

  test("HTML documents are portal pages", () => {
    expect(documentUrl(config, { ...doc, compileOutputType: 3 })).toBe(
      "https://gresham.primegov.com/Portal/Meeting?meetingTemplateId=5638",
    );
  });

  test("vote summaries have no template", () => {
    expect(documentUrl(config, { ...doc, templateId: 0 })).toBe(
      "https://gresham.primegov.com/Public/CompiledDocument?compiledMeetingDocumentFileId=6833&compileOutputType=1",
    );
  });

  test("links are kept", () => {
    expect(
      documentUrl(config, { ...doc, link: "https://example.gov/a.pdf" }),
    ).toBe("https://example.gov/a.pdf");
  });
});

describe("videoArtifact", () => {
  const base = {
    id: 1,
    committeeId: 1,
    meetingTypeId: 1,
    title: "Council",
    dateTime: "2026-11-17T18:00:00",
    location: null,
    streamCompleted: true,
    documentList: [],
  };

  test("Swagit videos are recordings", () => {
    expect(
      videoArtifact({
        ...base,
        videoUrl: "https://greshamor.new.swagit.com/videos/409034",
        swagitId: "videos/409034",
      }),
    ).toEqual({
      type: "video",
      title: "Video",
      url: "https://greshamor.new.swagit.com/videos/409034",
    });
  });

  test("Swagit events are not", () => {
    expect(
      videoArtifact({
        ...base,
        videoUrl: "https://greshamor.new.swagit.com/events/50416",
        swagitId: "events/50416",
      }),
    ).toBeUndefined();
  });
});

describe("parseItems", () => {
  test("reads titles, descriptions and files", () => {
    const html = `<table><tr><td class="agenda-item" data-itemid="7"><p><span>Council Rules</span></p><p><span>60</span><span> minutes</span></p><div class="item_contents"><div class="attachment-holder"><a href="/viewer/preview?id=0">view</a><a href="/api/compilemeetingattachmenthistory/historyattachment/?historyId=abc" title="Download Guide"> &nbsp;&nbsp;Guide </a></div></div></td></tr><tr><td class="agenda-item" data-itemid="8"><p> </p></td></tr></table>`;
    expect(parseItems(html)).toEqual([
      {
        id: "7",
        title: "Council Rules",
        description: "60 minutes",
        files: [
          {
            title: "Guide",
            path: "/api/compilemeetingattachmenthistory/historyattachment/?historyId=abc",
          },
        ],
      },
    ]);
  });
});

describe("refs", () => {
  test("round-trip", () => {
    expect(parseRef(formatRef({ year: 2026, id: 918 }))).toEqual({
      year: 2026,
      id: 918,
    });
  });

  test("reject other shapes", () => {
    expect(() => parseRef("918")).toThrow("invalid ref");
  });
});

describe("detect", () => {
  test("recognizes a portal", () => {
    expect(
      plugin.detect?.("https://multco.primegov.com/public/portal?x=1"),
    ).toEqual({ baseUrl: "https://multco.primegov.com" });
  });

  test("ignores other sites", () => {
    expect(plugin.detect?.("https://www.greshamoregon.gov/")).toBeUndefined();
  });
});

describe("isCancelled", () => {
  const meeting = {
    id: 1,
    committeeId: 1,
    meetingTypeId: 1,
    dateTime: "2026-12-22T10:00:00",
    location: null,
    videoUrl: null,
    swagitId: null,
    streamCompleted: false,
    documentList: [],
  };

  test.each([
    ["Cancelled City Council Business Meeting", true],
    ["NO MEETING", true],
    ["No Meeting - Holiday", true],
    ["Regular Meeting - 12/17/26", false],
    ["Board Briefing: no meeting room change", false],
  ])("%s → %s", (title, cancelled) => {
    expect(isCancelled({ ...meeting, title })).toBe(cancelled);
  });
});

describe("parseItems: pages without items", () => {
  test("a notice has none", () => {
    const html = `<div id="MeetingContents"><p>NO MEETING</p></div>`;
    expect(parseItems(html)).toEqual([]);
  });

  test("an error page is refused", () => {
    expect(() => parseItems("<h1>Not found</h1>")).toThrow("MeetingContents");
  });
});

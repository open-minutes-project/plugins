import { describe, expect, test } from "vitest";

import { findRecordingLinks } from "./recordings.ts";

describe("findRecordingLinks", () => {
  test("keeps Zoom cloud recordings with their passcode", () => {
    const html = `<body>
      <p><a href="https://city.zoom.us/j/123">Virtual Link</a></p>
      <p><a href="https://city.zoom.us/rec/share/abc">Meeting Recording</a></p>
      <p>Passcode: x1!y2</p>
      <p><a href="https://city.zoom.us/rec/share/def">https://city.zoom.us/rec/share/def</a></p>
      <p><a href="https://city.zoom.us/rec/share/abc">again</a></p>
    </body>`;
    expect(findRecordingLinks(html)).toEqual([
      {
        url: "https://city.zoom.us/rec/share/abc",
        title: "Meeting Recording",
        passcode: "x1!y2",
      },
      { url: "https://city.zoom.us/rec/share/def", title: "Meeting Recording" },
    ]);
  });
});

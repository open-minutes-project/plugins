import { describe, expect, it } from "vitest";

import { findCitationText } from "./citations.ts";

describe("findCitationText", () => {
  it("keeps only the sentences that cite a statute", () => {
    expect(
      findCitationText(
        "EXECUTIVE SESSION Convened under Oregon Laws ORS 192.660 (2)(f). NOTICE TO MEDIA: (4) Representatives may attend.",
      ),
    ).toBe("EXECUTIVE SESSION Convened under Oregon Laws ORS 192.660 (2)(f).");
    expect(
      findCitationText("Closed session\nPursuant to Gov. Code § 54957.6"),
    ).toBe("Pursuant to Gov. Code § 54957.6");
  });

  it("finds nothing without a citation", () => {
    expect(findCitationText("Call to Order")).toBeUndefined();
  });
});

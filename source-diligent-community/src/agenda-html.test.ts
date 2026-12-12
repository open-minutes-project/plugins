import { describe, expect, test } from "vitest";

import { parseAgendaHtml } from "./agenda-html.ts";

const base = "https://portal.example.gov";

describe("parseAgendaHtml", () => {
  test("reads headings, items, numbers and document links", () => {
    const html = `<ol><li>
      <p aria-hidden="true"><a name="AgendaHeading1"></a>&nbsp;</p>
      <table><tr><td><p>1.</p></td><td><h2>Regular Session</h2></td></tr></table>
      <ol><li>
        <p aria-hidden="true"><a name="AgendaItem2"></a>&nbsp;</p>
        <table><tr>
          <td aria-hidden="true"><p>&nbsp;</p></td>
          <td><p>1.1</p></td>
          <td>
            <h3><a href="/document/aaa" title="Statement.docx">Ordinance 1</a></h3>
            <p>Presenter: A. Person</p>
            <p><a href="/document/bbb">Exhibit A.pdf</a></p>
            <p><a href="https://elsewhere.example/x">Elsewhere</a></p>
          </td>
        </tr></table>
      </li></ol>
    </li></ol>`;
    expect(parseAgendaHtml(html, base)).toEqual([
      {
        kind: "heading",
        id: "1",
        order: "1",
        title: "Regular Session",
        links: [],
      },
      {
        kind: "item",
        id: "2",
        order: "1.1",
        title: "Ordinance 1",
        // Only document links are dropped from the description.
        description: "Presenter: A. Person\nElsewhere",
        parentId: "1",
        links: [
          { url: `${base}/document/aaa`, title: "Ordinance 1" },
          { url: `${base}/document/bbb`, title: "Exhibit A.pdf" },
        ],
      },
    ]);
  });
});

import { describe, expect, test } from "vitest";

import { parseAgendaHtml, requirePortalDocument } from "./agenda-html.ts";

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

describe("public speakers", () => {
  test("leaves out the names in a testimony list", () => {
    const html = `<ol><li>
      <p aria-hidden="true"><a name="AgendaItem3"></a>&nbsp;</p>
      <table><tr><td><p>1</p></td><td>
        <h3>Testimony List</h3>
        <p>Speakers have two minutes.</p>
        <div><table>
          <tr><td><p>Order</p></td><td><p>Name</p></td><td><p>Topic</p></td></tr>
          <tr><td><p>1</p></td><td><p>Private Person</p></td><td><p>Mergers</p></td></tr>
        </table></div>
      </td></tr></table>
    </li></ol>`;
    expect(parseAgendaHtml(html, base)).toEqual([
      {
        kind: "item",
        id: "3",
        order: "1",
        title: "Testimony List",
        description: "Speakers have two minutes.",
        links: [],
      },
    ]);
  });
});

describe("requirePortalDocument", () => {
  test("accepts what the portal makes and refuses an error page", () => {
    expect(() => {
      requirePortalDocument('<a name="AgendaItem2"></a>', "agenda");
    }).not.toThrow();
    expect(() => {
      requirePortalDocument("<h1>Not found</h1>", "agenda 1");
    }).toThrow("agenda 1 isn't a portal document");
  });
});

import { describe, expect, it } from "vitest";

import { parseInline, parseMarkdown, plainText, taskItems, type Block } from "./markdown";

function only(source: string): Block {
  const blocks = parseMarkdown(source);
  expect(blocks).toHaveLength(1);
  return blocks[0];
}

describe("blocks", () => {
  it("reads headings and paragraphs, joining soft line breaks", () => {
    const blocks = parseMarkdown("## What I found\n\nThe title is\nmissing.");
    expect(blocks[0]).toMatchObject({ type: "heading", level: 2 });
    expect(blocks[1]).toEqual({ type: "paragraph", children: [{ type: "text", text: "The title is missing." }] });
  });

  it("reads bullet and numbered lists, keeping the start number", () => {
    const bullets = only("- one\n- two\n- three");
    expect(bullets).toMatchObject({ type: "list", ordered: false });
    expect(bullets.type === "list" ? bullets.items.length : 0).toBe(3);
    const numbered = only("3. third\n4. fourth");
    expect(numbered).toMatchObject({ type: "list", ordered: true, start: 3 });
  });

  it("nests an indented list inside its item", () => {
    const list = only("- parent\n  - child\n  - child two\n- sibling");
    if (list.type !== "list") throw new Error("expected a list");
    expect(list.items).toHaveLength(2);
    expect(list.items[0].blocks[1]).toMatchObject({ type: "list", ordered: false });
  });

  it("keeps a loose list together across blank lines", () => {
    const list = only("1. first\n\n2. second\n\n3. third");
    expect(list.type === "list" ? list.items.length : 0).toBe(3);
  });

  it("turns task items into a checklist with stable keys", () => {
    const list = only("- [ ] Fix the canonical\n- [x] Add a **title**\n- plain note");
    if (list.type !== "list") throw new Error("expected a list");
    expect(list.items.map((i) => i.task)).toEqual([false, true, null]);
    expect(list.items[0].key).toBe("fix the canonical");
    expect(list.items[1].key).toBe("add a title");
    expect(taskItems(list)).toEqual([
      { key: "fix the canonical", fromAnswer: false },
      { key: "add a title", fromAnswer: true },
    ]);
  });

  it("reads fenced code with its language, untouched", () => {
    const code = only("```html\n<link rel=\"canonical\" href=\"/\">\n  **not bold**\n```");
    expect(code).toEqual({ type: "code", lang: "html", text: '<link rel="canonical" href="/">\n  **not bold**' });
  });

  it("treats an unclosed fence mid-stream as code to the end", () => {
    const code = only("```js\nconst a = 1;");
    expect(code).toEqual({ type: "code", lang: "js", text: "const a = 1;" });
  });

  it("reads a table, header and rows", () => {
    const table = only("| Page | Status |\n| --- | :---: |\n| / | 200 |\n| /old | 404 |");
    if (table.type !== "table") throw new Error("expected a table");
    expect(table.header.map((cell) => plainText([{ type: "paragraph", children: cell }]))).toEqual(["Page", "Status"]);
    expect(table.rows).toHaveLength(2);
  });

  it("reads the four callouts and leaves other quotes alone", () => {
    expect(only("> [!CRITICAL]\n> The canonical points to staging.")).toMatchObject({ type: "callout", kind: "critical" });
    expect(only("> [!warning] Slow page")).toMatchObject({ type: "callout", kind: "warning" });
    expect(only("> [!Tip]\n> Use a sitemap.")).toMatchObject({ type: "callout", kind: "tip" });
    expect(only("> [!OK]\n> Robots is fine.")).toMatchObject({ type: "callout", kind: "ok" });
    expect(only("> [!NOTE]\n> Not one of ours.")).toMatchObject({ type: "quote" });
    const callout = only("> [!TIP]\n> Use a sitemap.");
    expect(callout.type === "callout" ? plainText(callout.blocks) : "").toBe("Use a sitemap.");
  });

  it("reads a horizontal rule", () => {
    expect(only("---")).toEqual({ type: "hr" });
  });

  it("never throws on odd input", () => {
    for (const source of ["", "\n\n", "|", "- ", "```", "> ", "#", "[x](", "**", "1.", "- [ ]"]) {
      expect(() => parseMarkdown(source)).not.toThrow();
    }
  });
});

describe("inline", () => {
  it("reads bold, italic, code and strikethrough", () => {
    expect(parseInline("**bold** and *it* and `code` and ~~gone~~")).toEqual([
      { type: "strong", children: [{ type: "text", text: "bold" }] },
      { type: "text", text: " and " },
      { type: "em", children: [{ type: "text", text: "it" }] },
      { type: "text", text: " and " },
      { type: "code", text: "code" },
      { type: "text", text: " and " },
      { type: "del", children: [{ type: "text", text: "gone" }] },
    ]);
  });

  it("does not read snake_case as emphasis", () => {
    expect(parseInline("og_image_url is set")).toEqual([{ type: "text", text: "og_image_url is set" }]);
  });

  it("keeps http(s) and mailto links, and drops any other scheme to plain text", () => {
    expect(parseInline("[docs](https://mykavo.app/docs)")).toEqual([
      { type: "link", href: "https://mykavo.app/docs", children: [{ type: "text", text: "docs" }] },
    ]);
    const unsafe = parseInline("[click](javascript:alert(1))");
    expect(unsafe.some((n) => n.type === "link")).toBe(false);
    expect(plainText([{ type: "paragraph", children: unsafe }])).toContain("click");
  });

  it("links a bare web address, without its trailing punctuation", () => {
    const nodes = parseInline("See https://example.com/page.");
    expect(nodes[1]).toEqual({ type: "link", href: "https://example.com/page", children: [{ type: "text", text: "https://example.com/page" }] });
    expect(nodes[2]).toEqual({ type: "text", text: "." });
  });

  it("leaves unmatched markers as text", () => {
    expect(plainText([{ type: "paragraph", children: parseInline("2 * 3 and **open") }])).toBe("2 * 3 and **open");
  });

  it("honours escapes", () => {
    expect(parseInline("\\*not em\\*")).toEqual([{ type: "text", text: "*not em*" }]);
  });
});

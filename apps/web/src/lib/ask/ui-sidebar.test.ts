import { describe, expect, it } from "vitest";
import { groupConversations, plainText, searchConversations, snippetAround } from "./ui-sidebar";
import type { LocalConversation } from "./local-store";

const now = new Date(2026, 11, 16, 15, 0, 0).getTime();
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();

describe("groupConversations", () => {
  it("groups by local day, pinned first, newest first, skipping empty groups", () => {
    const items = [
      { id: "today-early", updatedAt: at(2026, 11, 16, 0) },
      { id: "today", updatedAt: at(2026, 11, 16, 14) },
      { id: "yesterday", updatedAt: at(2026, 11, 15, 23) },
      { id: "week", updatedAt: at(2026, 11, 10, 9) },
      { id: "old", updatedAt: at(2026, 11, 9, 23) },
      { id: "pinned-old", updatedAt: at(2025, 0, 1), pinned: true },
    ];
    const groups = groupConversations(items, now);
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Pinned", ["pinned-old"]],
      ["Today", ["today", "today-early"]],
      ["Yesterday", ["yesterday"]],
      ["Previous 7 days", ["week"]],
      ["Older", ["old"]],
    ]);
  });

  it("returns nothing for no conversations", () => {
    expect(groupConversations([], now)).toEqual([]);
  });
});

const conv = (id: string, title: string, texts: string[]): LocalConversation => ({
  id,
  title,
  model: null,
  updatedAt: 1,
  messages: texts.map((text, i) => (i % 2 === 0 ? { role: "user", text } : { role: "assistant", text, checks: [] })),
});

describe("searchConversations", () => {
  const list = [
    conv("a", "Audit acme.com", ["Audit acme.com", "Your canonical tag is missing."]),
    conv("b", "Traffic drop", ["Why did traffic drop?", "Robots.txt blocks Googlebot on /blog."]),
  ];

  it("returns everything for an empty query", () => {
    expect(searchConversations(list, "  ").map((h) => h.conversation.id)).toEqual(["a", "b"]);
  });

  it("matches titles without a snippet and content with one", () => {
    expect(searchConversations(list, "ACME")).toEqual([{ conversation: list[0], snippet: null }]);
    const [hit] = searchConversations(list, "googlebot");
    expect(hit.conversation.id).toBe("b");
    expect(hit.snippet).toContain("Googlebot");
  });

  it("finds nothing when nothing matches", () => {
    expect(searchConversations(list, "shopify")).toEqual([]);
  });
});

describe("snippetAround", () => {
  it("cuts long text around the match with ellipses", () => {
    const text = `${"a ".repeat(60)}needle${" b".repeat(60)}`;
    const s = snippetAround(text, "needle", 10)!;
    expect(s.startsWith("...")).toBe(true);
    expect(s.endsWith("...")).toBe(true);
    expect(s).toContain("needle");
    expect(snippetAround("short needle", "needle")).toBe("short needle");
    expect(snippetAround("nothing", "needle")).toBeNull();
  });
});

describe("plainText", () => {
  it("drops markdown syntax so snippets read as words", () => {
    const md = "## Findings\n\n| Check | Result |\n| --- | --- |\n| robots.txt | **Blocks** `Googlebot` |\n\n- See [the docs](https://x.y)\n```html\n<a>\n```";
    expect(plainText(md)).toBe("Findings Check Result robots.txt Blocks Googlebot See the docs <a>");
  });
});

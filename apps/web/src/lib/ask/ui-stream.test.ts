import { describe, expect, it } from "vitest";
import { movePen, settleMarkdown, splitSections, visibleLength } from "./ui-stream";

describe("the flow of words", () => {
  const text = "Your pricing page is hidden from Google right now.";
  it("only ever shows whole words, never goes back, and reaches the end", () => {
    let pen = 0;
    let before = 0;
    for (let i = 0; i < 60; i++) {
      pen = movePen(text, pen, 33, true);
      const shown = visibleLength(text, pen, true);
      expect(shown).toBeGreaterThanOrEqual(before);
      expect(shown === 0 || shown === text.length || /\s/.test(text[shown - 1])).toBe(true);
      before = shown;
    }
    expect(before).toBe(text.length);
  });
  it("waits for the rest of the last word while more is coming", () => {
    expect(visibleLength("Hello wor", movePen("Hello wor", 0, 5_000, false), false)).toBe(6);
    expect(visibleLength("Hello wor", 9, true)).toBe(9);
  });
  it("catches up when a lot arrives at once, and lets a very long word through", () => {
    expect(movePen("word ".repeat(2_000), 0, 33, false)).toBeGreaterThan(300);
    expect(visibleLength("x".repeat(500), 100, false)).toBe(100);
  });
  it("follows the text back when a step is written again", () => {
    expect(movePen("short", 40, 33, false)).toBe(5);
  });
});

describe("sections", () => {
  it("cuts at headings and loses nothing", () => {
    const text = "Intro\n\n## One\n\n- a\n\n- b\n\n## Two\nx";
    expect(splitSections(text)).toEqual(["Intro\n", "## One\n\n- a\n\n- b\n", "## Two\nx"]);
    expect(splitSections(text).join("\n")).toBe(text);
  });
  it("ignores comments that look like headings inside code", () => {
    const text = "```sh\n\n# not a heading\n```\n\n# Real";
    expect(splitSections(text)).toEqual(["```sh\n\n# not a heading\n```\n", "# Real"]);
  });
});

describe("half-written markdown", () => {
  it.each([
    ["It is **very", "It is **very**"],
    ["It is **", "It is "],
    ["It is **very*", "It is **very**"],
    ["Set `noindex", "Set `noindex`"],
    ["Set `", "Set "],
    ["See [the docs](https://exa", "See the docs"],
    ["See [the do", "See the do"],
    ["Done.\n-", "Done.\n"],
    ["Done.\n\n##", "Done.\n\n"],
    ["Done.\n\n> [!WARN", "Done.\n\n"],
    ["- [x] one\n- [ ]", "- [x] one\n"],
    ["1. one\n2.", "1. one\n"],
  ])("%j becomes %j", (from, to) => expect(settleMarkdown(from)).toBe(to));

  it("shows a table once its header is there, then row by row", () => {
    expect(settleMarkdown("Look:\n\n| a | b |")).toBe("Look:\n\n");
    expect(settleMarkdown("Look:\n\n| a | b |\n|---|--")).toBe("Look:\n\n");
    expect(settleMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | wo")).toBe("| a | b |\n|---|---|\n| 1 | 2 |");
  });
  it("leaves finished text and open code blocks alone", () => {
    for (const t of ["A **b** and `c` and [d](https://e.f).", "- [ ] fix it", "```html\n<meta **", "> [!TIP]\n> Try this", "Up 20 percent in 2026 to 14"]) {
      expect(settleMarkdown(t)).toBe(t);
    }
  });
});

import { describe, expect, it } from "vitest";
import type { LocalConversation } from "./local-store";
import { withTick } from "./ui-checklist";
import { buildFixBoard, fixItemsIn, openFixCount, plainInline, verifyFixesPrompt } from "./ui-fixboard";

const chat = (id: string, updatedAt: number, question: string, answer: string): LocalConversation => ({
  id,
  title: question,
  model: null,
  updatedAt,
  messages: [
    { role: "user", text: question },
    { role: "assistant", text: answer, checks: [] },
  ],
});

describe("fix items", () => {
  it("reads task lists the way they are rendered", () => {
    expect(fixItemsIn("- [ ] **Remove** the `noindex` tag from [/a](https://x.test/a)\n* [x] Add_a_canonical\n- plain")).toEqual([
      { key: "remove the noindex tag from /a", text: "Remove the noindex tag from /a", fromAnswer: false },
      { key: "add_a_canonical", text: "Add_a_canonical", fromAnswer: true },
    ]);
  });
  it("leaves ordinary asterisks and underscores alone", () => {
    expect(plainInline("Allow /wp-content/*.css and snake_case_name")).toBe("Allow /wp-content/*.css and snake_case_name");
  });
});

describe("buildFixBoard", () => {
  const chats = [
    chat("old", 1, "Audit acme.test", "- [ ] Fix title\n- [ ] Fix canonical"),
    chat("new", 2, "Audit acme.test again", "- [ ] Fix title\n- [ ] Compress images"),
    chat("other", 3, "Audit shop.test", "- [ ] Add alt text"),
    chat("none", 4, "What is a sitemap?", "A list of pages."),
  ];

  it("groups by site, newest wording once", () => {
    const board = buildFixBoard(chats, {});
    expect(board.map((s) => [s.site, s.items.map((i) => `${i.conversationId}:${i.text}`)])).toEqual([
      ["shop.test", ["other:Add alt text"]],
      ["acme.test", ["new:Fix title", "new:Compress images", "old:Fix canonical"]],
    ]);
    expect(openFixCount(board)).toBe(4);
  });

  it("shares ticks with the answer's own list and moves finished sites last", () => {
    const board = buildFixBoard(chats, withTick({}, "other", 1, "add alt text", true, 5));
    expect(board.map((s) => [s.site, s.done])).toEqual([
      ["acme.test", 0],
      ["shop.test", 1],
    ]);
    expect(openFixCount(board)).toBe(3);
    expect(verifyFixesPrompt(board[1])).toBe(
      "I've made these fixes on shop.test. Check the live site now and tell me, for each one, whether it is really fixed:\n- Add alt text",
    );
  });
});

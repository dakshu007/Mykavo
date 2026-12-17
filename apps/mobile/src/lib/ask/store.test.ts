import { describe, expect, it } from "vitest";

import { isCalloutKind, parseCalloutMarker } from "./callouts";
import {
  checklistKey,
  checklistProgress,
  isTicked,
  MAX_CHECKLIST_CONVERSATIONS,
  parseChecklistState,
  ticksFor,
  withoutConversation,
  withTick,
} from "./checklist";
import {
  capMessages,
  cleanDraft,
  MAX_CONVERSATION_BYTES,
  MAX_CONVERSATIONS,
  MAX_MESSAGES,
  parseIndex,
  parseMessages,
  removeFrom,
  renameIn,
  setPinnedIn,
  storeKeys,
  upsertIndex,
} from "./local-store-core";
import type { LocalConversationMeta, LocalMessage } from "./types";

const meta = (id: string, updatedAt: number, extra: Partial<LocalConversationMeta> = {}): LocalConversationMeta => ({
  id,
  title: `Chat ${id}`,
  model: null,
  updatedAt,
  ...extra,
});

describe("local store: the index", () => {
  it("keeps each person's chats under their own key", () => {
    expect(storeKeys.index("a")).not.toBe(storeKeys.index("b"));
    expect(storeKeys.conversation("a", "c1")).toContain("a");
  });

  it("reads a stored index, newest first with pins on top, dropping junk and duplicates", () => {
    const raw = JSON.stringify([meta("old", 1), { id: 5 }, meta("pinned", 0, { pinned: true }), meta("new", 9), meta("new", 3), "x"]);
    expect(parseIndex(raw).map((c) => c.id)).toEqual(["pinned", "new", "old"]);
  });

  it("is empty for missing or broken storage", () => {
    expect(parseIndex(null)).toEqual([]);
    expect(parseIndex("{oops")).toEqual([]);
    expect(parseIndex('{"a":1}')).toEqual([]);
  });

  it("inserts a new chat at the top", () => {
    const { index } = upsertIndex([meta("a", 1)], meta("b", 2));
    expect(index.map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("carries a pin and a chosen name over to the next save", () => {
    const before = [meta("a", 1, { pinned: true, title: "My name", renamed: true })];
    const { index } = upsertIndex(before, meta("a", 5, { title: "Automatic title" }));
    expect(index[0]).toMatchObject({ pinned: true, title: "My name", renamed: true, updatedAt: 5 });
  });

  it("replaces a chat restored under a new server id, and drops the old one's messages", () => {
    const { index, dropped } = upsertIndex([meta("old", 1, { pinned: true })], meta("new", 2), "old");
    expect(index.map((c) => c.id)).toEqual(["new"]);
    expect(index[0].pinned).toBe(true);
    expect(dropped).toContain("old");
  });

  it("keeps at most fifty chats, never dropping a pinned one", () => {
    let index: LocalConversationMeta[] = [meta("pinned", 0, { pinned: true })];
    let dropped: string[] = [];
    for (let i = 1; i <= MAX_CONVERSATIONS + 5; i++) {
      const result = upsertIndex(index, meta(`c${i}`, i));
      index = result.index;
      dropped = dropped.concat(result.dropped);
    }
    expect(index).toHaveLength(MAX_CONVERSATIONS);
    expect(index.some((c) => c.id === "pinned")).toBe(true);
    expect(dropped).toContain("c1");
    expect(dropped).not.toContain("pinned");
  });

  it("pins, renames and removes", () => {
    const list = [meta("a", 2), meta("b", 1)];
    expect(setPinnedIn(list, "b", true)[0].id).toBe("b");
    expect(renameIn(list, "a", "  New   name ")[0]).toMatchObject({ title: "New name", renamed: true });
    expect(renameIn(list, "a", "   ")[0].renamed).toBe(false);
    expect(removeFrom(list, "a").map((c) => c.id)).toEqual(["b"]);
  });
});

describe("local store: messages", () => {
  it("reads stored messages, dropping malformed entries and in-progress fields", () => {
    const raw = JSON.stringify([
      { role: "user", text: "Audit x.com" },
      { role: "assistant", text: "Done", checks: ["Auditing x.com", 4], feedback: "up", status: "Thinking" },
      { role: "assistant" },
      { role: "system", text: "no" },
      { role: "assistant", text: "", checks: [], proposals: [{ id: "p", title: "t", status: "pending" }, { bad: true }] },
    ]);
    const messages = parseMessages(raw);
    expect(messages).toHaveLength(3);
    expect(messages[1]).toEqual({ role: "assistant", text: "Done", checks: ["Auditing x.com"], feedback: "up" });
    expect(messages[2].role === "assistant" ? messages[2].proposals?.length : 0).toBe(1);
  });

  it("keeps the newest two hundred messages", () => {
    const many: LocalMessage[] = Array.from({ length: MAX_MESSAGES + 20 }, (_, i) => ({ role: "user", text: `q${i}` }));
    const capped = capMessages(many);
    expect(capped).toHaveLength(MAX_MESSAGES);
    expect(capped[capped.length - 1]).toEqual({ role: "user", text: `q${MAX_MESSAGES + 19}` });
  });

  it("fits a huge conversation under the per-value ceiling, keeping the newest", () => {
    const big = "x".repeat(200_000);
    const many: LocalMessage[] = Array.from({ length: 20 }, (_, i) => ({ role: "assistant", text: `${i}${big}`, checks: [] }));
    const capped = capMessages(many);
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(MAX_CONVERSATION_BYTES);
    expect(capped[capped.length - 1].text.startsWith("19")).toBe(true);
  });

  it("cuts a single enormous answer rather than storing nothing", () => {
    const capped = capMessages([{ role: "assistant", text: "y".repeat(MAX_CONVERSATION_BYTES * 2), checks: [] }]);
    expect(capped).toHaveLength(1);
    expect(JSON.stringify(capped).length).toBeLessThanOrEqual(MAX_CONVERSATION_BYTES);
  });

  it("keeps a draft only when it has words", () => {
    expect(cleanDraft("   ")).toBe("");
    expect(cleanDraft("a".repeat(5000))).toHaveLength(4000);
  });
});

describe("callouts", () => {
  it("reads the four kinds, case-insensitively", () => {
    expect(parseCalloutMarker("[!CRITICAL]\nBroken")).toEqual({ kind: "critical", rest: "Broken" });
    expect(parseCalloutMarker("[!warning] Slow")).toEqual({ kind: "warning", rest: "Slow" });
    expect(parseCalloutMarker("[!Tip]")).toEqual({ kind: "tip", rest: "" });
    expect(parseCalloutMarker("  [!ok]\nFine")).toEqual({ kind: "ok", rest: "Fine" });
  });

  it("ignores anything else", () => {
    expect(parseCalloutMarker("[!NOTE] x")).toBeNull();
    expect(parseCalloutMarker("Some [!TIP] later")).toBeNull();
    expect(isCalloutKind("tip")).toBe(true);
    expect(isCalloutKind("note")).toBe(false);
  });
});

describe("fix checklist", () => {
  it("keys an item by its normalised text", () => {
    expect(checklistKey("  Fix   the CANONICAL ")).toBe("fix the canonical");
    expect(checklistKey("x".repeat(400))).toHaveLength(160);
  });

  it("prefers the person's tick over what the answer said", () => {
    expect(isTicked(undefined, "a", true)).toBe(true);
    expect(isTicked({ a: false }, "a", true)).toBe(false);
    expect(isTicked({ a: true }, "a", false)).toBe(true);
  });

  it("stores ticks per conversation and answer", () => {
    let state = withTick({}, "c1", 3, "fix title", true, 1);
    state = withTick(state, "c1", 3, "add h1", false, 2);
    expect(ticksFor(state, "c1")).toEqual({ 3: { "fix title": true, "add h1": false } });
    expect(ticksFor(state, "missing")).toEqual({});
  });

  it("counts progress", () => {
    const items = [
      { key: "a", fromAnswer: false },
      { key: "b", fromAnswer: true },
      { key: "c", fromAnswer: false },
    ];
    expect(checklistProgress(items, { a: true })).toEqual({ done: 2, total: 3 });
  });

  it("keeps only the newest conversations", () => {
    let state = {};
    for (let i = 0; i < MAX_CHECKLIST_CONVERSATIONS + 3; i++) state = withTick(state, `c${i}`, 1, "k", true, i);
    expect(Object.keys(state)).toHaveLength(MAX_CHECKLIST_CONVERSATIONS);
    expect(ticksFor(state, "c0")).toEqual({});
  });

  it("forgets a deleted conversation, and survives junk in storage", () => {
    const state = withTick({}, "c1", 1, "k", true, 1);
    expect(withoutConversation(state, "c1")).toEqual({});
    expect(withoutConversation(state, "other")).toBe(state);
    expect(parseChecklistState("{bad")).toEqual({});
    expect(parseChecklistState(JSON.stringify({ c1: { t: 1, m: { 0: { a: true, b: "no" } } }, c2: { t: "x" } }))).toEqual({
      c1: { t: 1, m: { 0: { a: true } } },
    });
  });
});

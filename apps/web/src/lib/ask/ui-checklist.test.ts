import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checklistKey,
  checklistProgress,
  isTicked,
  loadChecklistState,
  parseChecklistState,
  saveChecklistState,
  ticksFor,
  withoutConversation,
  withTick,
} from "./ui-checklist";

describe("checklist keys and ticks", () => {
  it("normalises item text into a key", () => {
    expect(checklistKey("  Fix the   Canonical\n tag ")).toBe("fix the canonical tag");
    expect(checklistKey("x".repeat(400))).toHaveLength(160);
  });

  it("prefers the person's tick over what the answer said", () => {
    expect(isTicked(undefined, "a", false)).toBe(false);
    expect(isTicked(undefined, "a", true)).toBe(true);
    expect(isTicked({ a: false }, "a", true)).toBe(false);
    expect(isTicked({ a: true }, "a", false)).toBe(true);
  });

  it("counts progress", () => {
    const items = [
      { key: "a", fromAnswer: false },
      { key: "b", fromAnswer: true },
      { key: "c", fromAnswer: false },
    ];
    expect(checklistProgress(items, undefined)).toEqual({ done: 1, total: 3 });
    expect(checklistProgress(items, { a: true, b: false })).toEqual({ done: 1, total: 3 });
    expect(checklistProgress(items, { a: true, c: true })).toEqual({ done: 3, total: 3 });
  });
});

describe("checklist state", () => {
  it("stores ticks per conversation and answer", () => {
    let s = withTick({}, "c1", 1, "fix canonical", true, 10);
    s = withTick(s, "c1", 3, "remove tag", true, 11);
    s = withTick(s, "c1", 1, "fix canonical", false, 12);
    s = withTick(s, "c2", 1, "other", true, 13);
    expect(ticksFor(s, "c1")).toEqual({ 1: { "fix canonical": false }, 3: { "remove tag": true } });
    expect(ticksFor(s, "c2")).toEqual({ 1: { other: true } });
    expect(ticksFor(s, "nope")).toEqual({});
    expect(s.c1.t).toBe(12);
  });

  it("keeps only the newest conversations", () => {
    let s = {};
    for (let i = 0; i < 65; i++) s = withTick(s, `c${i}`, 1, "k", true, i);
    expect(Object.keys(s)).toHaveLength(60);
    expect(ticksFor(s, "c0")).toEqual({});
    expect(ticksFor(s, "c64")).toEqual({ 1: { k: true } });
  });

  it("forgets a deleted conversation", () => {
    const s = withTick({}, "c1", 1, "k", true);
    expect(withoutConversation(s, "c1")).toEqual({});
    expect(withoutConversation(s, "zz")).toBe(s);
  });

  it("parses stored state defensively", () => {
    expect(parseChecklistState(null)).toEqual({});
    expect(parseChecklistState("not json")).toEqual({});
    expect(parseChecklistState("[1,2]")).toEqual({});
    expect(
      parseChecklistState(JSON.stringify({ c1: { t: 5, m: { "1": { a: true, b: "yes" } } }, bad: { t: "x", m: {} }, worse: null })),
    ).toEqual({ c1: { t: 5, m: { "1": { a: true } } } });
  });
});

describe("checklist storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("round-trips through localStorage", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) },
    });
    const s = withTick({}, "c1", 2, "k", true, 1);
    saveChecklistState("person", s);
    expect(loadChecklistState("person")).toEqual(s);
    expect(loadChecklistState("someone-else")).toEqual({});
  });

  it("survives blocked storage", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("full");
        },
      },
    });
    expect(loadChecklistState("p")).toEqual({});
    expect(() => saveChecklistState("p", {})).not.toThrow();
  });
});

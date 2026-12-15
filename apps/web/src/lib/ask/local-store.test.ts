import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findConversation, loadConversations, removeConversation, saveConversation } from "./local-store";

/** A minimal in-memory localStorage, optionally refusing writes above a size. */
function fakeStorage(maxChars = Infinity) {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > maxChars) throw new Error("QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
  };
}

const conv = (id: string, updatedAt: number, text = "hello") => ({
  id,
  title: id,
  model: null,
  updatedAt,
  messages: [{ role: "user" as const, text }],
});

describe("local-store", () => {
  beforeEach(() => vi.stubGlobal("window", { localStorage: fakeStorage() }));
  afterEach(() => vi.unstubAllGlobals());

  it("saves, lists newest first, finds and removes", () => {
    saveConversation("k", conv("a", 1));
    saveConversation("k", conv("b", 2));
    expect(loadConversations("k").map((c) => c.id)).toEqual(["b", "a"]);
    expect(findConversation("k", "a")?.id).toBe("a");
    removeConversation("k", "a");
    expect(loadConversations("k").map((c) => c.id)).toEqual(["b"]);
  });

  it("keeps people apart by storage key", () => {
    saveConversation("alice", conv("a", 1));
    expect(loadConversations("bob")).toEqual([]);
  });

  it("replaces a chat whose server copy was recreated under a new id", () => {
    saveConversation("k", conv("old", 1));
    saveConversation("k", conv("new", 2), "old");
    expect(loadConversations("k").map((c) => c.id)).toEqual(["new"]);
  });

  it("drops the oldest chats when storage is full", () => {
    vi.stubGlobal("window", { localStorage: fakeStorage(400) });
    for (let i = 0; i < 6; i++) saveConversation("k", conv(`c${i}`, i, "x".repeat(40)));
    const ids = loadConversations("k").map((c) => c.id);
    expect(ids[0]).toBe("c5");
    expect(ids.length).toBeLessThan(6);
  });

  it("survives unreadable or blocked storage", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => "not json",
        setItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(loadConversations("k")).toEqual([]);
    expect(() => saveConversation("k", conv("a", 1))).not.toThrow();
  });
});

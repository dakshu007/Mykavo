import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findConversation,
  loadConversations,
  loadDraft,
  loadRecentSites,
  removeConversation,
  renameConversation,
  replaceMessages,
  saveConversation,
  saveDraft,
  saveRecentSites,
  setPinned,
} from "./local-store";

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

  it("loads conversations saved before pins, names and feedback existed", () => {
    window.localStorage.setItem(
      "mykavo-ask:k",
      JSON.stringify([{ id: "old", title: "Old", model: null, updatedAt: 5, messages: [{ role: "assistant", text: "hi", checks: [] }] }]),
    );
    const [c] = loadConversations("k");
    expect(c.id).toBe("old");
    expect(c.pinned).toBeUndefined();
    expect(c.renamed).toBeUndefined();
  });

  it("pins and renames in place, and later saves keep both", () => {
    saveConversation("k", conv("a", 1));
    saveConversation("k", conv("b", 2));
    setPinned("k", "a", true);
    renameConversation("k", "a", "  Client   site audit ");
    expect(loadConversations("k").map((c) => c.id)).toEqual(["b", "a"]);
    saveConversation("k", { ...conv("a", 3), title: "automatic title" });
    const a = findConversation("k", "a");
    expect(a?.pinned).toBe(true);
    expect(a?.title).toBe("Client site audit");
    expect(a?.renamed).toBe(true);
  });

  it("keeps a pin and a name when a restored chat gets a new id", () => {
    saveConversation("k", conv("old", 1));
    setPinned("k", "old", true);
    renameConversation("k", "old", "Named");
    saveConversation("k", conv("new", 2), "old");
    const [c] = loadConversations("k");
    expect(c).toMatchObject({ id: "new", pinned: true, title: "Named", renamed: true });
  });

  it("a blank rename brings the automatic title back on the next save", () => {
    saveConversation("k", conv("a", 1));
    renameConversation("k", "a", "Named");
    renameConversation("k", "a", "   ");
    saveConversation("k", { ...conv("a", 2), title: "automatic" });
    expect(findConversation("k", "a")?.title).toBe("automatic");
  });

  it("unpins, and ignores ids it does not have", () => {
    saveConversation("k", conv("a", 1));
    setPinned("k", "a", true);
    setPinned("k", "a", false);
    saveConversation("k", conv("a", 2));
    expect(findConversation("k", "a")?.pinned).toBeFalsy();
    setPinned("k", "missing", true);
    expect(loadConversations("k")).toHaveLength(1);
  });

  it("replaces messages without moving or re-dating the chat", () => {
    saveConversation("k", conv("a", 1));
    saveConversation("k", conv("b", 2));
    replaceMessages("k", "a", [{ role: "assistant", text: "ok", checks: [], feedback: "up" }]);
    const list = loadConversations("k");
    expect(list.map((c) => c.id)).toEqual(["b", "a"]);
    expect(list[1].updatedAt).toBe(1);
    expect(list[1].messages[0]).toMatchObject({ feedback: "up" });
  });

  it("stores recent sites per person and drops bad entries", () => {
    saveRecentSites("alice", ["a.com", "b.com"]);
    expect(loadRecentSites("alice")).toEqual(["a.com", "b.com"]);
    expect(loadRecentSites("bob")).toEqual([]);
    window.localStorage.setItem("mykavo-ask-sites:x", JSON.stringify(["ok.com", 3, "", null]));
    expect(loadRecentSites("x")).toEqual(["ok.com"]);
  });

  it("keeps and clears a draft per person", () => {
    saveDraft("alice", "half a question");
    expect(loadDraft("alice")).toBe("half a question");
    expect(loadDraft("bob")).toBe("");
    saveDraft("alice", "  ");
    expect(loadDraft("alice")).toBe("");
  });
});

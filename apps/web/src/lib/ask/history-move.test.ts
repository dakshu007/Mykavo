import { describe, expect, it } from "vitest";
import { HISTORY_FRAME_SCRIPT, mergeSavedChats, storeMoved } from "./history-move";

const chat = (id: string, updatedAt: number, title = id) => ({ id, title, updatedAt, messages: [] });

function memory(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start));
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe("moving saved chats to ask.mykavo.app", () => {
  it("merges both lists, keeping the newer copy of a chat in both", () => {
    const merged = JSON.parse(
      mergeSavedChats(JSON.stringify([chat("a", 5, "new"), chat("b", 1)]), JSON.stringify([chat("a", 2, "old"), chat("c", 9)])),
    ) as { id: string; title: string }[];
    expect(merged.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(merged[1]!.title).toBe("new");
  });

  it("survives damaged data on either side", () => {
    expect(mergeSavedChats("{", JSON.stringify([chat("a", 1), null, { id: 3 }]))).toBe(JSON.stringify([chat("a", 1)]));
    expect(mergeSavedChats(null, "nope")).toBe("[]");
  });

  it("writes only Ask Kavo's keys and never overwrites a setting made here", () => {
    const store = memory({ "mykavo-ask-theme": "day" });
    const moved = storeMoved(
      { "mykavo-ask-theme": "night", "mykavo-ask-style": "simple", "mykavo-ask:u1": JSON.stringify([chat("a", 1)]), other: "x", "mykavo-ask-tour": 5 },
      store,
    );
    expect(moved).toBe(2);
    expect(store.getItem("mykavo-ask-theme")).toBe("day");
    expect(store.getItem("mykavo-ask-style")).toBe("simple");
    expect(store.data.has("other")).toBe(false);
    expect(storeMoved(null, store)).toBe(0);
  });

  it("posts to ask.mykavo.app only", () => {
    const sent: unknown[][] = [];
    const ls = { length: 2, key: (i: number) => ["mykavo-ask:u1", "secret"][i], getItem: () => "v" };
    new Function("localStorage", "parent", HISTORY_FRAME_SCRIPT)(ls, { postMessage: (...a: unknown[]) => sent.push(a) });
    expect(sent).toEqual([[{ type: "mykavo-ask-history", items: { "mykavo-ask:u1": "v" } }, "https://ask.mykavo.app"]]);
  });
});

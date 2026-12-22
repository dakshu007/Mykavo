import { describe, expect, it } from "vitest";
import { shownSite, siteBlock } from "./chosen-site";
import { toChatMessages } from "./display";

describe("the site under the box", () => {
  const base = { picked: null, thread: null, recent: [], monitored: ["a.com", "b.com"] };

  it("shows the picked site first, then the conversation's, then the last asked about", () => {
    expect(shownSite({ ...base, picked: "b.com", thread: "c.com", recent: ["d.com"] })).toBe("b.com");
    expect(shownSite({ ...base, thread: "c.com", recent: ["d.com"] })).toBe("c.com");
    expect(shownSite({ ...base, recent: ["d.com"] })).toBe("d.com");
    expect(shownSite({ ...base, fallback: "b.com" })).toBe("b.com");
    expect(shownSite(base)).toBe("a.com");
    expect(shownSite({ ...base, monitored: [] })).toBeNull();
  });

  it("forgets a pick that is no longer in the workspace, but not while the list is loading", () => {
    expect(shownSite({ ...base, picked: "gone.com" })).toBe("a.com");
    expect(shownSite({ ...base, picked: "gone.com", monitored: null })).toBe("gone.com");
  });

  it("goes with the question without ever showing in the chat", () => {
    expect(siteBlock(null)).toBeNull();
    const block = siteBlock({ id: "w1", host: "a.com" })!;
    expect(block).toContain("a.com");
    const rows = [{ role: "user", fromPerson: true, content: [{ type: "text", text: block }, { type: "text", text: "Why is it slow?" }] }];
    expect(toChatMessages(rows)).toEqual([{ role: "user", text: "Why is it slow?" }]);
  });
});

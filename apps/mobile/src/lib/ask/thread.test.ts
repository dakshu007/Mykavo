import { describe, expect, it } from "vitest";

import {
  changeQuestion,
  dropLastTurn,
  extractDomains,
  historyFor,
  lastUserIndex,
  modelHint,
  planBadge,
  allowanceLabel,
  quotaLabel,
  siteFor,
  titleOf,
  toLocal,
} from "./thread";
import type { ChatMessage } from "./types";

const thread: ChatMessage[] = [
  { role: "user", text: "Audit www.Example.com please" },
  { role: "assistant", text: "Found 3 issues", checks: ["Auditing example.com"], status: undefined, feedback: "up" },
  { role: "user", text: "And the blog?" },
  { role: "assistant", text: "", checks: [], status: "Thinking" },
];

describe("thread helpers", () => {
  it("titles a chat from its first question, trimmed to one line", () => {
    expect(titleOf(thread)).toBe("Audit www.Example.com please");
    expect(titleOf([])).toBe("New conversation");
    const long = titleOf([{ role: "user", text: "word ".repeat(40) }]);
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith("...")).toBe(true);
  });

  it("keeps only settled content on the device", () => {
    const local = toLocal(thread);
    expect(local).toHaveLength(3);
    expect(local[1]).toEqual({ role: "assistant", text: "Found 3 issues", checks: ["Auditing example.com"], feedback: "up" });
    expect(JSON.stringify(local)).not.toContain("Thinking");
  });

  it("never stores the live status blob of a proposal", () => {
    const local = toLocal([
      {
        role: "assistant",
        text: "",
        checks: [],
        proposals: [{ id: "p", kind: "pull_request", title: "t", summary: "", status: "applied", resultUrl: null, error: null, live: { checkedAt: "now" } }],
      },
    ]);
    expect(local[0].role === "assistant" ? local[0].proposals?.[0].live : "x").toBeUndefined();
  });

  it("sends a capped history for an expired server copy", () => {
    const history = historyFor([{ role: "user", text: "x".repeat(30_000) }]);
    expect(history[0].text).toHaveLength(20_000);
  });

  it("finds and drops the last turn for a retry or an edit", () => {
    expect(lastUserIndex(thread)).toBe(2);
    expect(dropLastTurn(thread)).toHaveLength(2);
    expect(lastUserIndex([])).toBe(-1);
  });

  it("names the site an answer is about", () => {
    expect(siteFor(thread, 4)).toBe("example.com");
    expect(siteFor([{ role: "user", text: "hello" }], 1)).toBeNull();
  });

  it("pulls domains out of a question, but not files or emails", () => {
    expect(extractDomains("Check https://shop.example.co.uk/a and blog.test.io, not robots.txt or me@mail.com")).toEqual([
      "shop.example.co.uk",
      "blog.test.io",
    ]);
  });
});

describe("Ask Kavo about this change", () => {
  it("uses the web's exact wording", () => {
    expect(
      changeQuestion({ id: "chg_1", title: "Title changed", websiteUrl: "https://example.com/", pagePath: "/pricing" }),
    ).toBe(
      'Explain this change MyKavo detected on example.com/pricing: "Title changed" (change id chg_1). What caused it, does it matter, and how do I fix it?',
    );
  });

  it("works for a site-wide change", () => {
    expect(changeQuestion({ id: "c", title: "T", websiteUrl: "https://a.io", pagePath: null })).toContain("detected on a.io:");
  });
});

describe("model picker", () => {
  it("badges a locked model with the plan that unlocks it", () => {
    expect(planBadge("free")).toBeNull();
    expect(planBadge(undefined)).toBeNull();
    expect(planBadge("starter")).toBe("Starter");
    expect(planBadge("pro")).toBe("Pro");
    expect(planBadge("agency")).toBe("Agency");
  });

  it("hints speed by model family", () => {
    expect(modelHint("claude-haiku-5-5")).toBe("Fastest");
    expect(modelHint("claude-sonnet-5-5")).toBe("Balanced");
    expect(modelHint("claude-opus-5-5")).toBe("Deepest");
    expect(modelHint("other")).toBeNull();
  });

  it("says how many credits are left, or questions on an older server", () => {
    const quota = { kind: "daily" as const, questions: 60 };
    const label = (left: number, kind: "monthly" | "lifetime" = "monthly") =>
      allowanceLabel({ credits: { kind, total: 800, left }, questionsLeft: 60, quota });
    expect(label(2999.6)).toBe("3,000 credits left");
    expect(label(7.46)).toBe("7.5 credits left");
    expect(label(0)).toBe("No credits left this month");
    expect(label(0, "lifetime")).toBe("No free credits left");
    expect(allowanceLabel({ credits: null, questionsLeft: 3, quota })).toBe("3 questions left today");
  });

  it("says how many questions are left", () => {
    expect(quotaLabel(3, { kind: "daily", questions: 20 })).toBe("3 questions left today");
    expect(quotaLabel(1, { kind: "lifetime", questions: 5 })).toBe("1 free question left");
    expect(quotaLabel(0, { kind: "daily", questions: 20 })).toBe("No questions left today");
  });
});

describe("extractDomains without matchAll", () => {
  it("finds every host in order and can be called repeatedly", () => {
    const text = "Compare example.com with https://www.other.org/page and example.com again";
    expect(extractDomains(text)).toEqual(["example.com", "other.org"]);
    expect(extractDomains(text)).toEqual(["example.com", "other.org"]);
  });
});

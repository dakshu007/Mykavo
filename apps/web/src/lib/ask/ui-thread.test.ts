import { describe, expect, it } from "vitest";
import { dropLastTurn, lastUserIndex, questionFor, siteFor } from "./ui-thread";

const thread = [
  { role: "user" as const, text: "Audit acme.com" },
  { role: "assistant" as const, text: "Found 3 issues." },
  { role: "user" as const, text: "What should I fix first?" },
  { role: "assistant" as const, text: "The canonical." },
];

describe("thread helpers", () => {
  it("finds and drops the last turn", () => {
    expect(lastUserIndex(thread)).toBe(2);
    expect(dropLastTurn(thread)).toEqual(thread.slice(0, 2));
    expect(dropLastTurn(thread.slice(0, 3))).toEqual(thread.slice(0, 2));
    expect(dropLastTurn([])).toEqual([]);
    expect(lastUserIndex([{ role: "assistant", text: "hi" }])).toBe(-1);
  });

  it("finds the question an answer replies to", () => {
    expect(questionFor(thread, 3)).toBe("What should I fix first?");
    expect(questionFor(thread, 1)).toBe("Audit acme.com");
    expect(questionFor(thread, 0)).toBeNull();
  });

  it("names the site from the nearest question that has one", () => {
    expect(siteFor(thread, 3)).toBe("acme.com");
    expect(siteFor(thread, 0)).toBeNull();
  });
});

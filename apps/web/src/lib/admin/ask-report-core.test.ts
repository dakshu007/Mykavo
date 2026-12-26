import { describe, expect, it } from "vitest";
import { buildAskReport, cameBack, sourceLabel, type AskReportInput } from "./ask-report-core";

const now = new Date("2026-12-26T12:00:00Z");
const person = (id: string, over: Partial<AskReportInput["workspaces"][number]> = {}) => ({
  id,
  ownerName: id,
  ownerEmail: `${id}@example.com`,
  source: null,
  paying: false,
  freeProEndsAt: null,
  ...over,
});

describe("coming back", () => {
  it("needs a later day, inside the window", () => {
    expect(cameBack([], 7, now)).toBeNull();
    expect(cameBack(["2026-12-10", "2026-12-17"], 7, now)).toBe("yes");
    expect(cameBack(["2026-12-10", "2026-12-18"], 7, now)).toBe("no");
    expect(cameBack(["2026-12-10", "2026-12-18"], 30, now)).toBe("yes");
  });
  it("is not a no until the window is over", () => {
    expect(cameBack(["2026-12-19"], 7, now)).toBe("waiting");
    expect(cameBack(["2026-12-18"], 7, now)).toBe("no");
  });
});

describe("the Ask Kavo report", () => {
  const report = buildAskReport({
    now,
    workspaces: [person("a", { paying: true }), person("b"), person("c"), person("never", { freeProEndsAt: new Date("2027-01-25") })],
    days: [
      { workspaceId: "a", day: "2026-12-12", questions: 2 },
      { workspaceId: "a", day: "2026-12-10", questions: 3 },
      { workspaceId: "b", day: "2026-12-11", questions: 1 },
      { workspaceId: "c", day: "2026-12-25", questions: 4 },
      { workspaceId: "ours", day: "2026-12-25", questions: 99 },
    ],
    ratings: [
      { workspaceId: "a", helpful: true, count: 2 },
      { workspaceId: "c", helpful: false, count: 1 },
      { workspaceId: "ours", helpful: true, count: 50 },
    ],
    fixes: [{ workspaceId: "a", count: 1 }],
    costs: [{ workspaceId: "a", microUsd: 1_250_000 }, { workspaceId: "ours", microUsd: 9_000_000 }],
  });

  it("adds up customers only, and leaves people still in their window out of the rate", () => {
    expect(report.totals).toEqual({
      asked: 3,
      questions: 10,
      up: 2,
      down: 1,
      fixes: 1,
      costUsd: 1.25,
      paying: 1,
      back7: { yes: 1, of: 2 },
      back30: { yes: 0, of: 0 },
    });
  });
  it("lists the latest first and shows free Pro accounts that never asked", () => {
    expect(report.rows.map((r) => r.id)).toEqual(["c", "a", "b", "never"]);
    expect(report.rows[1]).toMatchObject({ firstQuestion: "2026-12-10", lastQuestion: "2026-12-12", daysUsed: 2, questions: 5 });
    expect(report.rows[3]).toMatchObject({ questions: 0, back7: null });
  });
});

describe("where they came from", () => {
  it("prefers the tag, then the referring site, then the first page", () => {
    expect(sourceLabel({ utmSource: "linkedin", referrer: "google.com", landing: "/" })).toBe("linkedin");
    expect(sourceLabel({ utmSource: null, referrer: "www.google.com", landing: "/" })).toBe("google.com");
    expect(sourceLabel({ utmSource: null, referrer: "", landing: "/pricing" })).toBe("Direct, /pricing");
    expect(sourceLabel(undefined)).toBeNull();
  });
});

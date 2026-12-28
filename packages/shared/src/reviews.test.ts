import { describe, expect, it } from "vitest";
import { mayAskForReview, oldEnoughToReview, reviewSummary, STAR_LABELS, type ReviewAskState } from "./reviews";

const now = new Date("2026-12-28T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
const base: ReviewAskState = { accountCreatedAt: daysAgo(10), done: false, closes: 0, closedAt: null, askedAt: null };

describe("asking for a review", () => {
  it("never asks on the first days, or once there is a review", () => {
    expect(mayAskForReview(base, "ask", now)).toBe(true);
    expect(mayAskForReview({ ...base, accountCreatedAt: daysAgo(2.9) }, "ask", now)).toBe(false);
    expect(mayAskForReview({ ...base, done: true }, "dashboard", now)).toBe(false);
    expect(oldEnoughToReview(daysAgo(3), now)).toBe(true);
  });

  it("waits 60 days after Not now, and stops after the second", () => {
    expect(mayAskForReview({ ...base, closes: 1, closedAt: daysAgo(59) }, "dashboard", now)).toBe(false);
    expect(mayAskForReview({ ...base, closes: 1, closedAt: daysAgo(60) }, "dashboard", now)).toBe(true);
    expect(mayAskForReview({ ...base, closes: 2, closedAt: daysAgo(900) }, "ask", now)).toBe(false);
  });

  it("does not repeat an ignored question in Ask Kavo for 14 days", () => {
    expect(mayAskForReview({ ...base, askedAt: daysAgo(13) }, "ask", now)).toBe(false);
    expect(mayAskForReview({ ...base, askedAt: daysAgo(14) }, "ask", now)).toBe(true);
    expect(mayAskForReview({ ...base, askedAt: daysAgo(1) }, "dashboard", now)).toBe(true);
  });
});

describe("the average", () => {
  it("counts every review, bad ones too", () => {
    expect(reviewSummary([5, 5, 1])).toEqual({ count: 3, average: 3.7, stars: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 2 } });
    expect(reviewSummary([]).average).toBeNull();
  });

  it("describes every star, without a dash", () => {
    expect(Object.keys(STAR_LABELS)).toHaveLength(5);
    expect(Object.values(STAR_LABELS).join("")).not.toMatch(/[\u2013\u2014]/);
  });
});

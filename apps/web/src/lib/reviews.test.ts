import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  review: { reviewed: false, rewarded: false, closes: 0, closedAt: null as Date | null, askedAt: null as Date | null },
  marked: 0,
  broken: false,
  change: null as { id: string } | null,
}));
vi.mock("@mykavo/database", () => ({
  isInternalEmail: (e: string) => e.endsWith("@internal.example"),
  readReviewState: async () => {
    if (state.broken) throw new Error("db down");
    return state.review;
  },
  markReviewAsked: async () => void (state.marked += 1),
  prisma: { changeEvent: { findFirst: async () => state.change } },
}));

import { helpedRecently, reviewBlock, shouldAskForReview, type Reviewer } from "./reviews";

const now = new Date("2026-12-28T12:00:00Z");
const user: Reviewer = { id: "u1", email: "alex@example.com", emailVerified: true, createdAt: new Date("2026-12-01T00:00:00Z") };

beforeEach(() => {
  state.review = { reviewed: false, rewarded: false, closes: 0, closedAt: null, askedAt: null };
  state.marked = 0;
  state.broken = false;
  state.change = null;
});

describe("who may review", () => {
  it("needs a confirmed address, a few days of use, and not one of our own accounts", () => {
    expect(reviewBlock(user, now)).toBeNull();
    expect(reviewBlock({ ...user, emailVerified: false }, now)).toContain("confirm your email");
    expect(reviewBlock({ ...user, createdAt: new Date("2026-12-27T00:00:00Z") }, now)).toContain("few days");
    expect(reviewBlock({ ...user, email: "me@internal.example" }, now)).toContain("own accounts");
  });
});

describe("when to ask", () => {
  it("remembers that Ask Kavo asked, but not the dashboard's quiet card", async () => {
    expect(await shouldAskForReview(user, "w1", "ask", now)).toBe(true);
    expect(state.marked).toBe(1);
    expect(await shouldAskForReview(user, "w1", "dashboard", now)).toBe(true);
    expect(state.marked).toBe(1);
  });

  it("does not ask when a teammate already earned the credits", async () => {
    state.review.rewarded = true;
    expect(await shouldAskForReview(user, "w1", "ask", now)).toBe(false);
    expect(state.marked).toBe(0);
  });

  it("stays quiet when the database fails, instead of breaking the page", async () => {
    state.broken = true;
    expect(await shouldAskForReview(user, "w1", "ask", now)).toBe(false);
  });

  it("knows whether MyKavo helped lately", async () => {
    expect(await helpedRecently("w1", now)).toBe(false);
    state.change = { id: "c1" };
    expect(await helpedRecently("w1", now)).toBe(true);
  });
});

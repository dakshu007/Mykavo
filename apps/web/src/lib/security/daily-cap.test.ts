import { describe, expect, it } from "vitest";
import { overDailyCap } from "./daily-cap";

describe("overDailyCap", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  it("counts the last 24 hours and stops at the cap", async () => {
    let since: Date | null = null;
    const count = (n: number) => async (from: Date) => {
      since = from;
      return n;
    };
    expect(await overDailyCap(50, count(49), now)).toBe(false);
    expect(since).toEqual(new Date("2026-12-26T12:00:00Z"));
    expect(await overDailyCap(50, count(50), now)).toBe(true);
  });
});

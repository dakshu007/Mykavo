import { describe, expect, it } from "vitest";
import { creditNumber, creditsUsed, resetLine, shareLeft } from "./ui-credits";

describe("credits in words", () => {
  it("shows decimals only while they matter", () => {
    expect(creditNumber(0)).toBe("0");
    expect(creditNumber(0.04)).toBe("under 0.1");
    expect(creditNumber(7.46)).toBe("7.5");
    expect(creditNumber(2999.7)).toBe("3,000");
    expect(creditsUsed(1)).toBe("1 credit");
    expect(creditsUsed(14.3)).toBe("14 credits");
  });

  it("says when they start again, and how full the bar is", () => {
    const paid = { kind: "monthly" as const, total: 800, left: 200, resetsAt: "2027-01-01T00:00:00.000Z" };
    expect(resetLine(paid)).toBe("Resets January 1");
    expect(shareLeft(paid)).toBe(0.25);
    expect(resetLine({ kind: "lifetime", total: 20, left: 25, resetsAt: null })).toBe("One-time credits");
  });
});

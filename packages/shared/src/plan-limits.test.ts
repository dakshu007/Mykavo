import { describe, expect, it } from "vitest";
import { PLAN_PRICES_USD, PRICE_SETS, TRIAL_MAX_WEBSITES, pageLimitFor, renewalPriceUsd, toPlanTier, websiteLimitFor, yearlyWords } from "./plan-tier";
import { historyDaysForPlan } from "./retention";

describe("Starter tier", () => {
  it("is a real tier at $7 with 90 days of history", () => {
    expect(toPlanTier("starter")).toBe("starter");
    expect(PLAN_PRICES_USD.starter).toBe(7);
    expect(historyDaysForPlan("starter")).toBe(90);
  });
});

describe("websiteLimitFor", () => {
  it("follows the tier, the trial cap and the admin's unlimited plan", () => {
    expect(websiteLimitFor({ planId: "starter" })).toBe(2);
    expect(websiteLimitFor({ planId: "pro", billedBy: "dodo" })).toBe(8);
    expect(websiteLimitFor({ planId: "pro", billedBy: "trial" })).toBe(TRIAL_MAX_WEBSITES);
    expect(websiteLimitFor({ planId: "agency", unlimited: true })).toBe(Infinity);
    expect(websiteLimitFor({ planId: "nonsense" })).toBe(1);
  });
});

describe("pageLimitFor", () => {
  it("caps pages per website by tier, Free without an entitlement", () => {
    expect(pageLimitFor(null)).toBe(5);
    expect(pageLimitFor({ planId: "starter" })).toBe(10);
    expect(pageLimitFor({ planId: "agency" })).toBe(25);
    expect(pageLimitFor({ planId: "agency", unlimited: true })).toBe(Infinity);
  });
});

describe("price lists", () => {
  it("renews everyone at the price they bought at", () => {
    expect(renewalPriceUsd({ planId: "pro", billingInterval: "month", priceSet: "2026" })).toBe(20);
    expect(renewalPriceUsd({ planId: "agency", billingInterval: "year", priceSet: "2026" })).toBe(790);
    expect(renewalPriceUsd({ planId: "pro", billingInterval: "year", priceSet: "2027" })).toBe(348);
    // Nothing recorded, or something unknown, is the first list: never a surprise increase.
    expect(renewalPriceUsd({ planId: "pro", billingInterval: "month" })).toBe(20);
    expect(renewalPriceUsd({ planId: "pro", billingInterval: "month", priceSet: "x" })).toBe(20);
  });

  it("never describes yearly as saving more than it does", () => {
    expect(yearlyWords("2026")).toMatchObject({ label: "2 months free", deal: "12 months for the price of 10" });
    expect(yearlyWords("2027")).toEqual({ label: "Save up to 25%", deal: "up to 25% off the monthly price", nudge: "Pay yearly and save up to 25%." });
    for (const { month, year } of Object.values(PRICE_SETS)) {
      for (const plan of ["pro", "agency"] as const) expect(year[plan]).toBeLessThan(month[plan] * 12);
    }
  });
});

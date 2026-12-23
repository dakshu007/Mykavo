import { describe, expect, it } from "vitest";
import { getPlan, plans, formatLimit, resolvePlan, nextPlanUp } from "./plans";
import { CURRENT_PRICE_SET, includesClientReports, PLAN_PRICES_USD } from "@mykavo/shared";
import { PLANS_ON_SALE, productIdForPlan, productInfo } from "@/lib/billing/config";

describe("plans config", () => {
  it("sells exactly three plans: free, pro and agency", () => {
    expect(plans.map((p) => p.id)).toEqual(["free", "pro", "agency"]);
    expect(plans.some((p) => p.retired)).toBe(false);
  });

  it("keeps Starter readable, but off sale", () => {
    expect(getPlan("starter")).toMatchObject({ id: "starter", name: "Starter", retired: true });
    expect(resolvePlan("starter").limits.websites).toBe(2);
  });

  // Comparison pages say Pro costs less than these published entry prices
  // (Surfer $49, Jasper $59, dedicated site audits $129) and more than
  // Hexometer's $12. If a new price breaks this, fix that copy first:
  // config/ai-writer/pages-c.ts, config/alternatives.ts, landing/site-audit.tsx.
  it("keeps the price claims on comparison pages true", () => {
    expect(PLAN_PRICES_USD.pro).toBeLessThan(49);
    expect(PLAN_PRICES_USD.pro).toBeGreaterThan(12);
  });

  it("keeps a customer on the price list they bought on", () => {
    expect(resolvePlan("pro", false, false, null, "2026")).toMatchObject({ priceMonthlyUsd: 20, priceYearlyUsd: 200 });
    expect(resolvePlan("agency", false, false, null, "2027")).toMatchObject({ priceMonthlyUsd: 129, priceYearlyUsd: 1188 });
    // Only the price differs.
    expect(resolvePlan("pro", false, false, null, "2027").limits).toEqual(getPlan("pro").limits);
  });

  it("is only on a price list whose every product can be bought", () => {
    for (const plan of PLANS_ON_SALE) {
      expect(productInfo(productIdForPlan(plan))).toEqual({ plan, interval: "month", priceSet: CURRENT_PRICE_SET });
      expect(productInfo(productIdForPlan(plan, "year"))).toEqual({ plan, interval: "year", priceSet: CURRENT_PRICE_SET });
    }
  });

  it("reads every price from the shared price table", () => {
    for (const plan of plans) expect(plan.priceMonthlyUsd).toBe(PLAN_PRICES_USD[plan.id]);
  });

  it("free plan matches spec §37 limits", () => {
    expect(getPlan("free").limits).toMatchObject({
      websites: 1,
      pagesPerWebsite: 5,
      scanFrequency: "WEEKLY",
      historyDays: 30,
    });
  });

  it("pro plan includes 8 websites with 15 pages each", () => {
    const pro = getPlan("pro");
    expect(pro.limits.websites).toBe(8);
    expect(pro.limits.pagesPerWebsite).toBe(15);
    expect(pro.limits.scanFrequency).toBe("DAILY");
    expect(pro.limits.manualScans).toBe(true);
    expect(pro.limits.conversionElementMonitoring).toBe(true);
  });

  it("agency plan: 30 websites, 25 pages each, white-label, 15 seats", () => {
    const agency = getPlan("agency");
    expect(agency.limits).toMatchObject({
      websites: 30,
      pagesPerWebsite: 25,
      scanFrequency: "DAILY",
      historyDays: 365,
      whiteLabelReports: true,
      maxMembers: 15,
      manualScansPerDay: 100,
    });
    expect(agency.features).toContain("White-label client reports");
  });

  it("team seats: free is single-seat, pro 3, agency 15", () => {
    expect(getPlan("free").limits.maxMembers).toBe(1);
    expect(getPlan("pro").limits.maxMembers).toBe(3);
    expect(getPlan("pro").features).toContain("Up to 3 team members");
    expect(getPlan("agency").limits.maxMembers).toBe(15);
  });

  it("white-label reports are Agency-only for new subscribers", () => {
    expect(getPlan("free").limits.whiteLabelReports).toBe(false);
    expect(getPlan("pro").limits.whiteLabelReports).toBe(false);
    expect(getPlan("agency").limits.whiteLabelReports).toBe(true);
  });

  it("each plan is at least the one below it, on every numeric limit", () => {
    const numericKeys = [
      "websites",
      "pagesPerWebsite",
      "historyDays",
      "manualScansPerDay",
      "maxMembers",
      "siteAuditPages",
      "siteAuditsPerDay",
    ] as const;
    for (let i = 1; i < plans.length; i++) {
      const lower = plans[i - 1]!;
      const higher = plans[i]!;
      expect(higher.priceMonthlyUsd).toBeGreaterThan(lower.priceMonthlyUsd);
      for (const key of numericKeys) {
        expect(higher.limits[key], `${higher.id}.${key}`).toBeGreaterThanOrEqual(lower.limits[key]);
      }
    }
  });

  it("never advertises a site audit bigger than the worker will crawl (2,000)", () => {
    for (const plan of plans) expect(plan.limits.siteAuditPages).toBeLessThanOrEqual(2000);
  });

  it("nextPlanUp walks free -> pro -> agency -> nothing, and starter -> pro", () => {
    expect(nextPlanUp("free")?.id).toBe("pro");
    expect(nextPlanUp("starter")?.id).toBe("pro");
    expect(nextPlanUp("pro")?.id).toBe("agency");
    expect(nextPlanUp("agency")).toBeNull();
  });
});

describe("unlimited Agency (admin workspace)", () => {
  it("keeps every Agency feature and lifts the numeric limits", () => {
    const plan = resolvePlan("free", false, true);
    const agency = getPlan("agency");
    expect(plan.id).toBe("agency");
    expect(plan.unlimited).toBe(true);
    expect(plan.name).toBe("Agency (Unlimited)");
    for (const key of ["websites", "pagesPerWebsite", "manualScansPerDay", "maxMembers", "siteAuditsPerDay"] as const) {
      expect(plan.limits[key], key).toBe(Infinity);
    }
    expect(plan.limits.whiteLabelReports).toBe(true);
    expect(plan.limits.conversionElementMonitoring).toBe(true);
    // What the worker can actually do per run stays as Agency has it.
    expect(plan.limits.scanFrequency).toBe(agency.limits.scanFrequency);
    expect(plan.limits.siteAuditPages).toBe(agency.limits.siteAuditPages);
    expect(plan.limits.historyDays).toBe(agency.limits.historyDays);
  });

  it("does not leak into the shared Agency config", () => {
    resolvePlan("agency", false, true);
    expect(getPlan("agency").limits.websites).toBe(30);
    expect(getPlan("agency").unlimited).toBeUndefined();
  });
});

describe("grandfathered Pro", () => {
  it("keeps white-label reports and 5 seats, at the Pro price and limits", () => {
    const legacy = resolvePlan("pro", true);
    expect(legacy.grandfathered).toBe(true);
    expect(legacy.limits.whiteLabelReports).toBe(true);
    expect(legacy.limits.maxMembers).toBe(5);
    expect(legacy.limits.websites).toBe(getPlan("pro").limits.websites);
    expect(legacy.priceMonthlyUsd).toBe(PLAN_PRICES_USD.pro);
    expect(legacy.features).toContain("Up to 5 team members");
    expect(legacy.features).not.toContain("Up to 3 team members");
    expect(legacy.features).toContain("White-label client reports");
  });

  it("does not leak into the shared config object", () => {
    resolvePlan("pro", true);
    expect(getPlan("pro").limits.whiteLabelReports).toBe(false);
    expect(getPlan("pro").limits.maxMembers).toBe(3);
  });

  it("only Pro can be grandfathered", () => {
    expect(resolvePlan("free", true).limits.whiteLabelReports).toBe(false);
    expect(resolvePlan("agency", true).grandfathered).toBeUndefined();
  });

  it("agrees with the worker's client-report gate for every tier", () => {
    // The worker cannot import this config, so it decides client-report
    // emails with includesClientReports(). The two must never disagree.
    for (const plan of plans) {
      for (const grandfathered of [false, true]) {
        expect(
          resolvePlan(plan.id, grandfathered).limits.whiteLabelReports,
          `${plan.id} grandfathered=${grandfathered}`,
        ).toBe(includesClientReports(plan.id, grandfathered));
      }
    }
  });

  it("formatLimit renders Infinity as Unlimited", () => {
    expect(formatLimit(Infinity)).toBe("Unlimited");
    expect(formatLimit(5)).toBe("5");
    expect(formatLimit(2500)).toBe("2,500");
  });

  it("throws on unknown plan ids", () => {
    expect(() => getPlan("enterprise" as never)).toThrow();
  });
});

/**
 * Guards the upsell against drifting from the plans it sells.
 *
 * The sidebar card originally advertised "25 websites, a year of history" -
 * numbers from the spec's aspirational pricing table, not from this config,
 * where Pro is 8 websites at $20. A customer finding that out after paying is
 * the worst possible moment.
 */
describe("no component hardcodes a plan number", () => {
  it("keeps the upgrade card reading from this config", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const source = readFileSync(
      fileURLToPath(new URL("../components/dashboard/upgrade-card.tsx", import.meta.url)),
      "utf8",
    );
    expect(source).toContain("getPlan(PAID_PLAN_ID)");
    // Strip comments and class names: a doc comment naming the old wrong
    // number is documentation, and Tailwind classes are full of digits.
    // What is left is the copy a customer actually reads.
    const copy = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
      .replace(/className="[^"]*"/g, "");
    expect(copy).not.toMatch(/\b(?:25|100|2500|500|50)\b/);
  });

  it("caps baseline scans per 24h so re-adding a site is not a free re-scan", () => {
    expect(getPlan("free").limits.baselineScansPer24h).toBe(2);
    expect(getPlan("pro").limits.baselineScansPer24h).toBeGreaterThanOrEqual(getPlan("pro").limits.websites);
    expect(getPlan("agency").limits.baselineScansPer24h).toBeGreaterThanOrEqual(getPlan("agency").limits.websites);
  });
});

describe("AI Website Insights in the plan lists", () => {
  it("advertises exactly the allowance each plan enforces", () => {
    for (const plan of plans) {
      const line = plan.features.find((f) => f.startsWith("AI Website Insights"));
      expect(line, plan.id).toBe(
        `AI Website Insights - ${plan.limits.aiExplanationsPerMonth.toLocaleString("en-US")} explanations a month`,
      );
    }
  });
});

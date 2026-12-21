import { describe, expect, it } from "vitest";
import { CLEANUP_RULES, STORAGE_CATEGORIES } from "@mykavo/shared";
import { parseStored, storageAuditSchema, storageCleanupSchema, storageOutlook } from "./storage-view";

const GB = 1_000_000_000;
const DAY = 86_400_000;
const NOW = new Date("2026-12-21T03:00:00Z");

const tally = { bytes: 0, objects: 0 };
function audit() {
  return {
    version: 1,
    measuredAt: NOW.toISOString(),
    trigger: "nightly",
    complete: true,
    durationMs: 1200,
    listRequests: 8,
    breakdown: {
      total: { bytes: 7.7 * GB, objects: 40_000 },
      categories: Object.fromEntries(STORAGE_CATEGORIES.map((c) => [c, tally])),
      inactive45: tally,
      inactive60: tally,
    },
    reclaimable: {
      rules: Object.fromEntries(CLEANUP_RULES.map((r) => [r, { objects: 1, bytes: 10, rows: 0 }])),
      objects: 5,
      bytes: 50,
      deferred: 0,
    },
    pending: { workspaces: 2, objects: 10, bytes: 1000, waitingForWarning: 1 },
  };
}

describe("stored reports", () => {
  it("accepts what the worker writes", () => {
    expect(parseStored(storageAuditSchema, audit())?.breakdown.total.objects).toBe(40_000);
    expect(
      parseStored(storageCleanupSchema, {
        version: 1,
        ranAt: NOW.toISOString(),
        trigger: "manual",
        dryRun: true,
        complete: true,
        durationMs: 10,
        planned: audit().reclaimable,
        result: null,
      })?.dryRun,
    ).toBe(true);
  });

  it("refuses a missing or reshaped report instead of rendering garbage", () => {
    expect(parseStored(storageAuditSchema, null)).toBeNull();
    expect(parseStored(storageAuditSchema, { ...audit(), version: 2 })).toBeNull();
    const broken = audit();
    broken.breakdown.total = { bytes: -1, objects: 1 };
    expect(parseStored(storageAuditSchema, broken)).toBeNull();
  });
});

describe("storageOutlook", () => {
  const readings = (start: number, perDay: number, days: number) =>
    Array.from({ length: days }, (_, i) => ({ at: new Date(NOW.getTime() - (days - 1 - i) * DAY), bytes: start + i * perDay }));

  it("projects growth, the free tier date and the bill", () => {
    const o = storageOutlook(7.7 * GB, readings(6.4 * GB, 0.1 * GB, 14), NOW);
    expect(o.growthPerDayBytes).toBeCloseTo(0.1 * GB, -3);
    expect(o.growthPerMonthBytes).toBeCloseTo(3 * GB, -4);
    expect(o.alreadyOverFreeTier).toBe(false);
    expect(o.freeTierExceededAt?.slice(0, 10)).toBe("2027-01-13");
    expect(o.cost.currentMonthlyUsd).toBe(0);
    // 10.7 GB in 30 days at $0.015: 0.7 GB billed.
    expect(o.cost.in30DaysUsd).toBeCloseTo(0.7 * 0.015, 4);
    // 16.7 GB in 90 days (March 21 2027) at the new $0.0185.
    expect(o.cost.in90DaysUsd).toBeCloseTo(6.7 * 0.0185, 4);
    expect(o.cost.at).toEqual([
      { gb: 25, usd: expect.closeTo(15 * 0.0185, 6) },
      { gb: 50, usd: expect.closeTo(40 * 0.0185, 6) },
      { gb: 100, usd: expect.closeTo(90 * 0.0185, 6) },
    ]);
  });

  it("has no date and no projection without enough readings", () => {
    const o = storageOutlook(7.7 * GB, [], NOW);
    expect(o.growthPerDayBytes).toBeNull();
    expect(o.freeTierExceededAt).toBeNull();
    expect(o.cost.in30DaysUsd).toBeNull();
    expect(o.cost.at).toHaveLength(3);
  });

  it("gives no free tier date while a cleanup is shrinking the bucket", () => {
    const o = storageOutlook(5 * GB, readings(7.7 * GB, -0.3 * GB, 8), NOW);
    expect(o.growthPerDayBytes!).toBeLessThan(0);
    expect(o.freeTierExceededAt).toBeNull();
    expect(o.cost.in90DaysBytes).toBe(0);
  });
});

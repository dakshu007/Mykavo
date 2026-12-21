import { describe, expect, it } from "vitest";
import {
  R2_FREE_STORAGE_BYTES,
  forecastCrossing,
  growthPerDay,
  projectBytes,
  r2MonthlyStorageCostUsd,
  r2StoragePricePerGbMonth,
} from "./storage-cost";

const GB = 1_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-21T03:00:00Z");

describe("R2 storage price", () => {
  it("is $0.015 until March 15 2027, then $0.0185", () => {
    expect(r2StoragePricePerGbMonth(NOW)).toBe(0.015);
    expect(r2StoragePricePerGbMonth(new Date("2027-03-14T23:59:59Z"))).toBe(0.015);
    expect(r2StoragePricePerGbMonth(new Date("2027-03-15T00:00:00Z"))).toBe(0.0185);
  });

  it("charges only what is above the free 10 GB", () => {
    expect(R2_FREE_STORAGE_BYTES).toBe(10 * GB);
    expect(r2MonthlyStorageCostUsd(7.7 * GB, NOW)).toBe(0);
    expect(r2MonthlyStorageCostUsd(10 * GB, NOW)).toBe(0);
    expect(r2MonthlyStorageCostUsd(25 * GB, NOW)).toBeCloseTo(0.225, 6);
    expect(r2MonthlyStorageCostUsd(50 * GB, NOW)).toBeCloseTo(0.6, 6);
    expect(r2MonthlyStorageCostUsd(100 * GB, NOW)).toBeCloseTo(1.35, 6);
    expect(r2MonthlyStorageCostUsd(100 * GB, new Date("2027-04-01T00:00:00Z"))).toBeCloseTo(1.665, 6);
    expect(r2MonthlyStorageCostUsd(Number.NaN, NOW)).toBe(0);
  });
});

describe("growthPerDay", () => {
  it("is the slope through the readings in the window", () => {
    const readings = Array.from({ length: 10 }, (_, i) => ({
      at: new Date(NOW.getTime() - (9 - i) * DAY),
      bytes: 5 * GB + i * 0.1 * GB,
    }));
    expect(growthPerDay(readings, NOW)).toBeCloseTo(0.1 * GB, 0);
  });

  it("is negative while a cleanup is shrinking the bucket", () => {
    const readings = [
      { at: new Date(NOW.getTime() - 2 * DAY), bytes: 7.7 * GB },
      { at: new Date(NOW.getTime() - DAY), bytes: 6 * GB },
      { at: NOW, bytes: 4 * GB },
    ];
    expect(growthPerDay(readings, NOW)!).toBeLessThan(0);
  });

  it("needs two readings at least a day apart, inside the window", () => {
    expect(growthPerDay([{ at: NOW, bytes: 1 }], NOW)).toBeNull();
    expect(growthPerDay([{ at: new Date(NOW.getTime() - 3_600_000), bytes: 1 }, { at: NOW, bytes: 2 }], NOW)).toBeNull();
    expect(
      growthPerDay(
        [
          { at: new Date(NOW.getTime() - 40 * DAY), bytes: 1 },
          { at: new Date(NOW.getTime() - 30 * DAY), bytes: 2 },
        ],
        NOW,
      ),
    ).toBeNull();
  });
});

describe("forecast", () => {
  it("finds the day the free tier is exceeded", () => {
    const when = forecastCrossing(7.7 * GB, 0.1 * GB, R2_FREE_STORAGE_BYTES, NOW)!;
    expect(Math.round((when.getTime() - NOW.getTime()) / DAY)).toBe(23);
  });

  it("is now when already over, and never when not growing", () => {
    expect(forecastCrossing(11 * GB, 0.1 * GB, R2_FREE_STORAGE_BYTES, NOW)).toEqual(NOW);
    expect(forecastCrossing(5 * GB, 0, R2_FREE_STORAGE_BYTES, NOW)).toBeNull();
    expect(forecastCrossing(5 * GB, -GB, R2_FREE_STORAGE_BYTES, NOW)).toBeNull();
    expect(forecastCrossing(5 * GB, null, R2_FREE_STORAGE_BYTES, NOW)).toBeNull();
  });

  it("projects bytes ahead without going below zero", () => {
    expect(projectBytes(8 * GB, 0.1 * GB, 30)).toBeCloseTo(11 * GB, 0);
    expect(projectBytes(1 * GB, -0.1 * GB, 90)).toBe(0);
  });
});

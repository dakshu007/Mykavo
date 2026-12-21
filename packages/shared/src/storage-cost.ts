/**
 * What R2 storage costs, how fast it grows, and when the free tier runs out.
 * Pure, so the arithmetic the Storage panel shows is tested.
 *
 * PRICES - read from Cloudflare's own pages on 2026-12-21:
 *   https://developers.cloudflare.com/r2/pricing/
 *   https://developers.cloudflare.com/changelog/post/2026-12-08-r2-pricing-update/
 *
 *   Free each month: 10 GB-month of storage, 1 million Class A operations,
 *   10 million Class B operations. Egress is free. DeleteObject is free.
 *   Standard storage: $0.015 per GB-month, rising to $0.0185 per GB-month.
 *   The new rate applies from January 1, 2027 to subscriptions started on or
 *   after that day, and from March 15, 2027 to pay-as-you-go subscriptions
 *   started before it (MyKavo's). Class A: $4.50 per million. Class B: $0.36
 *   per million.
 *
 * GB here is 10^9 bytes. Cloudflare bills in "GB" without saying which; the
 * decimal reading counts slightly MORE gigabytes than the binary one, so the
 * cost and the "free tier exceeded" date err on the early, expensive side,
 * which is the safe side for a budget.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export const R2_BYTES_PER_GB = 1_000_000_000;
export const R2_FREE_STORAGE_GB = 10;
export const R2_FREE_STORAGE_BYTES = R2_FREE_STORAGE_GB * R2_BYTES_PER_GB;
export const R2_CLASS_A_USD_PER_MILLION = 4.5;
export const R2_CLASS_B_USD_PER_MILLION = 0.36;
export const R2_FREE_CLASS_A_PER_MONTH = 1_000_000;
export const R2_FREE_CLASS_B_PER_MONTH = 10_000_000;
export const R2_PRICING_CHECKED = "2026-12-21";

/** Standard storage price changes, oldest first (existing pay-as-you-go account). */
export const R2_STORAGE_PRICE_SCHEDULE: ReadonlyArray<{ from: Date; usdPerGbMonth: number }> = [
  { from: new Date("2022-09-21T00:00:00Z"), usdPerGbMonth: 0.015 },
  { from: new Date("2027-03-15T00:00:00Z"), usdPerGbMonth: 0.0185 },
];

/** USD per GB-month of Standard storage in force on a day. */
export function r2StoragePricePerGbMonth(at: Date): number {
  let price = R2_STORAGE_PRICE_SCHEDULE[0]!.usdPerGbMonth;
  for (const step of R2_STORAGE_PRICE_SCHEDULE) {
    if (at.getTime() >= step.from.getTime()) price = step.usdPerGbMonth;
  }
  return price;
}

/**
 * Monthly storage bill for holding `bytes` all month: only what is above
 * the free 10 GB-month is charged. Operations are left out on purpose: at
 * MyKavo's volume they sit far inside the free million, and the panel says so.
 */
export function r2MonthlyStorageCostUsd(bytes: number, at: Date): number {
  if (!Number.isFinite(bytes) || bytes <= R2_FREE_STORAGE_BYTES) return 0;
  return ((bytes - R2_FREE_STORAGE_BYTES) / R2_BYTES_PER_GB) * r2StoragePricePerGbMonth(at);
}

export interface BytesReading {
  at: Date;
  bytes: number;
}

/**
 * Growth in bytes per day: the least-squares slope through the readings in
 * the last `windowDays`. A slope rather than last-minus-first so one odd
 * reading (a walk that ran mid-cleanup) does not swing the forecast. Null
 * with fewer than two readings or less than a day between them.
 */
export function growthPerDay(readings: readonly BytesReading[], now: Date, windowDays = 14): number | null {
  const from = now.getTime() - windowDays * DAY_MS;
  const points = readings.filter((r) => r.at.getTime() >= from && Number.isFinite(r.bytes));
  if (points.length < 2) return null;
  const xs = points.map((p) => p.at.getTime() / DAY_MS);
  const span = Math.max(...xs) - Math.min(...xs);
  if (span < 1) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = points.reduce((a, p) => a + p.bytes, 0) / points.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < points.length; i++) {
    num += (xs[i]! - mx) * (points[i]!.bytes - my);
    den += (xs[i]! - mx) ** 2;
  }
  return den === 0 ? null : num / den;
}

/** Bytes after `days` at `perDay`, never below zero. */
export function projectBytes(current: number, perDay: number, days: number): number {
  return Math.max(0, current + perDay * days);
}

/**
 * When storage crosses `threshold`: now if it already has, null if it is not
 * growing (flat or shrinking never gets there).
 */
export function forecastCrossing(current: number, perDay: number | null, threshold: number, now: Date): Date | null {
  if (current >= threshold) return now;
  if (perDay === null || perDay <= 0) return null;
  return new Date(now.getTime() + ((threshold - current) / perDay) * DAY_MS);
}

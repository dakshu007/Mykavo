/**
 * The admin Storage panel's figures, from what the worker recorded: the
 * latest storage audit (app_setting "storage.audit"), the last cleanup
 * ("storage.cleanup") and the daily r2_bytes:total readings (usage_sample).
 *
 * Pure and server-import-free: the reports arrive as JSON from the
 * database, so they are validated here with zod rather than trusted, and
 * the growth, forecast and cost arithmetic is unit-tested.
 */

import { z } from "zod";
import {
  CLEANUP_RULES,
  R2_FREE_STORAGE_BYTES,
  R2_BYTES_PER_GB,
  STORAGE_CATEGORIES,
  forecastCrossing,
  growthPerDay,
  projectBytes,
  r2MonthlyStorageCostUsd,
  r2StoragePricePerGbMonth,
  type BytesReading,
  type StorageAuditReport,
  type StorageCleanupReport,
} from "@mykavo/shared";

const DAY_MS = 24 * 60 * 60 * 1000;

const tally = z.object({ bytes: z.number().nonnegative(), objects: z.number().int().nonnegative() });
const ruleTotals = z.object({ objects: z.number(), bytes: z.number(), rows: z.number() });
const summary = z.object({
  rules: z.record(z.enum(CLEANUP_RULES), ruleTotals),
  objects: z.number(),
  bytes: z.number(),
  deferred: z.number(),
});

export const storageAuditSchema = z.object({
  version: z.literal(1),
  measuredAt: z.string(),
  trigger: z.enum(["nightly", "manual"]),
  complete: z.boolean(),
  durationMs: z.number(),
  listRequests: z.number(),
  breakdown: z.object({
    total: tally,
    categories: z.record(z.enum(STORAGE_CATEGORIES), tally),
    inactive45: tally,
    inactive60: tally,
  }),
  reclaimable: summary,
  pending: z.object({
    workspaces: z.number(),
    objects: z.number(),
    bytes: z.number(),
    waitingForWarning: z.number(),
  }),
}) satisfies z.ZodType<StorageAuditReport>;

const ruleCount = z.object({ objects: z.number(), bytes: z.number() });
export const storageCleanupSchema = z.object({
  version: z.literal(1),
  ranAt: z.string(),
  trigger: z.enum(["nightly", "manual"]),
  dryRun: z.boolean(),
  complete: z.boolean(),
  durationMs: z.number(),
  planned: summary,
  result: z
    .object({
      deleted: z.number(),
      bytesDeleted: z.number(),
      skippedReferenced: z.number(),
      skippedWorkspace: z.number(),
      failed: z.number(),
      releasedSnapshots: z.number(),
      clearedWorkspaces: z.number(),
      byRule: z.record(z.enum(CLEANUP_RULES), ruleCount),
    })
    .nullable(),
}) satisfies z.ZodType<StorageCleanupReport>;

export const storageRequestSchema = z.object({
  mode: z.enum(["measure", "cleanup"]),
  requestedAt: z.string(),
  requestedBy: z.string(),
});
export type StorageRequest = z.infer<typeof storageRequestSchema>;

/** Parses a stored report, or null when it is missing or not the shape this code knows. */
export function parseStored<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export interface StorageCost {
  /** USD per GB-month in force now, and from the next price change. */
  pricePerGbNow: number;
  currentMonthlyUsd: number;
  in30DaysBytes: number | null;
  in30DaysUsd: number | null;
  in90DaysBytes: number | null;
  in90DaysUsd: number | null;
  /** Monthly cost at fixed sizes, at the price in force in 90 days (the higher one once it applies). */
  at: { gb: number; usd: number }[];
}

export interface StorageOutlook {
  growthPerDayBytes: number | null;
  growthPerMonthBytes: number | null;
  /** When the free 10 GB is exceeded at the current growth; null if it is not growing. */
  freeTierExceededAt: string | null;
  alreadyOverFreeTier: boolean;
  cost: StorageCost;
}

/**
 * Growth from the daily readings (least-squares over the last 14 days),
 * the free-tier forecast, and the bill now, in 30 and 90 days, and at 25,
 * 50 and 100 GB. Projections use the price in force on the day projected.
 */
export function storageOutlook(currentBytes: number, readings: readonly BytesReading[], now: Date): StorageOutlook {
  const perDay = growthPerDay(readings, now);
  const crossing = forecastCrossing(currentBytes, perDay, R2_FREE_STORAGE_BYTES, now);
  const in30 = perDay === null ? null : projectBytes(currentBytes, perDay, 30);
  const in90 = perDay === null ? null : projectBytes(currentBytes, perDay, 90);
  const day30 = new Date(now.getTime() + 30 * DAY_MS);
  const day90 = new Date(now.getTime() + 90 * DAY_MS);
  return {
    growthPerDayBytes: perDay,
    growthPerMonthBytes: perDay === null ? null : perDay * 30,
    freeTierExceededAt: crossing ? crossing.toISOString() : null,
    alreadyOverFreeTier: currentBytes >= R2_FREE_STORAGE_BYTES,
    cost: {
      pricePerGbNow: r2StoragePricePerGbMonth(now),
      currentMonthlyUsd: r2MonthlyStorageCostUsd(currentBytes, now),
      in30DaysBytes: in30,
      in30DaysUsd: in30 === null ? null : r2MonthlyStorageCostUsd(in30, day30),
      in90DaysBytes: in90,
      in90DaysUsd: in90 === null ? null : r2MonthlyStorageCostUsd(in90, day90),
      at: [25, 50, 100].map((gb) => ({ gb, usd: r2MonthlyStorageCostUsd(gb * R2_BYTES_PER_GB, day90) })),
    },
  };
}

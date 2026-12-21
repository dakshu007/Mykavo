/**
 * Loads the admin Storage panel: the worker's latest storage audit and
 * cleanup, the daily totals for growth, and (only when no audit exists yet)
 * a live, page-capped walk of the bucket as a fallback.
 *
 * Cheap on purpose: three app_setting rows and one usage_sample query. The
 * full bucket walk is the worker's job, at night or on the admin's button.
 */

import { prisma } from "@mykavo/database";
import {
  R2_TOTAL_BYTES_METRIC,
  STORAGE_AUDIT_SETTING,
  STORAGE_CLEANUP_SETTING,
  STORAGE_REQUEST_SETTING,
  type StorageAuditReport,
  type StorageCleanupReport,
} from "@mykavo/shared";
// The /storage SUBPATH, not the package index (see collect.ts).
import { getDefaultStorage } from "@mykavo/scanner/storage";
import {
  parseStored,
  storageAuditSchema,
  storageCleanupSchema,
  storageOutlook,
  storageRequestSchema,
  type StorageOutlook,
  type StorageRequest,
} from "./storage-view";

const HISTORY_DAYS = 120;
const LOCK_KEY = "storage.lock";

export interface StoragePanelData {
  generatedAt: string;
  audit: StorageAuditReport | null;
  cleanup: StorageCleanupReport | null;
  request: StorageRequest | null;
  /** A storage run holds the worker's lease right now. */
  running: boolean;
  /** Only when there is no audit yet: a live walk, capped, so possibly a floor. */
  live: { bytes: number; objects: number; truncated: boolean } | null;
  liveError: string | null;
  history: { at: string; bytes: number }[];
  outlook: StorageOutlook | null;
}

async function liveWalk(): Promise<{ bytes: number; objects: number; truncated: boolean }> {
  const storage = getDefaultStorage();
  if (typeof storage.usage !== "function") {
    throw new Error(`The configured artifact store (${process.env.ARTIFACT_STORE ?? "local disk"}) does not report storage usage.`);
  }
  return storage.usage({ maxPages: 20 });
}

export async function loadStoragePanel(now: Date = new Date()): Promise<StoragePanelData> {
  const [settings, samples] = await Promise.all([
    prisma.appSetting.findMany({
      where: { key: { in: [STORAGE_AUDIT_SETTING, STORAGE_CLEANUP_SETTING, STORAGE_REQUEST_SETTING, LOCK_KEY] } },
      select: { key: true, value: true },
    }),
    prisma.usageSample.findMany({
      where: { metric: R2_TOTAL_BYTES_METRIC, sampledAt: { gte: new Date(now.getTime() - HISTORY_DAYS * 86_400_000) } },
      orderBy: { sampledAt: "asc" },
      select: { value: true, sampledAt: true },
    }),
  ]);
  const value = (key: string) => settings.find((s) => s.key === key)?.value;
  const audit = parseStored(storageAuditSchema, value(STORAGE_AUDIT_SETTING));
  const cleanup = parseStored(storageCleanupSchema, value(STORAGE_CLEANUP_SETTING));
  const request = parseStored(storageRequestSchema, value(STORAGE_REQUEST_SETTING));
  const lock = value(LOCK_KEY) as { until?: unknown } | undefined;
  const running = typeof lock?.until === "string" && Date.parse(lock.until) > now.getTime();

  let live: StoragePanelData["live"] = null;
  let liveError: string | null = null;
  if (!audit) {
    try {
      live = await liveWalk();
    } catch (err) {
      liveError = err instanceof Error ? err.message : String(err);
    }
  }

  const history = samples.map((s) => ({ at: s.sampledAt.toISOString(), bytes: s.value }));
  const current = audit?.complete ? audit.breakdown.total.bytes : (history.at(-1)?.bytes ?? live?.bytes ?? null);
  const outlook =
    current === null
      ? null
      : storageOutlook(
          current,
          samples.map((s) => ({ at: s.sampledAt, bytes: s.value })),
          now,
        );

  return { generatedAt: now.toISOString(), audit, cleanup, request, running, live, liveError, history, outlook };
}

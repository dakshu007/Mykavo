/**
 * Websites MyKavo pauses by itself, and resumes by the same rule:
 *
 * - DORMANT: a Free workspace nobody has opened for 30 days. Scanning sites
 *   nobody looks at costs server time and email for nothing; the first visit
 *   back resumes them (see the dashboard layout).
 * - OVER_LIMIT: a trial ended with more websites than Free allows. Upgrading
 *   resumes them.
 *
 * A website the owner paused has no row in website_auto_pause, so it is never
 * resumed by these rules.
 *
 * Two more values live in the same `reason` column, for the storage rule
 * that clears an inactive Free workspace's screenshots at 60 days
 * (apps/worker/src/storage-audit.ts). Both stay internal: autoPauseReasons
 * reports them as DORMANT or not at all, so the web app and the Android app
 * keep seeing the two reasons they know.
 *
 * - DORMANT_CLEARED: a DORMANT pause whose screenshots were cleared. Resuming
 *   it turns the row into REBASELINE instead of deleting it.
 * - REBASELINE: the website is monitoring again but needs a fresh baseline
 *   (its baseline screenshots are gone). The scheduler makes its next scan a
 *   BASELINE scan, and the row is removed when that scan finishes. While it
 *   exists the dashboard says why the baseline is being retaken.
 */

import type { PrismaClient, Prisma, WebsiteStatus } from "@prisma/client";
import { isMissingTableError } from "./automations";

type Db = PrismaClient | Prisma.TransactionClient;

export type AutoPauseReason = "DORMANT" | "OVER_LIMIT";

/** Stored reasons, including the two internal ones described above. */
export const DORMANT_CLEARED = "DORMANT_CLEARED";
export const REBASELINE = "REBASELINE";

// The day counts (DORMANT_AFTER_DAYS and the rest) live in @mykavo/shared
// storage-retention.ts, with the storage rules that depend on them.

/** The status a website returns to when resumed: monitoring if it has a baseline. */
export async function resumeStatusFor(db: Db, websiteId: string): Promise<"ACTIVE" | "PENDING"> {
  const baseline = await db.baseline.findFirst({
    where: { websiteId, status: "ACTIVE" },
    select: { id: true },
  });
  return baseline ? "ACTIVE" : "PENDING";
}

/**
 * The statuses each rule pauses from. DORMANT stops scanning, so only sites
 * being scanned (ACTIVE or ERROR) are paused. OVER_LIMIT is about how many
 * websites the plan covers, so a site still being set up (PENDING,
 * DISCOVERING, BASELINING) is paused too: otherwise it would start
 * monitoring as soon as its baseline finishes. Resuming such a site brings
 * it back as PENDING until it has a baseline (resumeStatusFor).
 */
const AUTO_PAUSABLE_STATUSES: Record<AutoPauseReason, readonly WebsiteStatus[]> = {
  DORMANT: ["ACTIVE", "ERROR"],
  OVER_LIMIT: ["ACTIVE", "ERROR", "PENDING", "DISCOVERING", "BASELINING"],
};

/**
 * Pauses websites and records why. Only websites in one of the reason's
 * AUTO_PAUSABLE_STATUSES are paused (never one already paused, so an owner's
 * own pause is not turned into MyKavo's); returns those that were.
 */
export async function autoPauseWebsites(
  db: Db,
  websites: { id: string; workspaceId: string }[],
  reason: AutoPauseReason,
  now: Date = new Date(),
): Promise<string[]> {
  const paused: string[] = [];
  for (const w of websites) {
    const res = await db.website.updateMany({
      where: { id: w.id, status: { in: [...AUTO_PAUSABLE_STATUSES[reason]] } },
      data: { status: "PAUSED" },
    });
    if (res.count !== 1) continue;
    // A site whose screenshots were cleared and that is paused for inactivity
    // again before its fresh baseline was taken still needs that baseline.
    const prior = await db.websiteAutoPause.findUnique({ where: { websiteId: w.id }, select: { reason: true } });
    const stored =
      reason === "DORMANT" && (prior?.reason === DORMANT_CLEARED || prior?.reason === REBASELINE) ? DORMANT_CLEARED : reason;
    await db.websiteAutoPause.upsert({
      where: { websiteId: w.id },
      create: { websiteId: w.id, workspaceId: w.workspaceId, reason: stored, pausedAt: now },
      update: { reason: stored, pausedAt: now, notifiedAt: null },
    });
    paused.push(w.id);
  }
  return paused;
}

/**
 * Resumes a workspace's auto-paused websites for the given reasons, scanning
 * them again soon. Websites the owner paused in the meantime stay paused.
 * Missing table (migration not applied): nothing to resume.
 *
 * DORMANT includes DORMANT_CLEARED. A resumed cleared website keeps a
 * REBASELINE row (and comes back with `rebaseline: true`) so its next scan
 * retakes the baseline its cleared screenshots belonged to.
 */
export async function resumeAutoPaused(
  db: Db,
  workspaceId: string,
  reasons: AutoPauseReason[],
  options: { now?: Date; limit?: number } = {},
): Promise<{ id: string; name: string; rebaseline: boolean }[]> {
  const now = options.now ?? new Date();
  const stored: string[] = reasons.includes("DORMANT") ? [...reasons, DORMANT_CLEARED] : [...reasons];
  let rows: { websiteId: string; reason: string }[];
  try {
    rows = await db.websiteAutoPause.findMany({
      where: { workspaceId, reason: { in: stored } },
      orderBy: { pausedAt: "asc" },
      take: options.limit,
      select: { websiteId: true, reason: true },
    });
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
  const resumed: { id: string; name: string; rebaseline: boolean }[] = [];
  for (const row of rows) {
    const website = await db.website.findUnique({
      where: { id: row.websiteId },
      select: { id: true, name: true, status: true },
    });
    const cleared = row.reason === DORMANT_CLEARED;
    if (website && website.status === "PAUSED") {
      await db.website.update({
        where: { id: website.id },
        data: { status: await resumeStatusFor(db, website.id), nextScanAt: now },
      });
      resumed.push({ id: website.id, name: website.name, rebaseline: cleared });
      if (cleared) {
        await db.websiteAutoPause.update({
          where: { websiteId: row.websiteId },
          data: { reason: REBASELINE, pausedAt: now, notifiedAt: null },
        });
        continue;
      }
    }
    await db.websiteAutoPause.delete({ where: { websiteId: row.websiteId } }).catch(() => undefined);
  }
  return resumed;
}

/**
 * Marks a workspace's dormant pauses as cleared (its screenshots are gone),
 * so the first visit back retakes the baseline. Returns rows changed.
 */
export async function markDormantCleared(db: Db, workspaceId: string): Promise<number> {
  const res = await db.websiteAutoPause.updateMany({
    where: { workspaceId, reason: "DORMANT" },
    data: { reason: DORMANT_CLEARED },
  });
  return res.count;
}

/** True when the website's next scan must retake its baseline (REBASELINE row). */
export async function needsRebaseline(db: Db, websiteId: string): Promise<boolean> {
  try {
    const row = await db.websiteAutoPause.findUnique({ where: { websiteId }, select: { reason: true } });
    return row?.reason === REBASELINE;
  } catch (err) {
    if (isMissingTableError(err)) return false;
    throw err;
  }
}

/** The fresh baseline was taken: forget the request. */
export async function clearRebaseline(db: Db, websiteId: string): Promise<void> {
  await db.websiteAutoPause.deleteMany({ where: { websiteId, reason: REBASELINE } });
}

/** Names of a workspace's websites waiting for that fresh baseline, for the dashboard notice. */
export async function rebaselinePending(db: Db, workspaceId: string): Promise<string[]> {
  try {
    const rows = await db.websiteAutoPause.findMany({
      where: { workspaceId, reason: REBASELINE },
      select: { websiteId: true },
    });
    if (rows.length === 0) return [];
    const sites = await db.website.findMany({
      where: { id: { in: rows.map((r) => r.websiteId) } },
      select: { name: true },
      orderBy: { name: "asc" },
    });
    return sites.map((w) => w.name);
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}

/**
 * Everything the dashboard does for someone coming back after a long break:
 * resume the websites paused for inactivity, and name those waiting for a new
 * baseline. For nearly every visit there is nothing to do, so one lookup
 * decides that before any of the work.
 */
export async function returningWorkspace(db: Db, workspaceId: string): Promise<{ rebaselining: string[] }> {
  let reasons: string[];
  try {
    const rows = await db.websiteAutoPause.findMany({ where: { workspaceId }, select: { reason: true } });
    reasons = rows.map((r) => r.reason);
  } catch (err) {
    if (isMissingTableError(err)) return { rebaselining: [] };
    throw err;
  }
  const dormant = reasons.includes("DORMANT") || reasons.includes(DORMANT_CLEARED);
  if (dormant) await resumeAutoPaused(db, workspaceId, ["DORMANT"]).catch(() => []);
  if (!dormant && !reasons.includes(REBASELINE)) return { rebaselining: [] };
  return { rebaselining: await rebaselinePending(db, workspaceId) };
}

/** Why each of these websites was auto-paused (absent: not auto-paused). */
export async function autoPauseReasons(db: Db, websiteIds: string[]): Promise<Map<string, AutoPauseReason>> {
  if (websiteIds.length === 0) return new Map();
  try {
    const rows = await db.websiteAutoPause.findMany({
      where: { websiteId: { in: websiteIds } },
      select: { websiteId: true, reason: true },
    });
    const out = new Map<string, AutoPauseReason>();
    for (const r of rows) {
      // REBASELINE is not a pause; DORMANT_CLEARED is a dormant pause.
      if (r.reason === "OVER_LIMIT") out.set(r.websiteId, "OVER_LIMIT");
      else if (r.reason === "DORMANT" || r.reason === DORMANT_CLEARED) out.set(r.websiteId, "DORMANT");
    }
    return out;
  } catch (err) {
    if (isMissingTableError(err)) return new Map();
    throw err;
  }
}

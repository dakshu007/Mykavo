/**
 * The database side of the R2 storage audit and cleanup (the rules and the
 * plan are in @mykavo/shared storage-retention.ts; the worker job that walks
 * the bucket is apps/worker/src/storage-audit.ts).
 *
 * Reads are written as narrow raw queries on purpose: they run nightly over
 * every snapshot and change event, and pulling whole rows (change event
 * metadata, snapshot JSON) through Prisma would spend Supabase egress on
 * columns nobody reads. Each returns keys and ids only.
 *
 * SAFETY. Nothing here deletes an object. The functions that change rows
 * (releaseSnapshotArtifacts, clearWorkspaceHistory) only ever touch
 * snapshots that are not an ACTIVE baseline's, or null a screenshot pointer
 * the caller is about to release; `stillReferencedKeys` is what the worker
 * asks immediately before each delete batch.
 */

import { Prisma, type PrismaClient } from "@prisma/client";
import { deleteExpiredChangeEvents, deleteSnapshots, findExpiredSnapshots } from "./retention";
import { deleteExpiredHealthChecks } from "./health";
import { markDormantCleared } from "./auto-pause";
import { getWorkspaceEntitlement } from "./subscription";
import { isMissingTableError } from "./automations";

type Db = PrismaClient;

export type ScreenshotReference = "active_baseline" | "superseded_baseline" | "history";

export interface StorageReferenceFacts {
  workspaceIds: Set<string>;
  screenshotRefs: Map<string, ScreenshotReference>;
  /** Snapshot rows per screenshot key. */
  screenshotRefCounts: Map<string, number>;
  diffKeys: Set<string>;
  /** `${scanId}/${monitoredPageId}` of snapshots whose links file exists. */
  historyRefs: Set<string>;
}

const RANK: Record<ScreenshotReference, number> = { active_baseline: 3, superseded_baseline: 2, history: 1 };

/** Everything the bucket classification needs from the database, in five small queries. */
export async function loadStorageReferences(db: Db): Promise<StorageReferenceFacts> {
  const [workspaces, counts, baselineShots, diffs, history] = await Promise.all([
    db.workspace.findMany({ select: { id: true } }),
    db.$queryRaw<{ key: string; n: number }[]>`
      SELECT "screenshotStorageKey" AS key, count(*)::int AS n
      FROM page_snapshot
      WHERE "screenshotStorageKey" IS NOT NULL
      GROUP BY 1`,
    db.$queryRaw<{ key: string; status: string }[]>`
      SELECT s."screenshotStorageKey" AS key, b.status::text AS status
      FROM baseline b
      JOIN page_snapshot s ON s.id = b."pageSnapshotId"
      WHERE s."screenshotStorageKey" IS NOT NULL`,
    db.$queryRaw<{ key: string }[]>`
      SELECT DISTINCT metadata->>'diffStorageKey' AS key
      FROM change_event
      WHERE metadata->>'diffStorageKey' IS NOT NULL`,
    db.$queryRaw<{ scanId: string; monitoredPageId: string }[]>`
      SELECT "scanId", "monitoredPageId"
      FROM page_snapshot
      WHERE "linkCount" IS NOT NULL`,
  ]);

  const screenshotRefs = new Map<string, ScreenshotReference>();
  const screenshotRefCounts = new Map<string, number>();
  for (const row of counts) {
    screenshotRefs.set(row.key, "history");
    screenshotRefCounts.set(row.key, Number(row.n));
  }
  for (const row of baselineShots) {
    const ref: ScreenshotReference = row.status === "ACTIVE" ? "active_baseline" : "superseded_baseline";
    const prev = screenshotRefs.get(row.key);
    if (!prev || RANK[ref] > RANK[prev]) screenshotRefs.set(row.key, ref);
  }
  return {
    workspaceIds: new Set(workspaces.map((w) => w.id)),
    screenshotRefs,
    screenshotRefCounts,
    diffKeys: new Set(diffs.map((d) => d.key)),
    historyRefs: new Set(history.map((h) => `${h.scanId}/${h.monitoredPageId}`)),
  };
}

/** Every baseline row, small: one per approved version of each page. */
export async function loadBaselineRefs(db: Db) {
  return db.baseline.findMany({
    select: { id: true, monitoredPageId: true, pageSnapshotId: true, version: true, status: true },
  });
}

export interface ReleaseDetail {
  snapshotId: string;
  workspaceId: string;
  scanId: string;
  monitoredPageId: string;
  screenshotKey: string | null;
  hasHistoryFile: boolean;
}

/** Snapshot details for the superseded baselines chosen for release. */
export async function loadReleaseDetails(db: Db, snapshotIds: readonly string[]): Promise<ReleaseDetail[]> {
  if (snapshotIds.length === 0) return [];
  const rows = await db.pageSnapshot.findMany({
    where: { id: { in: [...snapshotIds] } },
    select: { id: true, websiteId: true, scanId: true, monitoredPageId: true, screenshotStorageKey: true, linkCount: true },
  });
  const sites = await db.website.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.websiteId))] } },
    select: { id: true, workspaceId: true },
  });
  const workspaceOf = new Map(sites.map((s) => [s.id, s.workspaceId]));
  return rows.flatMap((r) => {
    const workspaceId = workspaceOf.get(r.websiteId);
    if (!workspaceId) return [];
    return [
      {
        snapshotId: r.id,
        workspaceId,
        scanId: r.scanId,
        monitoredPageId: r.monitoredPageId,
        screenshotKey: r.screenshotStorageKey,
        hasHistoryFile: r.linkCount !== null,
      },
    ];
  });
}

/**
 * Rule a, the row side: forget the released snapshots' screenshots (and
 * links files), and take their diff off the change events that showed it.
 * The rows and the baselines stay, so baseline history is intact; the
 * change page then says the image is no longer stored instead of showing a
 * broken one (metadata.diffReleased).
 *
 * Never touches an ACTIVE baseline's snapshot, whatever the caller passes.
 */
export async function releaseSnapshotArtifacts(
  db: Db,
  releases: readonly { snapshotId: string; diffKey: string; hasHistoryFile: boolean }[],
): Promise<number> {
  if (releases.length === 0) return 0;
  const active = await db.baseline.findMany({
    where: { status: "ACTIVE", pageSnapshotId: { in: releases.map((r) => r.snapshotId) } },
    select: { pageSnapshotId: true },
  });
  const protectedIds = new Set(active.map((a) => a.pageSnapshotId));
  const safe = releases.filter((r) => !protectedIds.has(r.snapshotId));
  if (safe.length === 0) return 0;

  const res = await db.pageSnapshot.updateMany({
    where: { id: { in: safe.map((r) => r.snapshotId) } },
    data: { screenshotStorageKey: null },
  });
  const withHistory = safe.filter((r) => r.hasHistoryFile).map((r) => r.snapshotId);
  if (withHistory.length > 0) {
    // Null means "read the PageLink rows", which these snapshots do not have:
    // a superseded baseline is never compared again, so an empty list is
    // the honest answer once its file is gone.
    await db.pageSnapshot.updateMany({ where: { id: { in: withHistory } }, data: { linkCount: null, scriptCount: null } });
  }
  await stripDiffKeys(db, safe.map((r) => r.diffKey));
  return res.count;
}

/** Removes diffStorageKey from the change events that name these keys. */
async function stripDiffKeys(db: Db, keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  await db.$executeRaw`
    UPDATE change_event
    SET metadata = (metadata - 'diffStorageKey') || '{"diffReleased": true}'::jsonb,
        "updatedAt" = now()
    WHERE metadata->>'diffStorageKey' IN (${Prisma.join([...keys])})`;
}

/** Latest sign of life from any member: app or plugin activity, or a session in use. */
export async function workspaceLastActiveAt(db: Db, workspaceId: string): Promise<Date | null> {
  const members = await db.workspaceMember.findMany({ where: { workspaceId }, select: { userId: true } });
  const userIds = members.map((m) => m.userId);
  if (userIds.length === 0) return null;
  const [activity, session] = await Promise.all([
    db.userActivityDay
      .aggregate({ where: { userId: { in: userIds } }, _max: { lastAt: true } })
      .catch((err: unknown) => {
        if (isMissingTableError(err)) return { _max: { lastAt: null } };
        throw err;
      }),
    db.session.aggregate({ where: { userId: { in: userIds } }, _max: { updatedAt: true } }),
  ]);
  const times = [activity._max.lastAt, session._max.updatedAt].filter((t): t is Date => t instanceof Date);
  return times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;
}

export interface InactiveFreeWorkspace {
  workspaceId: string;
  createdAt: Date;
  lastActiveAt: Date | null;
}

/**
 * Free workspaces (no paid plan, no running trial, not an admin's) with at
 * least one website and older than `minAgeDays`, with when somebody last
 * opened them. The caller turns that into days and stages. Bounded: a few
 * hundred workspaces at most, one entitlement and one activity lookup each.
 */
export async function inactiveFreeCandidates(
  db: Db,
  now: Date,
  minAgeDays: number,
  limit = 2_000,
): Promise<InactiveFreeWorkspace[]> {
  const cutoff = new Date(now.getTime() - minAgeDays * 24 * 60 * 60 * 1000);
  const workspaces = await db.workspace.findMany({
    where: { createdAt: { lt: cutoff }, websites: { some: {} } },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  const out: InactiveFreeWorkspace[] = [];
  for (const ws of workspaces) {
    const ent = await getWorkspaceEntitlement(db, ws.id);
    if (ent && ent.planId !== "free") continue;
    const lastActiveAt = await workspaceLastActiveAt(db, ws.id);
    if (lastActiveAt && lastActiveAt > cutoff) continue;
    out.push({ workspaceId: ws.id, createdAt: ws.createdAt, lastActiveAt });
  }
  return out;
}

export interface WorkspaceClearFacts {
  /** A scan is queued or running: never clear under it. */
  busy: boolean;
  /** Links files of ACTIVE baselines (scanId/monitoredPageId), kept. */
  keepHistory: { scanId: string; monitoredPageId: string }[];
  /** Snapshots holding a screenshot, or not a baseline at all (history to trim). */
  rowsToChange: number;
}

export async function workspaceClearFacts(db: Db, workspaceId: string): Promise<WorkspaceClearFacts> {
  const sites = await db.website.findMany({ where: { workspaceId }, select: { id: true } });
  const websiteIds = sites.map((s) => s.id);
  if (websiteIds.length === 0) return { busy: false, keepHistory: [], rowsToChange: 0 };
  const [running, active, rowsToChange] = await Promise.all([
    db.scan.count({ where: { websiteId: { in: websiteIds }, status: { in: ["QUEUED", "RUNNING"] } } }),
    db.baseline.findMany({
      where: { websiteId: { in: websiteIds }, status: "ACTIVE", pageSnapshot: { linkCount: { not: null } } },
      select: { pageSnapshot: { select: { scanId: true, monitoredPageId: true } } },
    }),
    db.pageSnapshot.count({
      where: {
        websiteId: { in: websiteIds },
        OR: [{ screenshotStorageKey: { not: null } }, { baselines: { none: {} } }],
      },
    }),
  ]);
  return { busy: running > 0, keepHistory: active.map((a) => a.pageSnapshot), rowsToChange };
}

/**
 * Rule c, the row side, for one inactive Free workspace:
 *   - history trimmed to the baseline rows: change events, health checks and
 *     every snapshot that is not a baseline's are deleted (the same trim a
 *     90 day dormant pause always did, just sooner);
 *   - every remaining snapshot forgets its screenshot;
 *   - superseded baselines forget their links file (it is deleted);
 *   - its dormant pauses become DORMANT_CLEARED, so the first visit back
 *     retakes the baseline.
 * Websites, pages, baselines, users and the workspace itself are kept.
 */
export async function clearWorkspaceHistory(
  db: Db,
  workspaceId: string,
  now: Date,
): Promise<{ snapshotsDeleted: number; changeEventsDeleted: number; screenshotsReleased: number }> {
  const sites = await db.website.findMany({ where: { workspaceId }, select: { id: true } });
  let snapshotsDeleted = 0;
  let changeEventsDeleted = 0;
  for (const site of sites) {
    changeEventsDeleted += await deleteExpiredChangeEvents(db, { websiteId: site.id, cutoff: now });
    await deleteExpiredHealthChecks(db, { websiteId: site.id, cutoff: now });
    for (;;) {
      const expired = await findExpiredSnapshots(db, { websiteId: site.id, cutoff: now, limit: 500 });
      if (expired.length === 0) break;
      const deleted = await deleteSnapshots(
        db,
        expired.map((e) => e.id),
      );
      snapshotsDeleted += deleted;
      if (deleted === 0 || expired.length < 500) break;
    }
  }
  const websiteIds = sites.map((s) => s.id);
  const released = await db.pageSnapshot.updateMany({
    where: { websiteId: { in: websiteIds }, screenshotStorageKey: { not: null } },
    data: { screenshotStorageKey: null },
  });
  await db.pageSnapshot.updateMany({
    where: {
      websiteId: { in: websiteIds },
      linkCount: { not: null },
      baselines: { none: { status: "ACTIVE" } },
    },
    data: { linkCount: null, scriptCount: null },
  });
  try {
    await markDormantCleared(db, workspaceId);
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }
  return { snapshotsDeleted, changeEventsDeleted, screenshotsReleased: released.count };
}

/**
 * Of the given keys, those a row still points at RIGHT NOW. The worker asks
 * this immediately before each batch of deletes, so a screenshot a scan
 * wrote a row for a second ago, or a baseline restored meanwhile, is kept.
 */
export async function stillReferencedKeys(
  db: Db,
  input: {
    screenshotKeys: readonly string[];
    diffKeys: readonly string[];
    history: readonly { key: string; scanId: string; monitoredPageId: string }[];
  },
): Promise<Set<string>> {
  const out = new Set<string>();
  if (input.screenshotKeys.length > 0) {
    const rows = await db.pageSnapshot.findMany({
      where: { screenshotStorageKey: { in: [...input.screenshotKeys] } },
      select: { screenshotStorageKey: true },
      distinct: ["screenshotStorageKey"],
    });
    for (const r of rows) if (r.screenshotStorageKey) out.add(r.screenshotStorageKey);
  }
  if (input.diffKeys.length > 0) {
    const rows = await db.$queryRaw<{ key: string }[]>`
      SELECT DISTINCT metadata->>'diffStorageKey' AS key
      FROM change_event
      WHERE metadata->>'diffStorageKey' IN (${Prisma.join([...input.diffKeys])})`;
    for (const r of rows) out.add(r.key);
  }
  if (input.history.length > 0) {
    const rows = await db.pageSnapshot.findMany({
      where: { scanId: { in: [...new Set(input.history.map((h) => h.scanId))] }, linkCount: { not: null } },
      select: { scanId: true, monitoredPageId: true },
    });
    const live = new Set(rows.map((r) => `${r.scanId}/${r.monitoredPageId}`));
    for (const h of input.history) if (live.has(`${h.scanId}/${h.monitoredPageId}`)) out.add(h.key);
  }
  return out;
}

/**
 * When an automation email (by its send-log key) last went to this
 * workspace after `since`, or null. Used for "the inactive-account warning
 * was sent during this stretch of inactivity, and when".
 */
export async function automationSentSince(db: Db, workspaceId: string, key: string, since: Date): Promise<Date | null> {
  try {
    const row = await db.notification.findFirst({
      where: {
        workspaceId,
        channelType: "EMAIL",
        status: "SENT",
        sentAt: { gt: since },
        automationSend: { is: { automationKey: key, isTest: false } },
      },
      orderBy: { sentAt: "desc" },
      select: { sentAt: true },
    });
    return row?.sentAt ?? null;
  } catch (err) {
    if (isMissingTableError(err)) return null;
    throw err;
  }
}

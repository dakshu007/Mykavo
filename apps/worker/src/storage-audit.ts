/**
 * R2 storage audit and cleanup.
 *
 * MEASURE walks the WHOLE bucket (one list request per 1,000 objects, time
 * bounded and resumable), puts every object in one category (@mykavo/shared
 * storage-retention.ts), stores the totals once a day as usage_sample
 * metrics (r2_bytes:<category>, r2_objects:<category>, r2_bytes:total), and
 * records a dry run of the next cleanup for the admin Storage panel. The
 * admin's "Preview cleanup" button is a measure run.
 *
 * CLEANUP walks the bucket, builds the same plan and carries it out:
 *   a. old superseded baselines release their screenshots (rows kept);
 *   b. orphans (nothing references them, 48h+ old) are deleted;
 *   c. inactive Free workspaces past 60 days, warned 7+ days ago, lose every
 *      screenshot, diff and links file except their active baselines' links;
 *   d. database dumps beyond the R2 window are deleted.
 * At most STORAGE_CLEANUP_MAX_DELETES (5,000) objects per run, and every
 * batch is re-checked against the database right before it is deleted.
 *
 * Both run nightly from the retention sweep (cleanup, then measure, so the
 * panel shows what is left) and on demand from the STORAGE_AUDIT queue. A
 * lease in app_setting keeps two runs from overlapping.
 *
 * Kill switches: STORAGE_CLEANUP_DRY_RUN=1 makes every cleanup a report
 * only; STORAGE_CLEANUP_MAX_DELETES lowers the cap.
 */

import { randomUUID } from "node:crypto";
import {
  clearWorkspaceHistory,
  getWorkspaceEntitlement,
  inactiveFreeCandidates,
  loadBaselineRefs,
  loadReleaseDetails,
  loadStorageReferences,
  prisma,
  releaseSnapshotArtifacts,
  stillReferencedKeys,
  workspaceClearFacts,
  workspaceLastActiveAt,
  type Prisma,
  type StorageReferenceFacts,
} from "@mykavo/database";
import { getDefaultStorage, type ArtifactStorage, type ListedObject } from "@mykavo/scanner";
import {
  CLEANUP_RULES,
  DEFAULT_CLEANUP_MAX_DELETES,
  INACTIVE_CLEAR_DAYS,
  INACTIVE_PENDING_DAYS,
  STORAGE_AUDIT_SETTING,
  STORAGE_CATEGORIES,
  STORAGE_CLEANUP_SETTING,
  clearAllowed,
  daysInactive,
  diffKey,
  executeStorageCleanup,
  parseStorageKey,
  planStorageCleanup,
  planSummary,
  r2BackupRetentionFromEnv,
  r2BytesMetric,
  r2ObjectsMetric,
  scanHistoryKey,
  storageKeyWorkspace,
  summarizeStorage,
  supersededBaselinesToRelease,
  type CleanupPlan,
  type CleanupPorts,
  type CleanupResult,
  type PendingInactive,
  type StorageAuditReport,
  type StorageBreakdown,
  type StorageCleanupReport,
  type WorkspaceClear,
} from "@mykavo/shared";
import { loadAutomations, type Automations } from "./automation-settings";
import { logger } from "./logger";
import { warnedSince, warningRecipient } from "./storage-warning-email";

const DAY_MS = 24 * 60 * 60 * 1000;
const LOCK_KEY = "storage.lock";
const WALK_STATE_KEY = "storage.walk";
/**
 * Longer than any run (two walks of at most STORAGE_AUDIT_MAX_MINUTES plus
 * the deletes), so a crashed worker cannot hold it forever.
 */
const LOCK_TTL_MS = 90 * 60 * 1000;
/** Readings kept for the growth chart and forecast. */
const KEEP_SAMPLE_DAYS = 400;
/** A resumable walk older than this starts over: the bucket has moved on. */
const RESUME_MAX_AGE_MS = 2 * DAY_MS;

function envNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

const maxDeletes = () => envNumber("STORAGE_CLEANUP_MAX_DELETES", DEFAULT_CLEANUP_MAX_DELETES, 0, 100_000);
const walkBudgetMs = () => envNumber("STORAGE_AUDIT_MAX_MINUTES", 10, 1, 30) * 60 * 1000;
const dryRunForced = () => process.env.STORAGE_CLEANUP_DRY_RUN === "1";

/** Set once the owner runs a real cleanup from the dashboard; arms nightly deletes. */
const STORAGE_CLEANUP_ARMED_SETTING = "storage_cleanup_armed";
/** Objects held in memory by one walk (~100 bytes each). */
const MAX_WALK_OBJECTS = 1_000_000;

// ------------------------------------------------------------------ lease

/** True when this run holds the storage lease. Atomic: an INSERT, or an UPDATE of an expired lease. */
async function acquireLease(token: string, now: Date): Promise<boolean> {
  const until = new Date(now.getTime() + LOCK_TTL_MS).toISOString();
  const value = JSON.stringify({ token, until });
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO app_setting (key, value, "updatedAt")
    VALUES (${LOCK_KEY}, ${value}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()
    WHERE (app_setting.value->>'until')::timestamptz < now()
    RETURNING key`;
  return rows.length === 1;
}

async function releaseLease(token: string): Promise<void> {
  await prisma.$executeRaw`DELETE FROM app_setting WHERE key = ${LOCK_KEY} AND value->>'token' = ${token}`;
}

async function withLease<T>(what: string, run: () => Promise<T>): Promise<T | null> {
  const token = randomUUID();
  if (!(await acquireLease(token, new Date()))) {
    logger.info("storage run skipped: another one is in progress", { what });
    return null;
  }
  try {
    return await run();
  } finally {
    await releaseLease(token).catch((err) =>
      logger.warn("storage lease not released", { error: err instanceof Error ? err.message : String(err) }),
    );
  }
}

async function saveSetting(key: string, value: unknown): Promise<void> {
  const json = value as Prisma.InputJsonValue;
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: json, updatedBy: "worker" },
    update: { value: json, updatedBy: "worker" },
  });
}

async function readSetting<T>(key: string): Promise<T | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return (row?.value as T | undefined) ?? null;
}

// ------------------------------------------------------------------- walk

interface Walk {
  objects: ListedObject[];
  complete: boolean;
  listRequests: number;
  /** Last key seen, to resume from when the walk stopped early. */
  lastKey: string | null;
}

/**
 * Lists the bucket from `startAfter` until the end, the time budget or the
 * object cap, whichever comes first. Never throws on a protocol oddity
 * (truncated with no token): it stops and says the walk is incomplete.
 */
async function walkBucket(storage: ArtifactStorage, startAfter: string | null, deadline: number): Promise<Walk> {
  if (typeof storage.listPage !== "function") {
    throw new Error(`The configured artifact store (${process.env.ARTIFACT_STORE ?? "local disk"}) cannot be listed.`);
  }
  const objects: ListedObject[] = [];
  let token: string | null = null;
  let listRequests = 0;
  for (;;) {
    const page = await storage.listPage(token ? { continuationToken: token } : startAfter ? { startAfter } : {});
    listRequests++;
    objects.push(...page.objects);
    const lastKey = objects.length ? objects[objects.length - 1]!.key : startAfter;
    if (!page.more) return { objects, complete: true, listRequests, lastKey };
    if (!page.nextToken || Date.now() >= deadline || objects.length >= MAX_WALK_OBJECTS) {
      return { objects, complete: false, listRequests, lastKey };
    }
    token = page.nextToken;
  }
}

// --------------------------------------------------------- database facts

interface InactiveFacts {
  /** Days inactive for every Free workspace at 45+ days. */
  days: Map<string, number>;
  /** Workspaces past 60 days that may be cleared now. */
  clears: WorkspaceClear[];
  /** 60+ days, still inside the week after their warning (or waiting for it). */
  waitingForWarning: number;
}

/** Whether a workspace may be cleared right now, and its days inactive. Asked again right before clearing. */
async function clearableNow(
  workspaceId: string,
  createdAt: Date,
  lastActiveAt: Date | null,
  now: Date,
  a: Automations,
): Promise<{ days: number; allowed: boolean }> {
  const days = daysInactive(lastActiveAt, createdAt, now);
  if (days < INACTIVE_CLEAR_DAYS) return { days, allowed: false };
  const recipient = await warningRecipient(workspaceId, a);
  const warnedAt = await warnedSince(workspaceId, lastActiveAt ?? createdAt);
  return { days, allowed: clearAllowed({ days, warnedAt, deliverable: recipient !== null, now }) };
}

async function inactiveFacts(now: Date, a: Automations): Promise<InactiveFacts> {
  const candidates = await inactiveFreeCandidates(prisma, now, INACTIVE_PENDING_DAYS);
  const days = new Map<string, number>();
  const clears: WorkspaceClear[] = [];
  let waitingForWarning = 0;
  for (const c of candidates) {
    const verdict = await clearableNow(c.workspaceId, c.createdAt, c.lastActiveAt, now, a);
    days.set(c.workspaceId, verdict.days);
    if (verdict.days < INACTIVE_CLEAR_DAYS) continue;
    if (!verdict.allowed) {
      waitingForWarning++;
      continue;
    }
    const facts = await workspaceClearFacts(prisma, c.workspaceId);
    if (facts.busy) continue;
    clears.push({
      workspaceId: c.workspaceId,
      daysInactive: verdict.days,
      keepKeys: facts.keepHistory.map((h) => scanHistoryKey({ workspaceId: c.workspaceId, ...h })),
      rowsToChange: facts.rowsToChange,
    });
  }
  return { days, clears, waitingForWarning };
}

async function releaseCandidates(refs: StorageReferenceFacts) {
  const chosen = supersededBaselinesToRelease(await loadBaselineRefs(prisma));
  const details = await loadReleaseDetails(
    prisma,
    chosen.map((b) => b.pageSnapshotId),
  );
  // Only releases with something left to release, so a run after the first
  // reports nothing rather than the same rows every night.
  return details.filter((d) => d.screenshotKey !== null || d.hasHistoryFile || refs.diffKeys.has(diffKey(d)));
}

function buildPlan(
  objects: ListedObject[],
  refs: StorageReferenceFacts,
  releases: Awaited<ReturnType<typeof releaseCandidates>>,
  inactive: InactiveFacts,
  now: Date,
): CleanupPlan {
  return planStorageCleanup({
    now,
    objects,
    refs,
    screenshotRefCounts: refs.screenshotRefCounts,
    releases,
    clears: inactive.clears,
    backupRetention: r2BackupRetentionFromEnv(process.env),
    maxDeletes: maxDeletes(),
  });
}

function pendingOf(objects: ListedObject[], inactive: InactiveFacts): PendingInactive {
  const pendingIds = new Set([...inactive.days].filter(([, d]) => d < INACTIVE_CLEAR_DAYS).map(([id]) => id));
  let bytes = 0;
  let count = 0;
  for (const o of objects) {
    const ws = storageKeyWorkspace(parseStorageKey(o.key));
    if (ws && pendingIds.has(ws)) {
      bytes += o.size;
      count++;
    }
  }
  return { workspaces: pendingIds.size, objects: count, bytes, waitingForWarning: inactive.waitingForWarning };
}

// ------------------------------------------------------------------ ports

function cleanupPorts(storage: ArtifactStorage, a: Automations, now: Date): CleanupPorts {
  return {
    async releaseSnapshots(releases) {
      const count = await releaseSnapshotArtifacts(
        prisma,
        releases.map((r) => ({ snapshotId: r.snapshotId, diffKey: diffKey(r), hasHistoryFile: r.hasHistoryFile })),
      );
      logger.info("superseded baseline screenshots released", { snapshots: count });
    },
    async clearWorkspace(clear) {
      // Asked again, right before acting: somebody may have logged in, or
      // upgraded, since the plan was made.
      const ent = await getWorkspaceEntitlement(prisma, clear.workspaceId);
      if (ent && ent.planId !== "free") return false;
      const ws = await prisma.workspace.findUnique({ where: { id: clear.workspaceId }, select: { createdAt: true } });
      if (!ws) return false;
      const verdict = await clearableNow(
        clear.workspaceId,
        ws.createdAt,
        await workspaceLastActiveAt(prisma, clear.workspaceId),
        now,
        a,
      );
      if (!verdict.allowed || (await workspaceClearFacts(prisma, clear.workspaceId)).busy) return false;
      const done = await clearWorkspaceHistory(prisma, clear.workspaceId, now);
      logger.info("inactive free workspace cleared", { workspaceId: clear.workspaceId, daysInactive: verdict.days, ...done });
      return true;
    },
    async stillReferenced(keys) {
      const screenshotKeys: string[] = [];
      const diffKeys: string[] = [];
      const history: { key: string; scanId: string; monitoredPageId: string }[] = [];
      for (const key of keys) {
        const parsed = parseStorageKey(key);
        if (parsed.kind === "screenshot" || parsed.kind === "legacy-screenshot") screenshotKeys.push(key);
        else if (parsed.kind === "diff") diffKeys.push(key);
        else if (parsed.kind === "history") history.push({ key, scanId: parsed.scanId, monitoredPageId: parsed.monitoredPageId });
      }
      return stillReferencedKeys(prisma, { screenshotKeys, diffKeys, history });
    },
    async deleteObject(key) {
      await storage.delete(key);
    },
  };
}

// ------------------------------------------------------------- measuring

interface WalkState {
  startedAt: string;
  startAfter: string;
  listRequests: number;
  breakdown: StorageBreakdown;
  reclaimable: StorageAuditReport["reclaimable"];
  pending: PendingInactive;
}

function addTally(a: { bytes: number; objects: number }, b: { bytes: number; objects: number }) {
  return { bytes: a.bytes + b.bytes, objects: a.objects + b.objects };
}

function mergeBreakdown(a: StorageBreakdown, b: StorageBreakdown): StorageBreakdown {
  const categories = { ...a.categories };
  for (const c of STORAGE_CATEGORIES) categories[c] = addTally(a.categories[c], b.categories[c]);
  return {
    total: addTally(a.total, b.total),
    categories,
    inactive45: addTally(a.inactive45, b.inactive45),
    inactive60: addTally(a.inactive60, b.inactive60),
  };
}

function mergeReclaimable(
  a: StorageAuditReport["reclaimable"],
  b: StorageAuditReport["reclaimable"],
): StorageAuditReport["reclaimable"] {
  const rules = { ...b.rules };
  for (const r of CLEANUP_RULES) {
    // Rows come from the database, not the walk: the latest answer stands.
    rules[r] = { objects: a.rules[r].objects + b.rules[r].objects, bytes: a.rules[r].bytes + b.rules[r].bytes, rows: b.rules[r].rows };
  }
  return { rules, objects: a.objects + b.objects, bytes: a.bytes + b.bytes, deferred: a.deferred + b.deferred };
}

/** One reading per metric per UTC day: today's earlier readings are replaced. */
async function recordDailySamples(breakdown: StorageBreakdown, now: Date): Promise<void> {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows: { metric: string; value: number; sampledAt: Date }[] = [
    { metric: r2BytesMetric("total"), value: breakdown.total.bytes, sampledAt: now },
    { metric: r2ObjectsMetric("total"), value: breakdown.total.objects, sampledAt: now },
    { metric: r2BytesMetric("inactive_free_45d"), value: breakdown.inactive45.bytes, sampledAt: now },
    { metric: r2ObjectsMetric("inactive_free_45d"), value: breakdown.inactive45.objects, sampledAt: now },
    { metric: r2BytesMetric("inactive_free_60d"), value: breakdown.inactive60.bytes, sampledAt: now },
    { metric: r2ObjectsMetric("inactive_free_60d"), value: breakdown.inactive60.objects, sampledAt: now },
  ];
  for (const c of STORAGE_CATEGORIES) {
    rows.push({ metric: r2BytesMetric(c), value: breakdown.categories[c].bytes, sampledAt: now });
    rows.push({ metric: r2ObjectsMetric(c), value: breakdown.categories[c].objects, sampledAt: now });
  }
  await prisma.$transaction([
    prisma.usageSample.deleteMany({
      where: { metric: { in: rows.map((r) => r.metric) }, sampledAt: { gte: dayStart } },
    }),
    prisma.usageSample.createMany({ data: rows }),
    prisma.usageSample.deleteMany({
      where: { metric: { startsWith: "r2_" }, sampledAt: { lt: new Date(now.getTime() - KEEP_SAMPLE_DAYS * DAY_MS) } },
    }),
  ]);
}

async function measure(storage: ArtifactStorage, trigger: "nightly" | "manual"): Promise<StorageAuditReport | null> {
  const started = Date.now();
  const now = new Date();
  const saved = await readSetting<WalkState>(WALK_STATE_KEY);
  const resume = saved && now.getTime() - Date.parse(saved.startedAt) < RESUME_MAX_AGE_MS ? saved : null;

  const walk = await walkBucket(storage, resume?.startAfter ?? null, started + walkBudgetMs());
  const [refs, a] = await Promise.all([loadStorageReferences(prisma), loadAutomations()]);
  const inactive = await inactiveFacts(now, a);
  const releases = await releaseCandidates(refs);
  const plan = buildPlan(walk.objects, refs, releases, inactive, now);

  let breakdown = summarizeStorage(walk.objects, refs, inactive.days);
  let reclaimable = planSummary(plan);
  let pending = pendingOf(walk.objects, inactive);
  let listRequests = walk.listRequests;
  if (resume) {
    breakdown = mergeBreakdown(resume.breakdown, breakdown);
    reclaimable = mergeReclaimable(resume.reclaimable, reclaimable);
    pending = { ...pending, objects: pending.objects + resume.pending.objects, bytes: pending.bytes + resume.pending.bytes };
    listRequests += resume.listRequests;
  }

  if (!walk.complete && walk.lastKey) {
    const state: WalkState = {
      startedAt: resume?.startedAt ?? now.toISOString(),
      startAfter: walk.lastKey,
      listRequests,
      breakdown,
      reclaimable,
      pending,
    };
    await saveSetting(WALK_STATE_KEY, state);
    logger.warn("storage walk stopped at its time budget, resumes next run", {
      objects: breakdown.total.objects,
      bytes: breakdown.total.bytes,
      startAfter: walk.lastKey,
    });
  } else {
    await prisma.appSetting.deleteMany({ where: { key: WALK_STATE_KEY } });
    await recordDailySamples(breakdown, now);
  }

  const report: StorageAuditReport = {
    version: 1,
    measuredAt: now.toISOString(),
    trigger,
    complete: walk.complete,
    durationMs: Date.now() - started,
    listRequests,
    breakdown,
    reclaimable,
    pending,
  };
  await saveSetting(STORAGE_AUDIT_SETTING, report);
  logger.info("storage measured", {
    complete: walk.complete,
    objects: breakdown.total.objects,
    megabytes: Math.round(breakdown.total.bytes / 1e6),
    reclaimableMegabytes: Math.round(reclaimable.bytes / 1e6),
    pendingWorkspaces: pending.workspaces,
    listRequests,
  });
  return report;
}

// --------------------------------------------------------------- cleanup

async function cleanup(storage: ArtifactStorage, trigger: "nightly" | "manual", dryRun: boolean): Promise<StorageCleanupReport> {
  const started = Date.now();
  const now = new Date();
  const walk = await walkBucket(storage, null, started + walkBudgetMs());
  const [refs, a] = await Promise.all([loadStorageReferences(prisma), loadAutomations()]);
  const inactive = await inactiveFacts(now, a);
  const releases = await releaseCandidates(refs);
  const plan = buildPlan(walk.objects, refs, releases, inactive, now);
  const planned = planSummary(plan);

  // Last safety net: if the database facts look empty while the bucket holds
  // screenshots, something is wrong with the lookup (not with the bucket), and
  // every object would look like an orphan. Report, never delete, in that case.
  const shotsInBucket = walk.objects.filter((o) => o.key.includes("/shot/")).length;
  const refsLookEmpty =
    refs.workspaceIds.size === 0 || (refs.screenshotRefs.size === 0 && shotsInBucket > 50);
  if (refsLookEmpty && !dryRun) {
    logger.error("storage cleanup refused: database references look empty", {
      workspaces: refs.workspaceIds.size,
      screenshotRefs: refs.screenshotRefs.size,
      shotsInBucket,
    });
  }

  let result: CleanupResult | null = null;
  if (!dryRun && !refsLookEmpty) {
    result = await executeStorageCleanup(plan, cleanupPorts(storage, a, now));
  }

  const report: StorageCleanupReport = {
    version: 1,
    ranAt: now.toISOString(),
    trigger,
    dryRun,
    complete: walk.complete,
    durationMs: Date.now() - started,
    planned,
    result,
  };
  await saveSetting(STORAGE_CLEANUP_SETTING, report);
  const perRule = Object.fromEntries(
    CLEANUP_RULES.map((r) => [
      r,
      {
        planned: planned.rules[r].objects,
        plannedMegabytes: Number((planned.rules[r].bytes / 1e6).toFixed(1)),
        rows: planned.rules[r].rows,
        deleted: result?.byRule[r].objects ?? 0,
      },
    ]),
  );
  logger.info(dryRun ? "storage cleanup dry run" : "storage cleanup complete", {
    trigger,
    walkComplete: walk.complete,
    objectsWalked: walk.objects.length,
    deleted: result?.deleted ?? 0,
    megabytesDeleted: Number(((result?.bytesDeleted ?? 0) / 1e6).toFixed(1)),
    skippedReferenced: result?.skippedReferenced ?? 0,
    skippedWorkspace: result?.skippedWorkspace ?? 0,
    failed: result?.failed ?? 0,
    deferred: planned.deferred,
    rules: JSON.stringify(perRule),
  });
  return report;
}

// ------------------------------------------------------------------ entry

/**
 * Measure only: the nightly reading, and the admin's "Preview cleanup".
 * Returns null when another storage run holds the lease.
 */
export async function runStorageMeasure(
  trigger: "nightly" | "manual",
  storage: ArtifactStorage = getDefaultStorage(),
): Promise<StorageAuditReport | null> {
  return withLease("measure", () => measure(storage, trigger));
}

/**
 * Cleanup, then a fresh measurement so the panel shows what is left.
 * STORAGE_CLEANUP_DRY_RUN=1 turns the cleanup into a report.
 */
export async function runStorageCleanup(
  trigger: "nightly" | "manual",
  storage: ArtifactStorage = getDefaultStorage(),
): Promise<StorageCleanupReport | null> {
  return withLease("cleanup", async () => {
    // Nightly deletes start only after the owner has run a real cleanup once
    // from the dashboard (after seeing the preview). Until then the nightly
    // run is a dry run that keeps the preview fresh.
    const armed = (await readSetting<{ armed: boolean }>(STORAGE_CLEANUP_ARMED_SETTING))?.armed === true;
    const dryRun = dryRunForced() || (trigger === "nightly" && !armed);
    const report = await cleanup(storage, trigger, dryRun);
    if (trigger === "manual" && !dryRun && report.result) {
      await saveSetting(STORAGE_CLEANUP_ARMED_SETTING, { armed: true, at: new Date().toISOString() });
    }
    try {
      await measure(storage, trigger);
    } catch (err) {
      logger.warn("storage measurement after cleanup failed", { error: err instanceof Error ? err.message : String(err) });
    }
    return report;
  });
}

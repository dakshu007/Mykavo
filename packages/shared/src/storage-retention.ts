/**
 * Object storage (R2) retention: every day count, every key rule and the
 * cleanup plan, kept pure so each rule can be tested without a bucket or a
 * database.
 *
 * Two jobs use this, and they must agree exactly:
 *
 *  - the MEASUREMENT walks the whole bucket and puts every object in one
 *    category (storage-audit in the worker), so the admin Storage panel can
 *    say where the bytes are;
 *  - the CLEANUP turns the same walk plus a few database facts into a plan
 *    (what to delete, which rows to release) and either reports it (dry run)
 *    or carries it out. Dry run and real run call the same planner, so a
 *    preview can never promise something the real run would not do.
 *
 * The safety rule everything here serves: an object that a remaining row
 * still points at is never deleted, unless a rule below explicitly releases
 * that row first. The planner decides; the executor re-checks references
 * right before each delete, so a scan that lands between the two is safe.
 */

import { diffKey, scanHistoryKey } from "./artifact-keys";
import { parseBackupFileName, type BackupKind } from "./db-backup";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------- day counts

/** Days without anyone opening MyKavo before a Free workspace's sites pause. */
export const DORMANT_AFTER_DAYS = 30;
/**
 * Days a dormant pause lasts before history is trimmed to the baseline.
 * Superseded in practice by INACTIVE_CLEAR_DAYS (screenshots and history go
 * at 60 days of inactivity), kept as the floor for anything that slips past.
 */
export const DORMANT_TRIM_AFTER_DAYS = 90;
/** Inactive Free workspaces from this day count as "pending" on the Storage panel. */
export const INACTIVE_PENDING_DAYS = 45;
/** Inactive Free workspaces lose every stored screenshot on this day. */
export const INACTIVE_CLEAR_DAYS = 60;
/** The one warning email goes out this many days before the clear. */
export const INACTIVE_WARNING_LEAD_DAYS = 7;
/** Day of inactivity the warning goes out (53). */
export const INACTIVE_WARN_DAYS = INACTIVE_CLEAR_DAYS - INACTIVE_WARNING_LEAD_DAYS;
/**
 * An object nothing references is only deleted once it is this old: a scan
 * uploads its screenshot, diff and links file before the row that points at
 * them is written, and a slow or retried scan can sit in that gap for a while.
 */
export const ORPHAN_MIN_AGE_HOURS = 48;
/** Most objects one cleanup run may delete, so a bad rule cannot empty the bucket. */
export const DEFAULT_CLEANUP_MAX_DELETES = 5_000;

/** Whole days since the workspace was last opened (or created, if never). */
export function daysInactive(lastActiveAt: Date | null, createdAt: Date, now: Date): number {
  const since = lastActiveAt && lastActiveAt > createdAt ? lastActiveAt : createdAt;
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / DAY_MS));
}

export type InactivityStage = "active" | "pending" | "warn" | "clear";

/**
 * Where an inactive Free workspace stands:
 *   under 45 days: active (nothing to say);
 *   45 to 52: pending (shown on the Storage panel as "cleared soon");
 *   53 to 59: warn (the one warning email is due);
 *   60 and over: clear.
 */
export function inactivityStage(days: number): InactivityStage {
  if (days >= INACTIVE_CLEAR_DAYS) return "clear";
  if (days >= INACTIVE_WARN_DAYS) return "warn";
  if (days >= INACTIVE_PENDING_DAYS) return "pending";
  return "active";
}

/**
 * The warning email is due: warn stage or later, not sent during this stretch
 * of inactivity, and something to send it to. Sent at most once per stretch:
 * `warnedAt` is the last warning sent AFTER the last visit, so coming back
 * and going quiet again starts a new stretch with a new warning.
 */
export function warningDue(input: { days: number; warnedAt: Date | null; deliverable: boolean }): boolean {
  return input.deliverable && input.warnedAt === null && input.days >= INACTIVE_WARN_DAYS;
}

/**
 * Screenshots may be cleared: 60+ days inactive, and the person was given
 * the full warning period. When the warning cannot be delivered (they opted
 * out, alerts are off, no owner address, the email is switched off in Admin),
 * the 60 days alone decide. When it CAN be delivered but has not gone out yet
 * (the email budget ran out), the clear waits: it happens no sooner than
 * seven days after the warning, never without it.
 */
export function clearAllowed(input: {
  days: number;
  warnedAt: Date | null;
  deliverable: boolean;
  now: Date;
}): boolean {
  if (input.days < INACTIVE_CLEAR_DAYS) return false;
  if (!input.deliverable) return true;
  if (!input.warnedAt) return false;
  return input.now.getTime() - input.warnedAt.getTime() >= INACTIVE_WARNING_LEAD_DAYS * DAY_MS;
}

// ------------------------------------------------------- superseded baselines

export interface BaselineRef {
  id: string;
  monitoredPageId: string;
  pageSnapshotId: string;
  version: number;
  status: "ACTIVE" | "SUPERSEDED";
}

/**
 * The owner's rule: per monitored page keep the ACTIVE baseline and the most
 * recent SUPERSEDED one (the pair a person compares when deciding whether to
 * restore), and release the screenshots of every older superseded baseline.
 * The rows stay: the spec wants baseline history, so only the image goes.
 *
 * "Most recent" is the highest version: versions only grow per page.
 *
 * A snapshot can sit behind two baselines (restoring v2 creates v5 on the
 * same snapshot), so a snapshot that a KEPT baseline uses is never released,
 * whatever else points at it.
 */
export function supersededBaselinesToRelease<T extends BaselineRef>(baselines: readonly T[]): T[] {
  const byPage = new Map<string, T[]>();
  for (const b of baselines) {
    const list = byPage.get(b.monitoredPageId);
    if (list) list.push(b);
    else byPage.set(b.monitoredPageId, [b]);
  }
  const keptSnapshots = new Set<string>();
  const candidates: T[] = [];
  for (const list of byPage.values()) {
    const superseded = list.filter((b) => b.status === "SUPERSEDED").sort((a, b) => b.version - a.version);
    for (const b of list) if (b.status === "ACTIVE") keptSnapshots.add(b.pageSnapshotId);
    const newest = superseded[0];
    if (newest) keptSnapshots.add(newest.pageSnapshotId);
    candidates.push(...superseded.slice(1));
  }
  const seen = new Set<string>();
  return candidates.filter((b) => {
    if (keptSnapshots.has(b.pageSnapshotId) || seen.has(b.pageSnapshotId)) return false;
    seen.add(b.pageSnapshotId);
    return true;
  });
}

// -------------------------------------------------------------- key layout

export type ParsedStorageKey =
  | { kind: "screenshot"; workspaceId: string }
  | { kind: "legacy-screenshot"; workspaceId: string; scanId: string; monitoredPageId: string }
  | { kind: "diff"; workspaceId: string; scanId: string; monitoredPageId: string }
  | { kind: "history"; workspaceId: string; scanId: string; monitoredPageId: string }
  | { kind: "workspace-other"; workspaceId: string }
  | { kind: "backup"; backupKind: BackupKind; day: string }
  | { kind: "app-media" }
  | { kind: "other" };

const SHOT = /^ws\/([^/]+)\/shot\/[0-9a-f]{64}\.jpg$/;
const SCAN_FILE = /^ws\/([^/]+)\/scan\/([^/]+)\/([^/]+)\/(screenshot\.jpg|diff\.png|history\.json\.gz)$/;
const WORKSPACE = /^ws\/([^/]+)\//;
const APP_MEDIA = /^(avatars|brand-logos|blog-images|blog-audio)\//;

/**
 * What an object is, from its key alone. The layouts are the ones in
 * artifact-keys.ts (screenshots, diffs, links files), db-backup.ts (dumps),
 * and the web app's uploads (avatars, brand logos, blog media). Anything
 * else is "other" and no rule ever deletes it.
 */
export function parseStorageKey(key: string): ParsedStorageKey {
  const shot = SHOT.exec(key);
  if (shot) return { kind: "screenshot", workspaceId: shot[1]! };
  const file = SCAN_FILE.exec(key);
  if (file) {
    const ids = { workspaceId: file[1]!, scanId: file[2]!, monitoredPageId: file[3]! };
    if (file[4] === "screenshot.jpg") return { kind: "legacy-screenshot", ...ids };
    if (file[4] === "diff.png") return { kind: "diff", ...ids };
    return { kind: "history", ...ids };
  }
  const ws = WORKSPACE.exec(key);
  if (ws) return { kind: "workspace-other", workspaceId: ws[1]! };
  if (key.startsWith("backups/db/")) {
    const parsed = parseBackupFileName(key.slice("backups/db/".length));
    if (parsed) return { kind: "backup", backupKind: parsed.kind, day: parsed.day };
    return { kind: "other" };
  }
  if (APP_MEDIA.test(key)) return { kind: "app-media" };
  return { kind: "other" };
}

/** The workspace an object belongs to, for keys under ws/<id>/. */
export function storageKeyWorkspace(parsed: ParsedStorageKey): string | null {
  return "workspaceId" in parsed ? parsed.workspaceId : null;
}

/** Lookup key for "this scan's page has a links file" (not an object key). */
export function historyRefKey(scanId: string, monitoredPageId: string): string {
  return `${scanId}/${monitoredPageId}`;
}

// ---------------------------------------------------------- classification

export const STORAGE_CATEGORIES = [
  "shot_active_baseline",
  "shot_superseded_baseline",
  "shot_history",
  "shot_orphan",
  "legacy_shot",
  "legacy_shot_orphan",
  "diff_referenced",
  "diff_orphan",
  "history_referenced",
  "history_orphan",
  "backup_full",
  "backup_core",
  "deleted_workspace",
  "app_media",
  "other",
] as const;
export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];

/** Plain labels for the Storage panel. No dashes: the UI copy rule. */
export const STORAGE_CATEGORY_LABELS: Record<StorageCategory, string> = {
  shot_active_baseline: "Screenshots: active baselines",
  shot_superseded_baseline: "Screenshots: superseded baselines",
  shot_history: "Screenshots: scan history",
  shot_orphan: "Screenshots nothing references",
  legacy_shot: "Legacy per-scan screenshots",
  legacy_shot_orphan: "Legacy screenshots nothing references",
  diff_referenced: "Diff images in use",
  diff_orphan: "Diff images nothing needs",
  history_referenced: "Links and scripts files in use",
  history_orphan: "Links and scripts files with no snapshot",
  backup_full: "Database backups (full)",
  backup_core: "Database backups (core)",
  deleted_workspace: "Files of deleted workspaces",
  app_media: "Avatars, logos and blog media",
  other: "Other",
};

/** Categories a cleanup rule may reclaim, for the "reclaimable" figure. */
export const ORPHAN_CATEGORIES: ReadonlySet<StorageCategory> = new Set([
  "shot_orphan",
  "legacy_shot_orphan",
  "diff_orphan",
  "history_orphan",
]);

export type ScreenshotRef = "active_baseline" | "superseded_baseline" | "history";

/** What the database says is still in use. Built once per run. */
export interface StorageReferences {
  workspaceIds: ReadonlySet<string>;
  /** Screenshot key to the strongest row pointing at it. */
  screenshotRefs: ReadonlyMap<string, ScreenshotRef>;
  /** Diff keys a change event still names (metadata.diffStorageKey). */
  diffKeys: ReadonlySet<string>;
  /** historyRefKey(scanId, pageId) of snapshots whose links file exists. */
  historyRefs: ReadonlySet<string>;
}

export function classifyStorageKey(key: string, refs: StorageReferences): StorageCategory {
  const parsed = parseStorageKey(key);
  const workspaceId = storageKeyWorkspace(parsed);
  if (workspaceId !== null && !refs.workspaceIds.has(workspaceId)) return "deleted_workspace";
  switch (parsed.kind) {
    case "screenshot": {
      const ref = refs.screenshotRefs.get(key);
      if (ref === "active_baseline") return "shot_active_baseline";
      if (ref === "superseded_baseline") return "shot_superseded_baseline";
      if (ref === "history") return "shot_history";
      return "shot_orphan";
    }
    case "legacy-screenshot":
      return refs.screenshotRefs.has(key) ? "legacy_shot" : "legacy_shot_orphan";
    case "diff":
      return refs.diffKeys.has(key) ? "diff_referenced" : "diff_orphan";
    case "history":
      return refs.historyRefs.has(historyRefKey(parsed.scanId, parsed.monitoredPageId))
        ? "history_referenced"
        : "history_orphan";
    case "backup":
      return parsed.backupKind === "full" ? "backup_full" : "backup_core";
    case "app-media":
      return "app_media";
    case "workspace-other":
    case "other":
      return "other";
  }
}

export interface StorageObject {
  key: string;
  size: number;
  lastModified: Date;
}

export interface Tally {
  bytes: number;
  objects: number;
}

export interface StorageBreakdown {
  total: Tally;
  categories: Record<StorageCategory, Tally>;
  /** Objects under inactive Free workspaces, 45+ days (includes 60+). */
  inactive45: Tally;
  /** Objects under inactive Free workspaces, 60+ days. */
  inactive60: Tally;
}

const zero = (): Tally => ({ bytes: 0, objects: 0 });

/** Sums every object into its category, and the inactive Free workspaces' share. */
export function summarizeStorage(
  objects: Iterable<StorageObject>,
  refs: StorageReferences,
  inactiveDaysByWorkspace: ReadonlyMap<string, number>,
): StorageBreakdown {
  const categories = Object.fromEntries(STORAGE_CATEGORIES.map((c) => [c, zero()])) as Record<StorageCategory, Tally>;
  const total = zero();
  const inactive45 = zero();
  const inactive60 = zero();
  for (const o of objects) {
    const c = categories[classifyStorageKey(o.key, refs)];
    c.bytes += o.size;
    c.objects += 1;
    total.bytes += o.size;
    total.objects += 1;
    const ws = storageKeyWorkspace(parseStorageKey(o.key));
    const days = ws ? inactiveDaysByWorkspace.get(ws) : undefined;
    if (days !== undefined && days >= INACTIVE_PENDING_DAYS) {
      inactive45.bytes += o.size;
      inactive45.objects += 1;
      if (days >= INACTIVE_CLEAR_DAYS) {
        inactive60.bytes += o.size;
        inactive60.objects += 1;
      }
    }
  }
  return { total, categories, inactive45, inactive60 };
}

// ------------------------------------------------------------- backups

export interface R2BackupRetention {
  /** Weekly full dumps kept in R2. */
  fullWeeks: number;
  /** Nightly core dumps kept in R2. */
  coreDays: number;
}

export const DEFAULT_R2_BACKUP_RETENTION: R2BackupRetention = { fullWeeks: 4, coreDays: 7 };

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 1 && n <= 520 ? n : fallback;
}

/**
 * R2_BACKUP_FULL_WEEKS (default 4) and R2_BACKUP_CORE_DAYS (default 7). A
 * typo falls back to the default rather than to 0, which would delete every
 * backup.
 */
export function r2BackupRetentionFromEnv(env: Record<string, string | undefined>): R2BackupRetention {
  return {
    fullWeeks: positiveInt(env.R2_BACKUP_FULL_WEEKS, DEFAULT_R2_BACKUP_RETENTION.fullWeeks),
    coreDays: positiveInt(env.R2_BACKUP_CORE_DAYS, DEFAULT_R2_BACKUP_RETENTION.coreDays),
  };
}

/** A dump older than its window (age counted from the day in its name). */
export function backupBeyondWindow(
  parsed: { backupKind: BackupKind; day: string },
  now: Date,
  retention: R2BackupRetention,
): boolean {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const ageDays = (today - Date.parse(parsed.day)) / DAY_MS;
  if (!Number.isFinite(ageDays)) return false;
  const keepDays = parsed.backupKind === "full" ? retention.fullWeeks * 7 : retention.coreDays;
  return ageDays > keepDays;
}

// ------------------------------------------------------------- the plan

export const CLEANUP_RULES = [
  "backups",
  "deleted_workspaces",
  "inactive_free",
  "superseded_baselines",
  "orphans",
] as const;
export type CleanupRule = (typeof CLEANUP_RULES)[number];

export const CLEANUP_RULE_LABELS: Record<CleanupRule, string> = {
  backups: "Database backups beyond the window",
  deleted_workspaces: "Files of deleted workspaces",
  inactive_free: "Inactive Free accounts (60+ days)",
  superseded_baselines: "Old superseded baselines",
  orphans: "Files nothing references (48h+)",
};

/** A superseded baseline snapshot whose files are released (rule a). */
export interface SnapshotRelease {
  snapshotId: string;
  workspaceId: string;
  scanId: string;
  monitoredPageId: string;
  screenshotKey: string | null;
  /** linkCount is set: the snapshot has a links-and-scripts file. */
  hasHistoryFile: boolean;
}

/** An inactive Free workspace past 60 days whose files go (rule c). */
export interface WorkspaceClear {
  workspaceId: string;
  daysInactive: number;
  /** Links files of ACTIVE baselines: tiny, kept so comparisons still work. */
  keepKeys: readonly string[];
  /** Rows still to change: snapshots holding a screenshot, or non-baseline history. */
  rowsToChange: number;
}

export interface CleanupInput {
  now: Date;
  /**
   * The objects this run walked. A run that stopped early (time budget) sees
   * one contiguous range of keys; a key it did not see is gone or in a later
   * range, where the orphan or inactive-account rule picks it up once its
   * rows are released, so the plan only ever deletes keys it saw.
   */
  objects: readonly StorageObject[];
  refs: StorageReferences;
  /** Snapshot rows pointing at each screenshot key. */
  screenshotRefCounts: ReadonlyMap<string, number>;
  releases: readonly SnapshotRelease[];
  clears: readonly WorkspaceClear[];
  backupRetention: R2BackupRetention;
  maxDeletes: number;
  orphanMinAgeHours?: number;
}

export interface PlannedDelete {
  key: string;
  bytes: number;
  rule: CleanupRule;
}

export interface RuleTotals {
  objects: number;
  bytes: number;
  /** Database rows the rule changes (released snapshots, cleared workspaces). */
  rows: number;
}

export interface CleanupPlan {
  /** Deletes this run will make, within the cap, in rule order then largest first. */
  deletes: PlannedDelete[];
  /** Rule a: snapshots whose screenshot is released (rows kept). */
  releases: SnapshotRelease[];
  /** Rule c: workspaces cleared. */
  clears: WorkspaceClear[];
  /** Everything the rules found, before the cap. */
  totals: Record<CleanupRule, RuleTotals>;
  /** Deletes left for the next run because of the cap. */
  deferred: number;
}

/**
 * Turns one bucket walk plus the database facts into exactly what a cleanup
 * run does. Each key goes to the first rule that claims it, in CLEANUP_RULES
 * order; the cap then keeps the first `maxDeletes` deletes in that order,
 * largest first within a rule, so a capped run still reclaims the most bytes.
 */
export function planStorageCleanup(input: CleanupInput): CleanupPlan {
  const minAgeMs = (input.orphanMinAgeHours ?? ORPHAN_MIN_AGE_HOURS) * HOUR_MS;
  const nowMs = input.now.getTime();
  const bySize = new Map(input.objects.map((o) => [o.key, o]));
  const claimed = new Map<string, PlannedDelete>();
  const totals = Object.fromEntries(CLEANUP_RULES.map((r) => [r, { objects: 0, bytes: 0, rows: 0 }])) as Record<
    CleanupRule,
    RuleTotals
  >;
  const claim = (key: string, rule: CleanupRule) => {
    if (claimed.has(key)) return;
    const seen = bySize.get(key);
    if (!seen) return;
    claimed.set(key, { key, bytes: seen.size, rule });
  };
  const oldEnough = (o: StorageObject) => nowMs - o.lastModified.getTime() >= minAgeMs;

  // Backups beyond the window. Dumps are named by day, so age is the name.
  for (const o of input.objects) {
    const parsed = parseStorageKey(o.key);
    if (parsed.kind === "backup" && backupBeyondWindow(parsed, input.now, input.backupRetention)) {
      claim(o.key, "backups");
    }
  }

  // Objects under a workspace that no longer exists.
  for (const o of input.objects) {
    if (!oldEnough(o)) continue;
    if (classifyStorageKey(o.key, input.refs) === "deleted_workspace") {
      const kind = parseStorageKey(o.key).kind;
      if (kind !== "workspace-other") claim(o.key, "deleted_workspaces");
    }
  }

  // Inactive Free workspaces: every screenshot, diff and links file under
  // the workspace except the active baselines' links files.
  const clears = input.clears.filter((c) => {
    const prefix = `ws/${c.workspaceId}/`;
    const keep = new Set(c.keepKeys);
    let found = 0;
    for (const o of input.objects) {
      if (!o.key.startsWith(prefix) || keep.has(o.key)) continue;
      const kind = parseStorageKey(o.key).kind;
      if (kind === "workspace-other") continue;
      claim(o.key, "inactive_free");
      found += 1;
    }
    return found > 0 || c.rowsToChange > 0;
  });
  const clearedWorkspaces = new Set(clears.map((c) => c.workspaceId));

  // Old superseded baselines: their screenshot goes once no other row uses
  // it, and their diff and links files go with them.
  const releases = input.releases.filter((r) => !clearedWorkspaces.has(r.workspaceId));
  const released = new Map<string, number>();
  for (const r of releases) {
    if (r.screenshotKey) released.set(r.screenshotKey, (released.get(r.screenshotKey) ?? 0) + 1);
  }
  for (const r of releases) {
    const ids = { workspaceId: r.workspaceId, scanId: r.scanId, monitoredPageId: r.monitoredPageId };
    if (r.screenshotKey) {
      const left = (input.screenshotRefCounts.get(r.screenshotKey) ?? 0) - (released.get(r.screenshotKey) ?? 0);
      if (left <= 0) claim(r.screenshotKey, "superseded_baselines");
    }
    claim(diffKey(ids), "superseded_baselines");
    if (r.hasHistoryFile) claim(scanHistoryKey(ids), "superseded_baselines");
  }

  // Orphans: nothing references them and they are old enough that no scan
  // in flight can be about to.
  for (const o of input.objects) {
    if (!oldEnough(o)) continue;
    if (ORPHAN_CATEGORIES.has(classifyStorageKey(o.key, input.refs))) claim(o.key, "orphans");
  }

  const all = [...claimed.values()];
  for (const d of all) {
    totals[d.rule].objects += 1;
    totals[d.rule].bytes += d.bytes;
  }
  totals.superseded_baselines.rows = releases.length;
  totals.inactive_free.rows = clears.reduce((n, c) => n + c.rowsToChange, 0);

  const order = new Map(CLEANUP_RULES.map((r, i) => [r, i]));
  all.sort((a, b) => order.get(a.rule)! - order.get(b.rule)! || b.bytes - a.bytes || a.key.localeCompare(b.key));
  const max = Math.max(0, Math.floor(input.maxDeletes));
  return {
    deletes: all.slice(0, max),
    releases,
    clears,
    totals,
    deferred: Math.max(0, all.length - max),
  };
}

/** Per-rule totals in the shape the Storage panel stores and shows. */
export function planSummary(plan: CleanupPlan): {
  rules: Record<CleanupRule, RuleTotals>;
  objects: number;
  bytes: number;
  deferred: number;
} {
  let objects = 0;
  let bytes = 0;
  for (const r of CLEANUP_RULES) {
    objects += plan.totals[r].objects;
    bytes += plan.totals[r].bytes;
  }
  return { rules: plan.totals, objects, bytes, deferred: plan.deferred };
}

// ------------------------------------------------------------- the executor

/**
 * What a real run needs from the outside world. The worker wires these to
 * Prisma and R2; tests wire them to fakes, which is how "a dry run selects
 * exactly what a real run deletes" is checked.
 */
export interface CleanupPorts {
  /** Rule a: null the released snapshots' screenshot (and links file) and drop their diff from change events. */
  releaseSnapshots(releases: readonly SnapshotRelease[]): Promise<void>;
  /**
   * Rule c: re-check the workspace is still Free and still inactive past the
   * clear day, then trim its history to the baseline rows and null every
   * screenshot. False when it no longer qualifies (somebody came back):
   * nothing was changed and its deletes are skipped.
   */
  clearWorkspace(clear: WorkspaceClear): Promise<boolean>;
  /** Of these keys, the ones some remaining row still points at. Asked right before deleting. */
  stillReferenced(keys: readonly string[]): Promise<ReadonlySet<string>>;
  deleteObject(key: string): Promise<void>;
}

export interface CleanupResult {
  deleted: number;
  bytesDeleted: number;
  /** Planned deletes skipped because a row pointed at the key at delete time. */
  skippedReferenced: number;
  /** Planned deletes skipped because their workspace no longer qualified. */
  skippedWorkspace: number;
  failed: number;
  releasedSnapshots: number;
  clearedWorkspaces: number;
  byRule: Record<CleanupRule, { objects: number; bytes: number }>;
}

const DELETE_BATCH = 100;
const DELETE_CONCURRENCY = 8;

/**
 * Carries out a plan. Row changes first (they are what releases objects),
 * then deletes in small batches, each batch re-checked against the database
 * immediately before it goes: an object a row points at by then (a scan
 * landed, a baseline was restored) is skipped, not deleted.
 */
export async function executeStorageCleanup(plan: CleanupPlan, ports: CleanupPorts): Promise<CleanupResult> {
  const byRule = Object.fromEntries(CLEANUP_RULES.map((r) => [r, { objects: 0, bytes: 0 }])) as CleanupResult["byRule"];
  const result: CleanupResult = {
    deleted: 0,
    bytesDeleted: 0,
    skippedReferenced: 0,
    skippedWorkspace: 0,
    failed: 0,
    releasedSnapshots: 0,
    clearedWorkspaces: 0,
    byRule,
  };

  if (plan.releases.length > 0) {
    await ports.releaseSnapshots(plan.releases);
    result.releasedSnapshots = plan.releases.length;
  }

  const skipped = new Set<string>();
  for (const clear of plan.clears) {
    if (await ports.clearWorkspace(clear)) result.clearedWorkspaces += 1;
    else skipped.add(clear.workspaceId);
  }

  const deletes = plan.deletes.filter((d) => {
    if (d.rule !== "inactive_free") return true;
    const ws = storageKeyWorkspace(parseStorageKey(d.key));
    if (ws !== null && skipped.has(ws)) {
      result.skippedWorkspace += 1;
      return false;
    }
    return true;
  });

  for (let i = 0; i < deletes.length; i += DELETE_BATCH) {
    const batch = deletes.slice(i, i + DELETE_BATCH);
    const referenced = await ports.stillReferenced(batch.map((d) => d.key));
    const queue = batch.filter((d) => {
      if (!referenced.has(d.key)) return true;
      result.skippedReferenced += 1;
      return false;
    });
    const workers = Array.from({ length: Math.min(DELETE_CONCURRENCY, queue.length) }, async () => {
      for (;;) {
        const d = queue.shift();
        if (!d) return;
        try {
          await ports.deleteObject(d.key);
          result.deleted += 1;
          result.bytesDeleted += d.bytes;
          byRule[d.rule].objects += 1;
          byRule[d.rule].bytes += d.bytes;
        } catch {
          result.failed += 1;
        }
      }
    });
    await Promise.all(workers);
  }
  return result;
}

// ------------------------------------------------- what the worker records

/** app_setting keys. The worker writes them; the admin Storage panel reads them. */
export const STORAGE_AUDIT_SETTING = "storage.audit";
export const STORAGE_CLEANUP_SETTING = "storage.cleanup";
/** The last button press, so the panel can say "waiting for the worker". Written by the web app. */
export const STORAGE_REQUEST_SETTING = "storage.request";

/** usage_sample metric names: r2_bytes:<category>, r2_objects:<category>, and the totals. */
export function r2BytesMetric(name: StorageCategory | "total" | "inactive_free_45d" | "inactive_free_60d"): string {
  return `r2_bytes:${name}`;
}
export function r2ObjectsMetric(name: StorageCategory | "total" | "inactive_free_45d" | "inactive_free_60d"): string {
  return `r2_objects:${name}`;
}
export const R2_TOTAL_BYTES_METRIC = "r2_bytes:total";

export interface PendingInactive {
  /** Inactive Free workspaces at 45 to 59 days: cleared soon unless someone logs in. */
  workspaces: number;
  objects: number;
  bytes: number;
  /** 60+ days but still inside the 7 days after their warning email. */
  waitingForWarning: number;
}

/** The latest measurement, with the dry run of the next cleanup. */
export interface StorageAuditReport {
  version: 1;
  measuredAt: string;
  /** "nightly" (retention sweep) or "manual" (Preview cleanup). */
  trigger: "nightly" | "manual";
  /** False when the time budget ran out: the figures cover the walk so far. */
  complete: boolean;
  durationMs: number;
  listRequests: number;
  breakdown: StorageBreakdown;
  reclaimable: ReturnType<typeof planSummary>;
  pending: PendingInactive;
}

export interface StorageCleanupReport {
  version: 1;
  ranAt: string;
  trigger: "nightly" | "manual";
  dryRun: boolean;
  complete: boolean;
  durationMs: number;
  planned: ReturnType<typeof planSummary>;
  result: CleanupResult | null;
}

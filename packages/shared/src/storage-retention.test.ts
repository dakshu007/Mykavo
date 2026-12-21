import { describe, expect, it } from "vitest";
import {
  DORMANT_AFTER_DAYS,
  INACTIVE_CLEAR_DAYS,
  INACTIVE_PENDING_DAYS,
  INACTIVE_WARN_DAYS,
  INACTIVE_WARNING_LEAD_DAYS,
  backupBeyondWindow,
  classifyStorageKey,
  clearAllowed,
  daysInactive,
  executeStorageCleanup,
  historyRefKey,
  inactivityStage,
  parseStorageKey,
  planStorageCleanup,
  r2BackupRetentionFromEnv,
  summarizeStorage,
  supersededBaselinesToRelease,
  warningDue,
  type BaselineRef,
  type CleanupPorts,
  type CleanupInput,
  type StorageObject,
  type StorageReferences,
} from "./storage-retention";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-21T03:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * DAY);
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 60 * 60 * 1000);
const HASH = (c: string) => c.repeat(64);

describe("inactivity day counts", () => {
  it("are ordered: pause, pending, warning, clear", () => {
    expect(DORMANT_AFTER_DAYS).toBe(30);
    expect(INACTIVE_PENDING_DAYS).toBe(45);
    expect(INACTIVE_WARN_DAYS).toBe(53);
    expect(INACTIVE_CLEAR_DAYS).toBe(60);
    expect(INACTIVE_CLEAR_DAYS - INACTIVE_WARN_DAYS).toBe(INACTIVE_WARNING_LEAD_DAYS);
    expect(DORMANT_AFTER_DAYS).toBeLessThan(INACTIVE_PENDING_DAYS);
  });

  it("counts from the last visit, or from creation for a workspace never opened", () => {
    expect(daysInactive(daysAgo(10), daysAgo(100), NOW)).toBe(10);
    expect(daysInactive(null, daysAgo(61), NOW)).toBe(61);
    // A visit recorded before creation (clock skew) counts from creation.
    expect(daysInactive(daysAgo(200), daysAgo(100), NOW)).toBe(100);
  });

  it("puts each day in the right stage, at the exact boundaries", () => {
    expect(inactivityStage(44)).toBe("active");
    expect(inactivityStage(45)).toBe("pending");
    expect(inactivityStage(52)).toBe("pending");
    expect(inactivityStage(53)).toBe("warn");
    expect(inactivityStage(59)).toBe("warn");
    expect(inactivityStage(60)).toBe("clear");
  });
});

describe("the warning email", () => {
  it("is due from day 53, once per stretch of inactivity", () => {
    expect(warningDue({ days: 52, warnedAt: null, deliverable: true })).toBe(false);
    expect(warningDue({ days: 53, warnedAt: null, deliverable: true })).toBe(true);
    expect(warningDue({ days: 58, warnedAt: daysAgo(5), deliverable: true })).toBe(false);
    expect(warningDue({ days: 53, warnedAt: null, deliverable: false })).toBe(false);
  });

  it("must be at least seven days old before screenshots are cleared", () => {
    expect(clearAllowed({ days: 59, warnedAt: daysAgo(10), deliverable: true, now: NOW })).toBe(false);
    expect(clearAllowed({ days: 60, warnedAt: daysAgo(7), deliverable: true, now: NOW })).toBe(true);
    expect(clearAllowed({ days: 60, warnedAt: daysAgo(6), deliverable: true, now: NOW })).toBe(false);
    // Deliverable but never sent (email budget ran out): wait for it.
    expect(clearAllowed({ days: 75, warnedAt: null, deliverable: true, now: NOW })).toBe(false);
    // Opted out or no address: 60 days alone decide.
    expect(clearAllowed({ days: 60, warnedAt: null, deliverable: false, now: NOW })).toBe(true);
  });
});

describe("supersededBaselinesToRelease", () => {
  const b = (id: string, page: string, snap: string, version: number, status: BaselineRef["status"]): BaselineRef => ({
    id,
    monitoredPageId: page,
    pageSnapshotId: snap,
    version,
    status,
  });

  it("keeps the active and the most recent superseded baseline per page", () => {
    const rows = [
      b("a1", "p1", "s1", 1, "SUPERSEDED"),
      b("a2", "p1", "s2", 2, "SUPERSEDED"),
      b("a3", "p1", "s3", 3, "SUPERSEDED"),
      b("a4", "p1", "s4", 4, "ACTIVE"),
      b("b1", "p2", "t1", 1, "SUPERSEDED"),
      b("b2", "p2", "t2", 2, "ACTIVE"),
      b("c1", "p3", "u1", 1, "ACTIVE"),
    ];
    expect(supersededBaselinesToRelease(rows).map((r) => r.id).sort()).toEqual(["a1", "a2"]);
  });

  it("never releases a snapshot a kept baseline uses (a restored baseline)", () => {
    // v1 on s1 was restored as v4: s1 is the active baseline's snapshot.
    const rows = [
      b("v1", "p1", "s1", 1, "SUPERSEDED"),
      b("v2", "p1", "s2", 2, "SUPERSEDED"),
      b("v3", "p1", "s3", 3, "SUPERSEDED"),
      b("v4", "p1", "s1", 4, "ACTIVE"),
    ];
    expect(supersededBaselinesToRelease(rows).map((r) => r.id)).toEqual(["v2"]);
  });

  it("does nothing for pages with one or two baselines", () => {
    expect(supersededBaselinesToRelease([b("x", "p", "s", 1, "SUPERSEDED"), b("y", "p", "t", 2, "ACTIVE")])).toEqual([]);
  });
});

describe("parseStorageKey", () => {
  it("recognises every layout the app writes", () => {
    expect(parseStorageKey(`ws/w1/shot/${HASH("a")}.jpg`)).toEqual({ kind: "screenshot", workspaceId: "w1" });
    expect(parseStorageKey("ws/w1/scan/s1/p1/screenshot.jpg")).toEqual({
      kind: "legacy-screenshot",
      workspaceId: "w1",
      scanId: "s1",
      monitoredPageId: "p1",
    });
    expect(parseStorageKey("ws/w1/scan/s1/p1/diff.png").kind).toBe("diff");
    expect(parseStorageKey("ws/w1/scan/s1/p1/history.json.gz").kind).toBe("history");
    expect(parseStorageKey("ws/w1/scan/s1/p1/something.bin")).toEqual({ kind: "workspace-other", workspaceId: "w1" });
    expect(parseStorageKey("backups/db/mykavo-2026-11-01-full.dump")).toEqual({
      kind: "backup",
      backupKind: "full",
      day: "2026-11-01",
    });
    expect(parseStorageKey("backups/db/notes.txt").kind).toBe("other");
    expect(parseStorageKey("avatars/abc.png").kind).toBe("app-media");
    expect(parseStorageKey("blog-audio/post-abc.mp3").kind).toBe("app-media");
    expect(parseStorageKey("random/file").kind).toBe("other");
    // A short hash is not a content-addressed screenshot.
    expect(parseStorageKey("ws/w1/shot/abc.jpg").kind).toBe("workspace-other");
  });
});

function refs(over: Partial<StorageReferences> = {}): StorageReferences {
  return {
    workspaceIds: new Set(["w1"]),
    screenshotRefs: new Map(),
    diffKeys: new Set(),
    historyRefs: new Set(),
    ...over,
  };
}

describe("classifyStorageKey", () => {
  const r = refs({
    screenshotRefs: new Map([
      [`ws/w1/shot/${HASH("a")}.jpg`, "active_baseline"],
      [`ws/w1/shot/${HASH("b")}.jpg`, "superseded_baseline"],
      [`ws/w1/shot/${HASH("c")}.jpg`, "history"],
      ["ws/w1/scan/s0/p0/screenshot.jpg", "history"],
    ]),
    diffKeys: new Set(["ws/w1/scan/s1/p1/diff.png"]),
    historyRefs: new Set([historyRefKey("s1", "p1")]),
  });

  it("splits screenshots by who still uses them", () => {
    expect(classifyStorageKey(`ws/w1/shot/${HASH("a")}.jpg`, r)).toBe("shot_active_baseline");
    expect(classifyStorageKey(`ws/w1/shot/${HASH("b")}.jpg`, r)).toBe("shot_superseded_baseline");
    expect(classifyStorageKey(`ws/w1/shot/${HASH("c")}.jpg`, r)).toBe("shot_history");
    expect(classifyStorageKey(`ws/w1/shot/${HASH("d")}.jpg`, r)).toBe("shot_orphan");
    expect(classifyStorageKey("ws/w1/scan/s0/p0/screenshot.jpg", r)).toBe("legacy_shot");
    expect(classifyStorageKey("ws/w1/scan/s9/p9/screenshot.jpg", r)).toBe("legacy_shot_orphan");
  });

  it("splits diffs and links files by whether a row needs them", () => {
    expect(classifyStorageKey("ws/w1/scan/s1/p1/diff.png", r)).toBe("diff_referenced");
    expect(classifyStorageKey("ws/w1/scan/s2/p1/diff.png", r)).toBe("diff_orphan");
    expect(classifyStorageKey("ws/w1/scan/s1/p1/history.json.gz", r)).toBe("history_referenced");
    expect(classifyStorageKey("ws/w1/scan/s2/p1/history.json.gz", r)).toBe("history_orphan");
  });

  it("puts anything under a workspace that no longer exists in its own bucket", () => {
    expect(classifyStorageKey(`ws/gone/shot/${HASH("a")}.jpg`, r)).toBe("deleted_workspace");
    expect(classifyStorageKey("ws/gone/scan/s/p/diff.png", r)).toBe("deleted_workspace");
  });

  it("knows backups and app media, and leaves the rest as other", () => {
    expect(classifyStorageKey("backups/db/mykavo-2026-11-01-full.dump", r)).toBe("backup_full");
    expect(classifyStorageKey("backups/db/mykavo-2026-11-02-core.dump", r)).toBe("backup_core");
    expect(classifyStorageKey("brand-logos/x.png", r)).toBe("app_media");
    expect(classifyStorageKey("whatever", r)).toBe("other");
  });
});

describe("summarizeStorage", () => {
  it("adds every object to exactly one category and counts inactive workspaces", () => {
    const objects: StorageObject[] = [
      { key: `ws/w1/shot/${HASH("a")}.jpg`, size: 100, lastModified: NOW },
      { key: `ws/w2/shot/${HASH("a")}.jpg`, size: 50, lastModified: NOW },
      { key: `ws/w3/shot/${HASH("a")}.jpg`, size: 25, lastModified: NOW },
      { key: "backups/db/mykavo-2026-11-01-full.dump", size: 1000, lastModified: NOW },
    ];
    const summary = summarizeStorage(
      objects,
      refs({ workspaceIds: new Set(["w1", "w2", "w3"]) }),
      new Map([
        ["w2", 50],
        ["w3", 61],
      ]),
    );
    expect(summary.total).toEqual({ bytes: 1175, objects: 4 });
    expect(summary.categories.shot_orphan).toEqual({ bytes: 175, objects: 3 });
    expect(summary.categories.backup_full).toEqual({ bytes: 1000, objects: 1 });
    const sum = Object.values(summary.categories).reduce((n, t) => n + t.bytes, 0);
    expect(sum).toBe(summary.total.bytes);
    expect(summary.inactive45).toEqual({ bytes: 75, objects: 2 });
    expect(summary.inactive60).toEqual({ bytes: 25, objects: 1 });
  });
});

describe("backup windows", () => {
  it("reads R2_BACKUP_FULL_WEEKS and R2_BACKUP_CORE_DAYS, falling back on typos", () => {
    expect(r2BackupRetentionFromEnv({})).toEqual({ fullWeeks: 4, coreDays: 7 });
    expect(r2BackupRetentionFromEnv({ R2_BACKUP_FULL_WEEKS: "6", R2_BACKUP_CORE_DAYS: "3" })).toEqual({
      fullWeeks: 6,
      coreDays: 3,
    });
    expect(r2BackupRetentionFromEnv({ R2_BACKUP_FULL_WEEKS: "0", R2_BACKUP_CORE_DAYS: "abc" })).toEqual({
      fullWeeks: 4,
      coreDays: 7,
    });
  });

  it("keeps four weeks of full dumps and seven days of core dumps by default", () => {
    const keep = { fullWeeks: 4, coreDays: 7 };
    expect(backupBeyondWindow({ backupKind: "full", day: "2026-11-23" }, NOW, keep)).toBe(false); // 28 days
    expect(backupBeyondWindow({ backupKind: "full", day: "2026-11-22" }, NOW, keep)).toBe(true); // 29 days
    expect(backupBeyondWindow({ backupKind: "core", day: "2026-12-14" }, NOW, keep)).toBe(false); // 7 days
    expect(backupBeyondWindow({ backupKind: "core", day: "2026-12-13" }, NOW, keep)).toBe(true); // 8 days
    // Dumps the old, longer window kept are beyond the new one, however old.
    expect(backupBeyondWindow({ backupKind: "full", day: "2026-06-07" }, NOW, keep)).toBe(true);
  });
});

function input(over: Partial<CleanupInput> = {}): CleanupInput {
  return {
    now: NOW,
    objects: [],
    refs: refs(),
    screenshotRefCounts: new Map(),
    releases: [],
    clears: [],
    backupRetention: { fullWeeks: 4, coreDays: 7 },
    maxDeletes: 5000,
    ...over,
  };
}

describe("planStorageCleanup", () => {
  it("deletes orphans only once they are 48 hours old", () => {
    const plan = planStorageCleanup(
      input({
        objects: [
          { key: `ws/w1/shot/${HASH("a")}.jpg`, size: 10, lastModified: hoursAgo(49) },
          { key: `ws/w1/shot/${HASH("b")}.jpg`, size: 10, lastModified: hoursAgo(47) },
          { key: "ws/w1/scan/s1/p1/diff.png", size: 5, lastModified: hoursAgo(72) },
          { key: "ws/w1/scan/s1/p1/history.json.gz", size: 1, lastModified: hoursAgo(1) },
        ],
      }),
    );
    expect(plan.deletes.map((d) => d.key).sort()).toEqual([`ws/w1/shot/${HASH("a")}.jpg`, "ws/w1/scan/s1/p1/diff.png"].sort());
    expect(plan.totals.orphans).toEqual({ objects: 2, bytes: 15, rows: 0 });
  });

  it("never deletes an object a row still references", () => {
    const shot = `ws/w1/shot/${HASH("a")}.jpg`;
    const plan = planStorageCleanup(
      input({
        objects: [
          { key: shot, size: 10, lastModified: daysAgo(400) },
          { key: "ws/w1/scan/s1/p1/diff.png", size: 10, lastModified: daysAgo(400) },
          { key: "ws/w1/scan/s1/p1/history.json.gz", size: 10, lastModified: daysAgo(400) },
          { key: "avatars/me.png", size: 10, lastModified: daysAgo(400) },
          { key: "something/else", size: 10, lastModified: daysAgo(400) },
        ],
        refs: refs({
          screenshotRefs: new Map([[shot, "history"]]),
          diffKeys: new Set(["ws/w1/scan/s1/p1/diff.png"]),
          historyRefs: new Set([historyRefKey("s1", "p1")]),
        }),
      }),
    );
    expect(plan.deletes).toEqual([]);
  });

  it("deletes backups beyond the window and objects of deleted workspaces", () => {
    const plan = planStorageCleanup(
      input({
        objects: [
          { key: "backups/db/mykavo-2026-09-06-full.dump", size: 300, lastModified: daysAgo(106) },
          { key: "backups/db/mykavo-2026-12-20-core.dump", size: 100, lastModified: daysAgo(1) },
          { key: `ws/gone/shot/${HASH("a")}.jpg`, size: 7, lastModified: daysAgo(3) },
          { key: "ws/gone/scan/s/p/unknown.bin", size: 7, lastModified: daysAgo(3) },
        ],
      }),
    );
    expect(plan.deletes.map((d) => [d.key, d.rule])).toEqual([
      ["backups/db/mykavo-2026-09-06-full.dump", "backups"],
      [`ws/gone/shot/${HASH("a")}.jpg`, "deleted_workspaces"],
    ]);
  });

  it("releases old superseded baselines: screenshot only when no other row uses it", () => {
    const shared = `ws/w1/shot/${HASH("a")}.jpg`;
    const own = `ws/w1/shot/${HASH("b")}.jpg`;
    const plan = planStorageCleanup(
      input({
        objects: [
          { key: shared, size: 100, lastModified: daysAgo(90) },
          { key: own, size: 200, lastModified: daysAgo(90) },
          { key: "ws/w1/scan/s1/p1/diff.png", size: 30, lastModified: daysAgo(90) },
          { key: "ws/w1/scan/s2/p1/history.json.gz", size: 3, lastModified: daysAgo(90) },
        ],
        refs: refs({
          screenshotRefs: new Map([
            [shared, "active_baseline"],
            [own, "superseded_baseline"],
          ]),
          diffKeys: new Set(["ws/w1/scan/s1/p1/diff.png"]),
          historyRefs: new Set([historyRefKey("s2", "p1")]),
        }),
        // shared: the released snapshot plus the active baseline's (2 rows).
        screenshotRefCounts: new Map([
          [shared, 2],
          [own, 1],
        ]),
        releases: [
          { snapshotId: "x1", workspaceId: "w1", scanId: "s1", monitoredPageId: "p1", screenshotKey: shared, hasHistoryFile: false },
          { snapshotId: "x2", workspaceId: "w1", scanId: "s2", monitoredPageId: "p1", screenshotKey: own, hasHistoryFile: true },
        ],
      }),
    );
    expect(plan.deletes.map((d) => d.key).sort()).toEqual(
      [own, "ws/w1/scan/s1/p1/diff.png", "ws/w1/scan/s2/p1/history.json.gz"].sort(),
    );
    expect(plan.totals.superseded_baselines).toEqual({ objects: 3, bytes: 233, rows: 2 });
  });

  it("clears an inactive workspace except its active baselines' links files", () => {
    const keep = "ws/w1/scan/s1/p1/history.json.gz";
    const plan = planStorageCleanup(
      input({
        objects: [
          { key: `ws/w1/shot/${HASH("a")}.jpg`, size: 100, lastModified: daysAgo(1) },
          { key: keep, size: 2, lastModified: daysAgo(70) },
          { key: "ws/w1/scan/s0/p1/history.json.gz", size: 2, lastModified: daysAgo(80) },
          { key: "ws/w1/scan/s0/p1/diff.png", size: 20, lastModified: daysAgo(80) },
          { key: "ws/w1/scan/s0/p1/notes.txt", size: 20, lastModified: daysAgo(80) },
          { key: `ws/w2/shot/${HASH("a")}.jpg`, size: 100, lastModified: daysAgo(80) },
        ],
        refs: refs({
          workspaceIds: new Set(["w1", "w2"]),
          screenshotRefs: new Map([
            [`ws/w1/shot/${HASH("a")}.jpg`, "active_baseline"],
            [`ws/w2/shot/${HASH("a")}.jpg`, "active_baseline"],
          ]),
          historyRefs: new Set([historyRefKey("s1", "p1"), historyRefKey("s0", "p1")]),
          diffKeys: new Set(["ws/w1/scan/s0/p1/diff.png"]),
        }),
        clears: [{ workspaceId: "w1", daysInactive: 61, keepKeys: [keep], rowsToChange: 4 }],
      }),
    );
    // A freshly written screenshot is cleared too: the 48 hour guard is for
    // orphans, and the whole workspace is being released on purpose.
    expect(plan.deletes.map((d) => d.key).sort()).toEqual(
      [`ws/w1/shot/${HASH("a")}.jpg`, "ws/w1/scan/s0/p1/history.json.gz", "ws/w1/scan/s0/p1/diff.png"].sort(),
    );
    expect(plan.totals.inactive_free).toEqual({ objects: 3, bytes: 122, rows: 4 });
  });

  it("drops a workspace clear with nothing left to do, so a cleared account stops showing up", () => {
    const plan = planStorageCleanup(input({ clears: [{ workspaceId: "w1", daysInactive: 70, keepKeys: [], rowsToChange: 0 }] }));
    expect(plan.clears).toEqual([]);
  });

  it("skips superseded releases inside a workspace being cleared", () => {
    const plan = planStorageCleanup(
      input({
        releases: [{ snapshotId: "x", workspaceId: "w1", scanId: "s", monitoredPageId: "p", screenshotKey: null, hasHistoryFile: false }],
        clears: [{ workspaceId: "w1", daysInactive: 70, keepKeys: [], rowsToChange: 1 }],
      }),
    );
    expect(plan.releases).toEqual([]);
    expect(plan.clears).toHaveLength(1);
  });

  it("caps deletes per run, largest first, and reports what is left", () => {
    const objects: StorageObject[] = Array.from({ length: 10 }, (_, i) => ({
      key: `ws/w1/shot/${HASH(String(i))}.jpg`,
      size: i + 1,
      lastModified: daysAgo(5),
    }));
    const plan = planStorageCleanup(input({ objects, maxDeletes: 3 }));
    expect(plan.deletes.map((d) => d.bytes)).toEqual([10, 9, 8]);
    expect(plan.deferred).toBe(7);
    expect(plan.totals.orphans.objects).toBe(10);
  });

  it("only deletes keys this run actually saw in the bucket", () => {
    const own = `ws/w1/shot/${HASH("b")}.jpg`;
    const release = { snapshotId: "x", workspaceId: "w1", scanId: "s", monitoredPageId: "p", screenshotKey: own, hasHistoryFile: false };
    const unseen = planStorageCleanup(input({ screenshotRefCounts: new Map([[own, 1]]), releases: [release] }));
    expect(unseen.deletes).toEqual([]);
    expect(unseen.releases).toEqual([release]); // the row is still released
    const seen = planStorageCleanup(
      input({ objects: [{ key: own, size: 9, lastModified: daysAgo(90) }], screenshotRefCounts: new Map([[own, 1]]), releases: [release] }),
    );
    expect(seen.deletes.map((d) => d.key)).toEqual([own]);
  });
});

describe("executeStorageCleanup", () => {
  function scenario() {
    const shot = (c: string) => `ws/w1/shot/${HASH(c)}.jpg`;
    return input({
      objects: [
        { key: shot("a"), size: 100, lastModified: daysAgo(10) }, // orphan
        { key: shot("b"), size: 200, lastModified: daysAgo(10) }, // released superseded
        { key: "ws/w1/scan/s1/p1/diff.png", size: 30, lastModified: daysAgo(10) },
        { key: `ws/w2/shot/${HASH("c")}.jpg`, size: 50, lastModified: daysAgo(70) }, // inactive workspace
        { key: "ws/w2/scan/s9/p9/history.json.gz", size: 2, lastModified: daysAgo(70) }, // kept
        { key: "backups/db/mykavo-2026-09-06-full.dump", size: 999, lastModified: daysAgo(106) },
      ],
      refs: refs({
        workspaceIds: new Set(["w1", "w2"]),
        screenshotRefs: new Map([
          [shot("b"), "superseded_baseline"],
          [`ws/w2/shot/${HASH("c")}.jpg`, "active_baseline"],
        ]),
        diffKeys: new Set(["ws/w1/scan/s1/p1/diff.png"]),
        historyRefs: new Set([historyRefKey("s9", "p9")]),
      }),
      screenshotRefCounts: new Map([[shot("b"), 1]]),
      releases: [{ snapshotId: "x", workspaceId: "w1", scanId: "s1", monitoredPageId: "p1", screenshotKey: shot("b"), hasHistoryFile: false }],
      clears: [{ workspaceId: "w2", daysInactive: 65, keepKeys: ["ws/w2/scan/s9/p9/history.json.gz"], rowsToChange: 3 }],
    });
  }

  function fakePorts(over: Partial<CleanupPorts> = {}) {
    const deleted: string[] = [];
    const released: string[] = [];
    const cleared: string[] = [];
    const ports: CleanupPorts = {
      releaseSnapshots: async (r) => {
        released.push(...r.map((x) => x.snapshotId));
      },
      clearWorkspace: async (c) => {
        cleared.push(c.workspaceId);
        return true;
      },
      stillReferenced: async () => new Set(),
      deleteObject: async (key) => {
        deleted.push(key);
      },
      ...over,
    };
    return { ports, deleted, released, cleared };
  }

  it("deletes exactly what the dry run planned", async () => {
    const plan = planStorageCleanup(scenario());
    const { ports, deleted, released, cleared } = fakePorts();
    const result = await executeStorageCleanup(plan, ports);
    expect(deleted.sort()).toEqual(plan.deletes.map((d) => d.key).sort());
    expect(released).toEqual(plan.releases.map((r) => r.snapshotId));
    expect(cleared).toEqual(["w2"]);
    expect(result.bytesDeleted).toBe(plan.deletes.reduce((n, d) => n + d.bytes, 0));
    for (const rule of ["backups", "inactive_free", "superseded_baselines", "orphans"] as const) {
      expect(result.byRule[rule]).toEqual({ objects: plan.totals[rule].objects, bytes: plan.totals[rule].bytes });
    }
    expect(deleted).not.toContain("ws/w2/scan/s9/p9/history.json.gz");
  });

  it("re-checks references right before deleting and skips what a row now uses", async () => {
    const plan = planStorageCleanup(scenario());
    const landed = `ws/w1/shot/${HASH("a")}.jpg`; // a scan wrote a row pointing here meanwhile
    const { ports, deleted } = fakePorts({ stillReferenced: async (keys) => new Set(keys.filter((k) => k === landed)) });
    const result = await executeStorageCleanup(plan, ports);
    expect(deleted).not.toContain(landed);
    expect(result.skippedReferenced).toBe(1);
  });

  it("leaves a workspace alone when it no longer qualifies at run time", async () => {
    const plan = planStorageCleanup(scenario());
    const { ports, deleted } = fakePorts({ clearWorkspace: async () => false });
    const result = await executeStorageCleanup(plan, ports);
    expect(deleted.some((k) => k.startsWith("ws/w2/"))).toBe(false);
    expect(result.skippedWorkspace).toBe(1);
    expect(result.clearedWorkspaces).toBe(0);
  });

  it("counts a failed delete without stopping the run", async () => {
    const plan = planStorageCleanup(scenario());
    const { ports, deleted } = fakePorts({
      deleteObject: async (key) => {
        if (key.startsWith("backups/")) throw new Error("R2 500");
        deleted.push(key);
      },
    });
    const result = await executeStorageCleanup(plan, ports);
    expect(result.failed).toBe(1);
    expect(deleted.length).toBe(plan.deletes.length - 1);
  });
});

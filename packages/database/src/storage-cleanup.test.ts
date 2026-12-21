/**
 * Integration tests for the database side of the storage cleanup. The
 * properties that matter: an ACTIVE baseline's snapshot never loses its
 * screenshot to a superseded-baseline release, clearing an inactive
 * workspace keeps every baseline row, and the reference check sees exactly
 * what rows still point at.
 */

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  clearWorkspaceHistory,
  loadStorageReferences,
  releaseSnapshotArtifacts,
  stillReferencedKeys,
  workspaceClearFacts,
} from "./storage-cleanup";

const prisma = new PrismaClient();
const RUN = `test-storage-${process.pid}-${Math.floor(process.hrtime()[1])}`;

let workspaceId: string;
let websiteId: string;
let pageId: string;

async function snapshot(opts: { key?: string | null; linkCount?: number | null; createdAt?: Date } = {}) {
  const scan = await prisma.scan.create({
    data: { websiteId, triggerType: "SCHEDULED", status: "COMPLETED", createdAt: opts.createdAt },
  });
  return prisma.pageSnapshot.create({
    data: {
      scanId: scan.id,
      monitoredPageId: pageId,
      websiteId,
      url: "https://storage.test/",
      screenshotStorageKey: opts.key ?? null,
      linkCount: opts.linkCount ?? null,
      createdAt: opts.createdAt,
    },
  });
}

async function baseline(snapshotId: string, version: number, status: "ACTIVE" | "SUPERSEDED") {
  return prisma.baseline.create({ data: { websiteId, monitoredPageId: pageId, pageSnapshotId: snapshotId, version, status } });
}

beforeEach(async () => {
  await prisma.workspace.deleteMany({ where: { name: RUN } });
  const user = await prisma.user.upsert({
    where: { email: `${RUN}@test.local` },
    create: { id: RUN, name: "Storage Tester", email: `${RUN}@test.local` },
    update: {},
  });
  const workspace = await prisma.workspace.create({ data: { name: RUN, ownerId: user.id } });
  workspaceId = workspace.id;
  const website = await prisma.website.create({
    data: { workspaceId, name: "Storage", url: "https://storage.test/", normalizedUrl: `https://storage.test/${RUN}`, status: "PAUSED" },
  });
  websiteId = website.id;
  const page = await prisma.monitoredPage.create({
    data: { websiteId, url: "https://storage.test/", normalizedUrl: `https://storage.test/${RUN}/p` },
  });
  pageId = page.id;
});

afterAll(async () => {
  await prisma.workspace.deleteMany({ where: { name: RUN } });
  await prisma.user.deleteMany({ where: { id: RUN } });
  await prisma.$disconnect();
});

describe("loadStorageReferences", () => {
  it("ranks a screenshot by the strongest row using it and counts rows per key", async () => {
    const k = (c: string) => `ws/${workspaceId}/shot/${c.repeat(64)}.jpg`;
    const a = await snapshot({ key: k("a") });
    const b = await snapshot({ key: k("b") });
    await snapshot({ key: k("a") }); // same image, later scan
    await snapshot({ key: k("c"), linkCount: 3 });
    await baseline(a.id, 2, "ACTIVE");
    await baseline(b.id, 1, "SUPERSEDED");
    const scan = await prisma.scan.create({ data: { websiteId, triggerType: "SCHEDULED", status: "COMPLETED" } });
    await prisma.changeEvent.create({
      data: {
        websiteId,
        scanId: scan.id,
        category: "VISUAL",
        changeType: "visual_diff",
        severity: "LOW",
        title: "t",
        description: "d",
        metadata: { diffStorageKey: `ws/${workspaceId}/scan/${scan.id}/${pageId}/diff.png` },
      },
    });

    const refs = await loadStorageReferences(prisma);
    expect(refs.workspaceIds.has(workspaceId)).toBe(true);
    expect(refs.screenshotRefs.get(k("a"))).toBe("active_baseline");
    expect(refs.screenshotRefs.get(k("b"))).toBe("superseded_baseline");
    expect(refs.screenshotRefs.get(k("c"))).toBe("history");
    expect(refs.screenshotRefCounts.get(k("a"))).toBe(2);
    expect(refs.diffKeys.has(`ws/${workspaceId}/scan/${scan.id}/${pageId}/diff.png`)).toBe(true);
    const withHistory = await prisma.pageSnapshot.findFirst({ where: { websiteId, linkCount: 3 } });
    expect(refs.historyRefs.has(`${withHistory!.scanId}/${pageId}`)).toBe(true);
  });
});

describe("releaseSnapshotArtifacts", () => {
  it("nulls a superseded baseline's screenshot and diff but never an active baseline's", async () => {
    const old = await snapshot({ key: "ws/x/shot/old.jpg", linkCount: 4 });
    const active = await snapshot({ key: "ws/x/shot/new.jpg" });
    await baseline(old.id, 1, "SUPERSEDED");
    await baseline(active.id, 2, "ACTIVE");
    const diff = `ws/${workspaceId}/scan/${old.scanId}/${pageId}/diff.png`;
    const change = await prisma.changeEvent.create({
      data: {
        websiteId,
        scanId: old.scanId,
        category: "VISUAL",
        changeType: "visual_diff",
        severity: "LOW",
        title: "t",
        description: "d",
        metadata: { diffStorageKey: diff, pixelDifferencePercentage: 3 },
      },
    });

    const released = await releaseSnapshotArtifacts(prisma, [
      { snapshotId: old.id, diffKey: diff, hasHistoryFile: true },
      { snapshotId: active.id, diffKey: "ws/x/none.png", hasHistoryFile: false },
    ]);
    expect(released).toBe(1);
    const after = await prisma.pageSnapshot.findMany({ where: { websiteId }, orderBy: { createdAt: "asc" } });
    expect(after.find((s) => s.id === old.id)).toMatchObject({ screenshotStorageKey: null, linkCount: null });
    expect(after.find((s) => s.id === active.id)?.screenshotStorageKey).toBe("ws/x/shot/new.jpg");
    const meta = (await prisma.changeEvent.findUnique({ where: { id: change.id } }))!.metadata as Record<string, unknown>;
    expect(meta.diffStorageKey).toBeUndefined();
    expect(meta.diffReleased).toBe(true);
    expect(meta.pixelDifferencePercentage).toBe(3);
    // Baseline history rows are kept.
    expect(await prisma.baseline.count({ where: { websiteId } })).toBe(2);
  });
});

describe("clearWorkspaceHistory", () => {
  it("keeps baselines, deletes other history, nulls every screenshot and marks the pause cleared", async () => {
    const active = await snapshot({ key: "ws/x/shot/a.jpg", linkCount: 2, createdAt: new Date("2026-01-01") });
    const superseded = await snapshot({ key: "ws/x/shot/b.jpg", linkCount: 2, createdAt: new Date("2025-12-01") });
    await snapshot({ key: "ws/x/shot/c.jpg", createdAt: new Date("2026-02-01") });
    await baseline(superseded.id, 1, "SUPERSEDED");
    await baseline(active.id, 2, "ACTIVE");
    await prisma.websiteAutoPause.create({ data: { websiteId, workspaceId, reason: "DORMANT" } });

    const facts = await workspaceClearFacts(prisma, workspaceId);
    expect(facts.busy).toBe(false);
    expect(facts.keepHistory).toEqual([{ scanId: active.scanId, monitoredPageId: pageId }]);
    expect(facts.rowsToChange).toBe(3);

    const result = await clearWorkspaceHistory(prisma, workspaceId, new Date());
    expect(result.snapshotsDeleted).toBe(1);
    const rows = await prisma.pageSnapshot.findMany({ where: { websiteId } });
    expect(rows.map((r) => r.id).sort()).toEqual([active.id, superseded.id].sort());
    expect(rows.every((r) => r.screenshotStorageKey === null)).toBe(true);
    // The active baseline keeps its links file; the superseded one lets it go.
    expect(rows.find((r) => r.id === active.id)?.linkCount).toBe(2);
    expect(rows.find((r) => r.id === superseded.id)?.linkCount).toBeNull();
    expect(await prisma.baseline.count({ where: { websiteId } })).toBe(2);
    expect((await prisma.websiteAutoPause.findUnique({ where: { websiteId } }))?.reason).toBe("DORMANT_CLEARED");
    expect((await prisma.website.findUnique({ where: { id: websiteId } }))?.status).toBe("PAUSED");

    // Nothing left to do on a second run.
    expect((await workspaceClearFacts(prisma, workspaceId)).rowsToChange).toBe(0);
  });

  it("reports a workspace with a scan in flight as busy", async () => {
    await prisma.scan.create({ data: { websiteId, triggerType: "SCHEDULED", status: "RUNNING" } });
    expect((await workspaceClearFacts(prisma, workspaceId)).busy).toBe(true);
  });
});

describe("stillReferencedKeys", () => {
  it("answers from the rows as they are at delete time", async () => {
    const snap = await snapshot({ key: "ws/x/shot/live.jpg", linkCount: 1 });
    const diff = `ws/${workspaceId}/scan/${snap.scanId}/${pageId}/diff.png`;
    await prisma.changeEvent.create({
      data: {
        websiteId,
        scanId: snap.scanId,
        category: "VISUAL",
        changeType: "visual_diff",
        severity: "LOW",
        title: "t",
        description: "d",
        metadata: { diffStorageKey: diff },
      },
    });
    const history = `ws/${workspaceId}/scan/${snap.scanId}/${pageId}/history.json.gz`;
    const refs = await stillReferencedKeys(prisma, {
      screenshotKeys: ["ws/x/shot/live.jpg", "ws/x/shot/gone.jpg"],
      diffKeys: [diff, "ws/x/scan/s/p/diff.png"],
      history: [
        { key: history, scanId: snap.scanId, monitoredPageId: pageId },
        { key: "ws/x/scan/nope/p/history.json.gz", scanId: "nope", monitoredPageId: "p" },
      ],
    });
    expect([...refs].sort()).toEqual(["ws/x/shot/live.jpg", diff, history].sort());
  });
});

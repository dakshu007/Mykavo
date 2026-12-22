/**
 * Integration tests for change-event management against the real database.
 * Covers triage transitions and the baseline-update flow that approves a
 * page's open changes (spec §24, §33).
 */

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { applyChangeAction, keepAlertingAbout, updateBaselineFromSnapshot, updateBaselinesForChange } from "./changes";

const prisma = new PrismaClient();
const RUN = `test-changes-${process.pid}-${Math.floor(process.hrtime()[1])}`;

let websiteId: string;
let pageId: string;

async function newSnapshot(): Promise<string> {
  const scan = await prisma.scan.create({
    data: { websiteId, status: "COMPLETED", triggerType: "SCHEDULED" },
  });
  const snap = await prisma.pageSnapshot.create({
    data: {
      scanId: scan.id,
      monitoredPageId: pageId,
      websiteId,
      url: "https://changes.test/",
      httpStatus: 200,
    },
  });
  return snap.id;
}

async function newChange(currentSnapshotId: string) {
  const scan = await prisma.pageSnapshot.findUnique({
    where: { id: currentSnapshotId },
    select: { scanId: true },
  });
  return prisma.changeEvent.create({
    data: {
      websiteId,
      monitoredPageId: pageId,
      currentSnapshotId,
      scanId: scan!.scanId,
      category: "SEO",
      changeType: "title_changed",
      severity: "MEDIUM",
      title: "Title changed",
      description: "x",
      status: "NEW",
    },
  });
}

beforeEach(async () => {
  await prisma.workspace.deleteMany({ where: { name: RUN } });
  const user = await prisma.user.upsert({
    where: { email: `${RUN}@test.local` },
    create: { id: RUN, name: "Changes Tester", email: `${RUN}@test.local` },
    update: {},
  });
  const workspace = await prisma.workspace.create({ data: { name: RUN, ownerId: user.id } });
  const website = await prisma.website.create({
    data: {
      workspaceId: workspace.id,
      name: "Changes Site",
      url: "https://changes.test/",
      normalizedUrl: `https://changes.test/${RUN}`,
    },
  });
  websiteId = website.id;
  const page = await prisma.monitoredPage.create({
    data: { websiteId, url: "https://changes.test/", normalizedUrl: `https://changes.test/p/${RUN}` },
  });
  pageId = page.id;
});

afterAll(async () => {
  await prisma.workspace.deleteMany({ where: { name: RUN } });
  await prisma.user.deleteMany({ where: { id: RUN } });
  await prisma.$disconnect();
});

describe("applyChangeAction", () => {
  it("transitions through review, approve, ignore, resolve, reopen", async () => {
    const snap = await newSnapshot();
    const change = await newChange(snap);

    expect((await applyChangeAction(prisma, change.id, "review")).status).toBe("REVIEWED");

    const approved = await applyChangeAction(prisma, change.id, "approve");
    expect(approved.status).toBe("APPROVED");
    expect(approved.approvedAt).not.toBeNull();

    expect((await applyChangeAction(prisma, change.id, "ignore")).status).toBe("IGNORED");

    const resolved = await applyChangeAction(prisma, change.id, "resolve");
    expect(resolved.status).toBe("RESOLVED");
    expect(resolved.resolvedAt).not.toBeNull();

    const reopened = await applyChangeAction(prisma, change.id, "reopen");
    expect(reopened.status).toBe("NEW");
    expect(reopened.approvedAt).toBeNull();
    expect(reopened.resolvedAt).toBeNull();
  });
});

describe("updateBaselineFromSnapshot", () => {
  it("promotes the snapshot to baseline v1 and approves the page's open changes", async () => {
    const snap = await newSnapshot();
    const a = await newChange(snap);
    const b = await newChange(snap);
    // one already ignored - should stay ignored, not be re-approved
    const c = await newChange(snap);
    await applyChangeAction(prisma, c.id, "ignore");

    const result = await updateBaselineFromSnapshot(prisma, {
      websiteId,
      monitoredPageId: pageId,
      pageSnapshotId: snap,
      approvedByUserId: RUN,
    });

    expect(result.baselineVersion).toBe(1);
    expect(result.approvedChanges).toBe(2); // a and b, not c

    const active = await prisma.baseline.findFirst({
      where: { monitoredPageId: pageId, status: "ACTIVE" },
    });
    expect(active?.pageSnapshotId).toBe(snap);

    expect((await prisma.changeEvent.findUnique({ where: { id: a.id } }))!.status).toBe("APPROVED");
    expect((await prisma.changeEvent.findUnique({ where: { id: b.id } }))!.status).toBe("APPROVED");
    expect((await prisma.changeEvent.findUnique({ where: { id: c.id } }))!.status).toBe("IGNORED");
  });

  it("bumps to v2 and supersedes when a baseline already exists", async () => {
    const snap1 = await newSnapshot();
    await updateBaselineFromSnapshot(prisma, {
      websiteId,
      monitoredPageId: pageId,
      pageSnapshotId: snap1,
      approvedByUserId: RUN,
    });
    const snap2 = await newSnapshot();
    const result = await updateBaselineFromSnapshot(prisma, {
      websiteId,
      monitoredPageId: pageId,
      pageSnapshotId: snap2,
      approvedByUserId: RUN,
    });
    expect(result.baselineVersion).toBe(2);
    const active = await prisma.baseline.count({
      where: { monitoredPageId: pageId, status: "ACTIVE" },
    });
    expect(active).toBe(1);
  });
});

describe("updateBaselinesForChange", () => {
  async function secondPage() {
    const page = await prisma.monitoredPage.create({
      data: { websiteId, url: "https://changes.test/two", normalizedUrl: "https://changes.test/two" },
    });
    const scan = await prisma.scan.create({ data: { websiteId, status: "COMPLETED", triggerType: "SCHEDULED" } });
    const snap = await prisma.pageSnapshot.create({
      data: { scanId: scan.id, monitoredPageId: page.id, websiteId, url: page.url, httpStatus: 200 },
    });
    return { page: page.id, snap: snap.id };
  }

  it("moves every page of a change on several pages, and approves the change itself", async () => {
    const one = await newSnapshot();
    const two = await secondPage();
    const other = await newChange(one);
    const grouped = await prisma.changeEvent.update({ where: { id: (await newChange(one)).id }, data: { monitoredPageId: null } });

    const result = await updateBaselinesForChange(prisma, {
      changeId: grouped.id,
      websiteId,
      approvedByUserId: RUN,
      targets: [
        { monitoredPageId: pageId, pageSnapshotId: one },
        { monitoredPageId: two.page, pageSnapshotId: two.snap },
      ],
    });

    expect(result).toEqual({ baselineVersion: 1, approvedChanges: 2, pagesBaselined: 2 });
    for (const id of [other.id, grouped.id]) {
      expect((await prisma.changeEvent.findUnique({ where: { id } }))!.status).toBe("APPROVED");
    }
  });

  it("refuses failed snapshots and snapshots of another page", async () => {
    const snap = await newSnapshot();
    const two = await secondPage();
    const change = await newChange(snap);
    await prisma.pageSnapshot.update({ where: { id: snap }, data: { errorCode: "NAVIGATION_TIMEOUT" } });
    const run = (targets: { monitoredPageId: string; pageSnapshotId: string }[]) =>
      updateBaselinesForChange(prisma, { changeId: change.id, websiteId, approvedByUserId: RUN, targets });

    expect(await run([{ monitoredPageId: pageId, pageSnapshotId: snap }])).toBeNull();
    expect(await run([{ monitoredPageId: pageId, pageSnapshotId: two.snap }])).toBeNull();
    expect((await prisma.changeEvent.findUnique({ where: { id: change.id } }))!.status).toBe("NEW");
  });
});

describe("keepAlertingAbout", () => {
  it("gives the change its real severity back and remembers to keep alerting", async () => {
    const change = await newChange(await newSnapshot());
    const quiet = await prisma.changeEvent.update({
      where: { id: change.id },
      data: { severity: "LOW", metadata: { learned: { reason: "approved", times: 3, from: "HIGH" }, service: "Hotjar" } },
    });
    const loud = await keepAlertingAbout(prisma, quiet, "HIGH");
    expect(loud.severity).toBe("HIGH");
    expect(loud.metadata).toEqual({ service: "Hotjar", keepAlerting: true });
  });
});

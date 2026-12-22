/**
 * Change-event management (spec §24, §33). Triage transitions and the
 * baseline-update flow that accepts a page's current state as the new normal.
 * Shared so the API routes and any future automation apply identical rules.
 */

import type { Prisma, PrismaClient, ChangeEvent, ChangeSeverity, ChangeStatus } from "@prisma/client";
import { setSnapshotAsBaseline } from "./baseline";

/** Statuses a user can still act on (an "open" change). */
export const OPEN_STATUSES: ChangeStatus[] = ["NEW", "REVIEWED"];

export type ChangeAction = "review" | "approve" | "ignore" | "resolve" | "reopen";

/**
 * The update payload for a triage action - status plus the timestamp fields
 * that status implies. Shared by the single-change PATCH and the bulk route so
 * both apply identical transitions.
 */
export function changeActionData(
  action: ChangeAction,
  now: Date = new Date(),
): Partial<Pick<ChangeEvent, "approvedAt" | "resolvedAt">> &
  Pick<ChangeEvent, "status"> {
  switch (action) {
    case "review":
      return { status: "REVIEWED" };
    case "approve":
      return { status: "APPROVED", approvedAt: now };
    case "ignore":
      return { status: "IGNORED" };
    case "resolve":
      return { status: "RESOLVED", resolvedAt: now };
    case "reopen":
      return { status: "NEW", approvedAt: null, resolvedAt: null };
  }
}

/** Apply a triage action to a single change event. Pure status transition. */
export async function applyChangeAction(
  prisma: PrismaClient,
  changeId: string,
  action: ChangeAction,
): Promise<ChangeEvent> {
  return prisma.changeEvent.update({
    where: { id: changeId },
    data: changeActionData(action),
  });
}

/**
 * Promote a page's current snapshot to its new baseline and accept every open
 * change on that page (they are now the baseline, so no longer a difference).
 * This is the "Update baseline" / "approve expected change" flow (spec §24).
 *
 * Returns the number of change events approved.
 */
export async function updateBaselineFromSnapshot(
  prisma: PrismaClient,
  params: {
    websiteId: string;
    monitoredPageId: string;
    pageSnapshotId: string;
    approvedByUserId: string;
  },
): Promise<{ baselineVersion: number; approvedChanges: number }> {
  const baseline = await setSnapshotAsBaseline(prisma, params);

  const approved = await prisma.changeEvent.updateMany({
    where: {
      monitoredPageId: params.monitoredPageId,
      status: { in: OPEN_STATUSES },
    },
    data: { status: "APPROVED", approvedAt: new Date() },
  });

  return { baselineVersion: baseline.version, approvedChanges: approved.count };
}

/** One page to move to what a scan captured. */
export interface BaselineTarget {
  monitoredPageId: string;
  pageSnapshotId: string;
}

/**
 * "Update baseline" on a change, which is on one page or, when the same thing
 * happened on several, on each of them. Only snapshots of this website's own
 * pages that were captured without an error count. Null when none do.
 */
export async function updateBaselinesForChange(
  prisma: PrismaClient,
  params: { changeId: string; websiteId: string; targets: BaselineTarget[]; approvedByUserId: string },
): Promise<{ baselineVersion: number; approvedChanges: number; pagesBaselined: number } | null> {
  const usable = await prisma.pageSnapshot.findMany({
    where: { id: { in: params.targets.map((t) => t.pageSnapshotId) }, websiteId: params.websiteId, errorCode: null },
    select: { id: true, monitoredPageId: true },
  });
  const pageOf = new Map(usable.map((s) => [s.id, s.monitoredPageId]));
  const result = { baselineVersion: 0, approvedChanges: 0, pagesBaselined: 0 };
  for (const target of params.targets) {
    if (pageOf.get(target.pageSnapshotId) !== target.monitoredPageId) continue;
    const { baselineVersion, approvedChanges } = await updateBaselineFromSnapshot(prisma, {
      websiteId: params.websiteId,
      ...target,
      approvedByUserId: params.approvedByUserId,
    });
    result.baselineVersion = Math.max(result.baselineVersion, baselineVersion);
    result.approvedChanges += approvedChanges;
    result.pagesBaselined++;
  }
  if (result.pagesBaselined === 0) return null;
  // A change on several pages has no page of its own, so it is not among them.
  const own = await prisma.changeEvent.updateMany({
    where: { id: params.changeId, status: { in: OPEN_STATUSES } },
    data: { status: "APPROVED", approvedAt: new Date() },
  });
  result.approvedChanges += own.count;
  return result;
}

/**
 * "Alert me about this again" on a change MyKavo had turned down: its real
 * severity back, and a mark that keeps this kind of change on this page
 * alerting from now on (learnFrom in @mykavo/comparison-engine).
 */
export async function keepAlertingAbout(
  prisma: PrismaClient,
  change: { id: string; metadata: unknown },
  severity: ChangeSeverity,
): Promise<ChangeEvent> {
  const { learned: _learned, ...metadata } = (change.metadata ?? {}) as Record<string, unknown>;
  return prisma.changeEvent.update({
    where: { id: change.id },
    data: {
      ...changeActionData("reopen"),
      severity,
      metadata: { ...metadata, keepAlerting: true } as Prisma.InputJsonObject,
    },
  });
}

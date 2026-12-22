import { NextResponse } from "next/server";
import { applyChangeAction, prisma, updateBaselinesForChange } from "@mykavo/database";
import { getApiContext, requireRole } from "@/lib/api-auth";
import { baselineTargets } from "@/lib/change-pages";
import { logger } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

/**
 * Approve an entire scan (spec §24): for every page in the scan that produced
 * a successful snapshot, promote that snapshot to the new baseline and approve
 * the page's open changes. Use after an intentional site-wide change.
 */
export async function POST(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  const { id } = await params;
  const scan = await prisma.scan.findFirst({
    where: { id, website: { workspaceId: ctx.workspace.id } },
    select: { id: true, websiteId: true },
  });
  if (!scan) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Only pages that actually have an open change need re-baselining: a
  // change's own page, or each page of a change found on several. Site-wide
  // changes (robots.txt, sitemap) have no baseline to move.
  const open = await prisma.changeEvent.findMany({
    where: { scanId: id, status: { in: ["NEW", "REVIEWED"] } },
    select: { id: true, monitoredPageId: true, currentSnapshotId: true, metadata: true },
  });

  const done = new Set<string>();
  let approvedChanges = 0;
  for (const change of open) {
    const all = baselineTargets(change);
    if (all.length === 0) continue;
    const targets = all.filter((t) => !done.has(t.monitoredPageId));
    if (targets.length > 0) {
      const result = await updateBaselinesForChange(prisma, {
        changeId: change.id,
        websiteId: scan.websiteId,
        targets,
        approvedByUserId: ctx.userId,
      });
      if (!result) continue;
      approvedChanges += result.approvedChanges;
      for (const t of targets) done.add(t.monitoredPageId);
    } else if (!change.monitoredPageId) {
      // Every page it was on has just moved to what this scan saw.
      await applyChangeAction(prisma, change.id, "approve");
      approvedChanges++;
    }
  }
  const pagesBaselined = done.size;

  logger.info("scan approved", {
    workspaceId: ctx.workspace.id,
    scanId: id,
    pagesBaselined,
    approvedChanges,
  });
  return NextResponse.json({ pagesBaselined, approvedChanges });
}

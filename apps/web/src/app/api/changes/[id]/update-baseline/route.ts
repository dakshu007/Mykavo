import { NextResponse } from "next/server";
import { prisma, updateBaselinesForChange } from "@mykavo/database";
import { getApiContext, requireRole } from "@/lib/api-auth";
import { baselineTargets } from "@/lib/change-pages";
import { logger } from "@/lib/logger";
import { trackChangeDecision } from "@/lib/change-tracking";

type Params = { params: Promise<{ id: string }> };

/**
 * Accept a page's current state as the new baseline (spec §24). Promotes the
 * change's current snapshot to the ACTIVE baseline and approves every open
 * change on that page.
 */
export async function POST(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  const { id } = await params;
  const change = await prisma.changeEvent.findFirst({
    where: { id, website: { workspaceId: ctx.workspace.id } },
    select: {
      websiteId: true,
      monitoredPageId: true,
      currentSnapshotId: true,
      metadata: true,
    },
  });
  if (!change) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Site-wide changes (robots.txt / sitemap) have no page or baseline to update.
  const targets = baselineTargets(change);
  if (!change.monitoredPageId && targets.length === 0) {
    return NextResponse.json(
      { error: "Site-wide changes have no page baseline to update. Mark it reviewed instead." },
      { status: 400 },
    );
  }

  const result = await updateBaselinesForChange(prisma, {
    websiteId: change.websiteId,
    changeId: id,
    targets,
    approvedByUserId: ctx.userId,
  });
  if (!result) {
    return NextResponse.json(
      { error: "This change has no successful snapshot to use as a baseline." },
      { status: 400 },
    );
  }

  logger.info("baseline updated from change", {
    workspaceId: ctx.workspace.id,
    changeId: id,
    baselineVersion: result.baselineVersion,
    approvedChanges: result.approvedChanges,
  });
  trackChangeDecision({ workspaceId: ctx.workspace.id, changeIds: [id], decision: "update_baseline", surface: "baseline" });
  return NextResponse.json(result);
}

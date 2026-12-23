import { NextResponse } from "next/server";
import { prisma, type ChangeSeverity } from "@mykavo/database";
import { BRIEFING_SEVERITIES, buildBriefing } from "@/lib/ask/briefing";
import { loadKeywordTeaser } from "@/lib/ask/keyword-data";
import { jsonError } from "@/lib/ask/server";
import { getSession, resolveCurrentMembership } from "@/lib/session";

/** How this workspace's sites are doing, for Ask Kavo's first screen. Reads only; no AI. */
export async function GET() {
  const session = await getSession();
  const membership = session ? await resolveCurrentMembership(session.user.id) : null;
  if (!membership) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const website = { workspaceId: membership.workspace.id };
  const open = { status: "NEW" as const, severity: { in: BRIEFING_SEVERITIES }, website: { ...website, status: { not: "PAUSED" as const } } };

  const [websites, grouped, incidents, topChanges, audits] = await Promise.all([
    prisma.website.findMany({ where: website, select: { id: true, url: true, status: true, lastScanAt: true } }),
    prisma.changeEvent.groupBy({ by: ["websiteId", "severity"], where: open, _count: { _all: true } }),
    prisma.healthIncident.findMany({ where: { kind: "DOWN", resolvedAt: null, website }, select: { websiteId: true } }),
    // Each website's most severe open change. MEDIUM and up is BRIEFING_SEVERITIES; the enum is declared in order.
    prisma.$queryRaw<{ id: string; websiteId: string; title: string; severity: ChangeSeverity; detectedAt: Date }[]>`
      select distinct on (c."websiteId") c.id, c."websiteId", c.title, c.severity, c."detectedAt"
      from change_event c join website w on w.id = c."websiteId"
      where w."workspaceId" = ${membership.workspace.id} and w.status <> 'PAUSED'
        and c.status = 'NEW' and c.severity >= 'MEDIUM'
      order by c."websiteId", c.severity desc, c."detectedAt" desc`,
    prisma.$queryRaw<{ websiteId: string; healthScore: number | null }[]>`
      select distinct on (a."websiteId") a."websiteId", a."healthScore"
      from site_audit a join website w on w.id = a."websiteId"
      where w."workspaceId" = ${membership.workspace.id} and a.status = 'COMPLETED'
      order by a."websiteId", a."completedAt" desc nulls last`,
  ]);

  const keywords = await loadKeywordTeaser(websites).catch(() => null);

  return NextResponse.json(
    {
      ...buildBriefing({
      websites,
      openChanges: grouped.map((g) => ({ websiteId: g.websiteId, severity: g.severity, count: g._count._all })),
      downWebsiteIds: incidents.map((i) => i.websiteId),
      topChanges,
      audits,
      canApprove: membership.role !== "VIEWER",
      }),
      ...(keywords ? { keywords } : {}),
    },
    // Coming back to the first screen within a minute costs nothing.
    { headers: { "cache-control": "private, max-age=60" } },
  );
}

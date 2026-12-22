import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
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

  const [websites, grouped, incidents, topChanges] = await Promise.all([
    prisma.website.findMany({ where: website, select: { id: true, url: true, status: true, lastScanAt: true } }),
    prisma.changeEvent.groupBy({ by: ["websiteId", "severity"], where: open, _count: { _all: true } }),
    prisma.healthIncident.findMany({ where: { kind: "DOWN", resolvedAt: null, website }, select: { websiteId: true } }),
    prisma.changeEvent.findMany({
      where: open,
      orderBy: [{ severity: "desc" }, { detectedAt: "desc" }],
      take: 3,
      select: { id: true, websiteId: true, title: true, severity: true, detectedAt: true },
    }),
  ]);

  const keywords = await loadKeywordTeaser(websites).catch(() => null);

  return NextResponse.json(
    {
      ...buildBriefing({
      websites,
      openChanges: grouped.map((g) => ({ websiteId: g.websiteId, severity: g.severity, count: g._count._all })),
      downWebsiteIds: incidents.map((i) => i.websiteId),
      topChanges,
      }),
      ...(keywords ? { keywords } : {}),
    },
    // Coming back to the first screen within a minute costs nothing.
    { headers: { "cache-control": "private, max-age=60" } },
  );
}

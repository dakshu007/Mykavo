import { prisma } from "@mykavo/database";
import { hostOf } from "@/lib/ask/briefing";
import { buildSeoPlan, trafficByPage } from "@/lib/ask/seo-plan";
import type { SeoBoardData, SeoPlan, SeoSite } from "@/lib/ask/ui-seo";
import { getWorkspacePlan } from "@/lib/billing/subscription";
import { AUDIT_STALE_MS, auditsUsedToday } from "@/lib/site-audit-start";

/**
 * Loading for the SEO Engineer and Kavo's audit tool: the newest finished
 * audit as a plan, ranked with the site's stored Google traffic. Reads only,
 * inside the caller's workspace, and no AI.
 */

const auditColumns = {
  id: true,
  completedAt: true,
  healthScore: true,
  pagesCrawled: true,
  urlsDiscovered: true,
  errorCount: true,
  warningCount: true,
  noticeCount: true,
  pagesWithErrors: true,
  stoppedReason: true,
  issues: true,
} as const;

/** The newest finished audit of one site and its plan, or null when there is none. The caller has checked the site is theirs. */
export async function loadSeoPlan(websiteId: string) {
  const [audits, pages] = await Promise.all([
    prisma.siteAudit.findMany({
      where: { websiteId, status: "COMPLETED" },
      orderBy: { completedAt: "desc" },
      take: 2,
      select: auditColumns,
    }),
    prisma.gscDimensionRow.findMany({
      where: { websiteId, dimension: "PAGE", period: "CURRENT" },
      select: { key: true, clicks: true, impressions: true },
    }),
  ]);
  const [audit, before] = audits;
  if (!audit) return null;
  const traffic = trafficByPage(pages.map((p) => ({ page: p.key, clicks: p.clicks, impressions: p.impressions })));
  const plan: SeoPlan = buildSeoPlan(audit, before ?? null, traffic);
  return { audit, scoreBefore: before?.healthScore ?? null, plan, usesTraffic: traffic.size > 0 };
}

export async function loadSeoBoard(params: {
  workspaceId: string;
  canRun: boolean;
  /** The site to show; the one audited last otherwise. */
  websiteId: string | null;
}): Promise<SeoBoardData> {
  const [websites, plan, used] = await Promise.all([
    prisma.website.findMany({
      where: { workspaceId: params.workspaceId },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: {
        id: true,
        url: true,
        siteAudits: {
          where: { status: "COMPLETED" },
          orderBy: { completedAt: "desc" },
          take: 1,
          select: { healthScore: true, completedAt: true },
        },
      },
    }),
    getWorkspacePlan(params.workspaceId),
    auditsUsedToday(params.workspaceId),
  ]);
  const at = (w: (typeof websites)[number]) => w.siteAudits[0]?.completedAt?.getTime() ?? 0;
  websites.sort((a, b) => at(b) - at(a));
  const sites = websites.map(
    (w): SeoSite => ({ id: w.id, host: hostOf(w.url), score: w.siteAudits[0]?.healthScore ?? null, audited: w.siteAudits.length > 0 }),
  );
  const site = sites.find((s) => s.id === params.websiteId) ?? sites[0] ?? null;
  const limit = plan.limits.siteAuditsPerDay;
  const base = { sites, site, canRun: params.canRun, audits: { used, limit: Number.isFinite(limit) ? limit : null } };
  if (!site) return { ...base, running: null, audit: null, plan: null, scores: [], failed: false, usesTraffic: false };

  const [latest, found, history] = await Promise.all([
    prisma.siteAudit.findFirst({
      where: { websiteId: site.id },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, createdAt: true, pagesCrawled: true, urlsDiscovered: true },
    }),
    loadSeoPlan(site.id),
    prisma.siteAudit.findMany({
      where: { websiteId: site.id, status: "COMPLETED", healthScore: { not: null } },
      orderBy: { completedAt: "desc" },
      take: 10,
      select: { healthScore: true },
    }),
  ]);
  const open = latest && (latest.status === "QUEUED" || latest.status === "RUNNING") ? latest : null;
  const stale = open !== null && Date.now() - open.createdAt.getTime() > AUDIT_STALE_MS;
  return {
    ...base,
    running:
      open && !stale
        ? {
            id: open.id,
            state: open.status === "RUNNING" ? "running" : "queued",
            pagesCrawled: open.pagesCrawled,
            // It reads no more than the plan's crawl size, however many it finds.
            pagesFound: Math.min(open.urlsDiscovered, plan.limits.siteAuditPages),
          }
        : null,
    audit: found
      ? {
          id: found.audit.id,
          completedAt: found.audit.completedAt?.toISOString() ?? null,
          score: found.audit.healthScore,
          pagesCrawled: found.audit.pagesCrawled,
          errors: found.audit.errorCount,
          warnings: found.audit.warningCount,
          notices: found.audit.noticeCount,
          stoppedReason: found.audit.stoppedReason,
        }
      : null,
    plan: found?.plan ?? null,
    scores: history.map((h) => h.healthScore!).reverse(),
    failed: latest?.status === "FAILED" || stale,
    usesTraffic: found?.usesTraffic ?? false,
  };
}

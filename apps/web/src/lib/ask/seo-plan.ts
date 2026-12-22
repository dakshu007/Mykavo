import {
  AUDIT_CHECKS,
  LEAD_WITH,
  NEVER_LEAD,
  SEVERITY_ORDER,
  auditImpactOf,
  summarizeImpact,
  type AuditIssueGroup,
} from "@mykavo/seo-audit";
import { pageKey } from "@/lib/ask/keyword-board";
import type { SeoArea, SeoFix, SeoFixed, SeoPlan } from "@/lib/ask/ui-seo";

/**
 * Turns a Site Audit into a plan: what to fix first, and what changed since
 * the audit before. Pure and deterministic, so the same audit always gives the
 * same order and every position can be explained:
 *
 *   how serious the issue is, raised by how many pages it affects, by how
 *   much Google traffic those pages get, and when it can hide a page from
 *   search altogether.
 *
 * Severity sets the scale, so a notice never outranks an error. A warning can,
 * but only when it sits on the pages that bring the visitors.
 */

const BASE: Record<string, number> = { ERROR: 100, WARNING: 45, NOTICE: 10 };
const MAX_EXAMPLES = 5;

export interface PageTraffic {
  clicks: number;
  impressions: number;
}

/** Google traffic by page, keyed the way audits and Search Console agree on. */
export function trafficByPage(rows: readonly { page: string; clicks: number; impressions: number }[]): Map<string, PageTraffic> {
  const map = new Map<string, PageTraffic>();
  for (const r of rows) {
    const key = pageKey(r.page);
    if (!key) continue;
    const had = map.get(key);
    map.set(key, { clicks: (had?.clicks ?? 0) + r.clicks, impressions: (had?.impressions ?? 0) + r.impressions });
  }
  return map;
}

/** The issues column as groups we know; anything else in it is ignored. */
export function auditGroups(issues: unknown): AuditIssueGroup[] {
  if (!Array.isArray(issues)) return [];
  return (issues as AuditIssueGroup[])
    .filter((g) => g && typeof g.checkId === "string" && AUDIT_CHECKS[g.checkId])
    .map((g) => ({
      checkId: g.checkId,
      count: typeof g.count === "number" ? g.count : 0,
      urls: Array.isArray(g.urls) ? g.urls.filter((u) => u && typeof u.url === "string") : [],
    }));
}

export interface AuditForPlan {
  issues: unknown;
  pagesCrawled: number;
  stoppedReason: string | null;
}

/**
 * Whether "it is gone" can be believed. A crawl that was blocked, or that
 * reached far fewer pages than the one before, misses issues it never saw.
 */
export function comparable(now: AuditForPlan, before: AuditForPlan | null): before is AuditForPlan {
  if (!before) return false;
  if (now.stoppedReason === "blocked" || before.stoppedReason === "blocked") return false;
  return before.pagesCrawled > 0 && now.pagesCrawled >= before.pagesCrawled * 0.8;
}

export function buildSeoPlan(now: AuditForPlan, before: AuditForPlan | null, traffic: ReadonlyMap<string, PageTraffic>): SeoPlan {
  const groups = auditGroups(now.issues);
  const compare = comparable(now, before);
  const earlier = new Map(compare ? auditGroups(before.issues).map((g) => [g.checkId, g]) : []);
  let totalClicks = 0;
  let totalViews = 0;
  for (const t of traffic.values()) {
    totalClicks += t.clicks;
    totalViews += t.impressions;
  }

  const ranked = groups.map((g) => {
    const def = AUDIT_CHECKS[g.checkId]!;
    const impact = auditImpactOf(g.checkId);
    const seen = new Set<string>();
    let clicks = 0;
    let impressions = 0;
    const examples = g.urls.map((u) => {
      const key = pageKey(u.url);
      const t = key ? traffic.get(key) : undefined;
      if (t && key && !seen.has(key)) {
        seen.add(key);
        clicks += t.clicks;
        impressions += t.impressions;
      }
      return {
        url: u.url,
        ...(u.detail ? { detail: String(u.detail) } : {}),
        ...(Array.isArray(u.foundOn) && u.foundOn.length > 0 ? { foundOn: u.foundOn.slice(0, 3).map(String) } : {}),
        ...(t ? { clicks: t.clicks, impressions: t.impressions } : {}),
      };
    });
    // The pages people actually visit first; otherwise the audit's own order.
    examples.sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0) || (b.impressions ?? 0) - (a.impressions ?? 0));

    const reach = now.pagesCrawled > 0 ? Math.min(1, g.count / now.pagesCrawled) : 0;
    // Clicks count most; a site Google shows but nobody clicks still has views.
    const share = totalClicks > 0 ? clicks / totalClicks : totalViews > 0 ? (impressions / totalViews) * 0.5 : 0;
    const hides = NEVER_LEAD.has(g.checkId) ? 0.3 : LEAD_WITH.includes(g.checkId) ? 1.25 : 1;
    const score = (BASE[def.severity] ?? 10) * (1 + reach * 0.5 + share * 1.5) * hides;

    const was = earlier.get(g.checkId)?.count ?? 0;
    const fix: SeoFix = {
      checkId: g.checkId,
      title: def.title,
      category: def.category,
      severity: def.severity,
      pages: g.count,
      means: def.explain,
      costs: impact.costs,
      fix: def.fix,
      hurts: [...impact.hurts] as SeoArea[],
      clicks,
      impressions,
      since: !compare ? null : was === 0 ? "new" : g.count > was ? "worse" : g.count < was ? "better" : "same",
      pagesBefore: compare && was > 0 ? was : null,
      examples: examples.slice(0, MAX_EXAMPLES),
    };
    return { fix, score };
  });
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      SEVERITY_ORDER[b.fix.severity] - SEVERITY_ORDER[a.fix.severity] ||
      b.fix.pages - a.fix.pages ||
      a.fix.checkId.localeCompare(b.fix.checkId),
  );

  const current = new Set(groups.map((g) => g.checkId));
  const fixed: SeoFixed[] = [...earlier.values()]
    // Our own request failing once and not again is nobody's repair.
    .filter((g) => g.count > 0 && !current.has(g.checkId) && !NEVER_LEAD.has(g.checkId))
    .map((g) => ({
      checkId: g.checkId,
      title: AUDIT_CHECKS[g.checkId]!.title,
      severity: AUDIT_CHECKS[g.checkId]!.severity,
      pages: g.count,
    }))
    .sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] || b.pages - a.pages);

  const areas = summarizeImpact(groups);
  return {
    fixes: ranked.map((r) => r.fix),
    fixed,
    impact: { visitors: areas.visitors.issues, sales: areas.sales.issues, trust: areas.trust.issues, ai: areas.ai.issues },
  };
}

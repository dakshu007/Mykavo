import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { prisma } from "@mykavo/database";
import { safeFetch, UnsafeUrlError } from "@/lib/security/ssrf";
import { parseUrlInput } from "@/lib/url";
import { extractMetaTags, buildMetaChecklist } from "@/lib/tools/meta-tags";
import { buildHeadingsReport } from "@/lib/tools/headings";
import { analyzeAnalyticsTags } from "@/lib/tools/analytics-tags";
import { extractScripts } from "@/lib/tools/snapshot";
import { buildStructuredDataReport } from "@/lib/tools/structured-data";
import { analyzeShopify } from "@/lib/tools/shopify-detect";
import { detectPlugins, detectWordPressSignals } from "@/lib/tools/wordpress-detect";
import { extractLinks, siteHost } from "@/lib/tools/broken-links";
import { followRedirectChain } from "@/lib/tools/redirect-chain";
import {
  isAllowed,
  parseRobotsTxt,
  robotsPath,
  robotsStatusEffect,
  robotsTxtUrl,
  ROBOTS_TEST_AGENTS,
} from "@/lib/tools/robots-txt";
import { SAFE_FETCH_USER_MESSAGES } from "@/lib/tools/user-messages";
import { AUDIT_CHECKS, SEVERITY_ORDER, auditImpactOf, type AuditIssueGroup } from "@mykavo/seo-audit";
import { getWorkspacePlan } from "@/lib/billing/subscription";
import { coverageOf, pageKey, visibleText, type PageText } from "@/lib/ask/keyword-board";
import type { KeywordKind } from "@/lib/ask/ui-keywords";
import { loadKeywordGroups, searchState } from "@/lib/ask/keyword-data";
import { FREE_VISIBLE_OPPORTUNITIES } from "@/lib/keywords/striking";
export { toolActivityLabel } from "@/lib/ask/tool-labels";

/**
 * Ask Kavo's tools: what the model may look at. Every website fetch goes
 * through safeFetch (the SSRF pipeline every MyKavo scanner uses), so the
 * model can never reach private addresses whatever URL it is given. The
 * user's own MyKavo data is read only inside their workspace.
 *
 * Results are compact JSON, capped in size when they are made (never trimmed
 * later: the conversation is replayed unchanged on every turn).
 */

/** Largest tool result sent back to the model, in characters. */
export const MAX_RESULT_CHARS = 14_000;

export interface AskToolContext {
  workspaceId: string;
}

export interface AskToolResult {
  /** JSON text for the model. */
  content: string;
  isError: boolean;
}

const urlInput = z.object({ url: z.string().trim().min(1).max(2048) });
const changesInput = z.object({
  website_id: z.string().trim().min(1).max(64),
  limit: z.number().int().min(1).max(30).optional(),
});
const noInput = z.object({});
const changeInput = z.object({ change_id: z.string().trim().min(1).max(64) });
const auditInput = z.object({ website: z.string().trim().min(1).max(300) });
const trafficInput = z.object({
  website_id: z.string().trim().min(1).max(64),
  days: z.number().int().min(7).max(45).optional(),
});

const keywordInput = z.object({
  website: z.string().trim().min(1).max(300),
  page: z.string().trim().min(1).max(2048).optional(),
});

/** Tool definitions, in a fixed order so the request prefix stays cacheable. */
export const ASK_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "audit_page",
    description:
      "Fetch one public web page and report what matters for SEO and conversions: HTTP status and redirects, response time and size, title, meta description, canonical, robots meta, headings (H1 count and issues), structured data types and errors, analytics and tag manager tags, third-party scripts, internal and external link counts, and the platform (WordPress plugins, Shopify theme and apps). Use it first for any question about a site, and again for any other page the user mentions.",
    input_schema: {
      type: "object",
      properties: { url: { type: "string", description: "The page to audit, e.g. https://example.com/pricing" } },
      required: ["url"],
    },
    eager_input_streaming: true,
  },
  {
    name: "check_robots_txt",
    description:
      "Read a site's robots.txt and report whether Googlebot, Bingbot and the main AI crawlers may crawl the given page, which rule decides it, whether a Sitemap is declared, and any dangerous rules (the whole site blocked, CSS or JS blocked).",
    input_schema: {
      type: "object",
      properties: { url: { type: "string", description: "Any page on the site; its path is the one tested." } },
      required: ["url"],
    },
    eager_input_streaming: true,
  },
  {
    name: "check_redirects",
    description:
      "Follow a URL's redirect chain hop by hop and report each status code, the final URL, loops and chains that are too long. Use it for www/non-www, http/https and moved-page questions.",
    input_schema: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"],
    },
    eager_input_streaming: true,
  },
  {
    name: "list_my_websites",
    description:
      "List the websites this user monitors with MyKavo: name, URL, status and last scan time, with each website's id for get_recent_changes. Use it when the user asks about 'my site' without a URL, or about their monitoring.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "get_recent_changes",
    description:
      "Read the most recent changes MyKavo detected on one of the user's monitored websites (newest first): severity, category, title, page, previous and current values, status and when it was detected. Use it to explain a drop in traffic or a problem, since a recent change is often the cause.",
    input_schema: {
      type: "object",
      properties: {
        website_id: { type: "string", description: "An id from list_my_websites." },
        limit: { type: "integer", minimum: 1, maximum: 30, description: "How many changes, default 15." },
      },
      required: ["website_id"],
    },
    eager_input_streaming: true,
  },
  {
    name: "get_change",
    description:
      "Read one change MyKavo detected, by its id: what changed, on which page, the previous and current values, severity, status, when it was detected, and the other changes found in the same scan. Use it when the user asks about a specific change (their message includes a change id).",
    input_schema: {
      type: "object",
      properties: { change_id: { type: "string" } },
      required: ["change_id"],
    },
    eager_input_streaming: true,
  },
  {
    name: "get_search_traffic",
    description:
      "Read Google Search Console traffic for one of the user's monitored websites (when Search Console is connected): clicks, impressions, CTR and average position for the last N days against the N days before, the day-by-day clicks, and the pages that lost or gained the most clicks. Combine it with get_recent_changes to explain a traffic drop: line up the date traffic fell with the changes detected just before it.",
    input_schema: {
      type: "object",
      properties: {
        website_id: { type: "string", description: "An id from list_my_websites." },
        days: { type: "integer", minimum: 7, maximum: 45, description: "Length of each period, default 28." },
      },
      required: ["website_id"],
    },
    eager_input_streaming: true,
  },
  {
    name: "get_site_audit",
    description:
      "Read the latest completed MyKavo Site Audit (a technical SEO crawl of the whole site) for one of the user's websites: health score, pages crawled, error, warning and notice counts, and every issue found, most important first, with what it means, what it can cost, how to fix it, how many pages it affects and example URLs (with the pages that link to them). Use it first whenever the user mentions their site audit or asks to fix audit issues.",
    input_schema: {
      type: "object",
      properties: {
        website: { type: "string", description: "A website id from list_my_websites, or the site's domain or name, e.g. example.com." },
      },
      required: ["website"],
    },
    eager_input_streaming: true,
  },
  {
    name: "get_keywords",
    description:
      "Read the Google searches one of the user's websites already shows up for, from Search Console (last 28 days). Without a page: three ranked lists, 'close' (positions 8 to 20, a stronger page can reach the top), 'unclicked' (near the top but few people click, so the title and description need work) and 'slipping' (lost clicks or places against the 28 days before), each with the page that ranks. With a page: every search that page shows up for, and where each search's words appear on the live page (title, description, H1, headings) and which are missing. Use it for keyword analysis, 'what should I improve', ranking higher, and before suggesting any title, heading or content change to a page.",
    input_schema: {
      type: "object",
      properties: {
        website: { type: "string", description: "A website id from list_my_websites, or the site's domain or name, e.g. example.com." },
        page: { type: "string", description: "A page of that site, to see every search it shows up for and compare them with what the page says." },
      },
      required: ["website"],
    },
    eager_input_streaming: true,
  },
];

function ok(value: unknown): AskToolResult {
  let content = JSON.stringify(value);
  if (content.length > MAX_RESULT_CHARS) {
    content = JSON.stringify({ truncated: true, partial: content.slice(0, MAX_RESULT_CHARS - 200) });
  }
  return { content, isError: false };
}

function fail(message: string): AskToolResult {
  return { content: JSON.stringify({ error: message }), isError: true };
}

function cap<T>(items: T[], n: number): T[] {
  return items.length > n ? items.slice(0, n) : items;
}

async function auditPage(rawUrl: string): Promise<AskToolResult> {
  const parsed = parseUrlInput(rawUrl);
  if (!parsed) return fail("That is not a valid URL.");
  const fetched = await safeFetch(parsed.href, { timeoutMs: 15_000 });
  const html = fetched.body;
  const base = { url: parsed.href, finalUrl: fetched.finalUrl, httpStatus: fetched.status, html };

  const tags = extractMetaTags(html);
  const headings = buildHeadingsReport(base);
  const analytics = analyzeAnalyticsTags(html);
  const scripts = extractScripts(html, fetched.finalUrl);
  const structured = buildStructuredDataReport(base);
  const shopify = analyzeShopify(html, fetched.finalUrl);
  const wp = detectWordPressSignals(html);
  const links = extractLinks(html, fetched.finalUrl);
  const host = siteHost(new URL(fetched.finalUrl));
  const internal = links.filter((l) => {
    try {
      return siteHost(new URL(l.url)) === host;
    } catch {
      return false;
    }
  }).length;

  return ok({
    url: parsed.href,
    finalUrl: fetched.finalUrl,
    httpStatus: fetched.status,
    redirects: fetched.redirectChain,
    responseTimeMs: fetched.responseTimeMs,
    htmlBytes: fetched.bodyBytes,
    metaTags: tags,
    checks: buildMetaChecklist(tags).map((c) => ({ check: c.label, status: c.status, detail: c.detail })),
    headings: {
      title: headings.title,
      firstH1: headings.firstH1,
      counts: headings.counts,
      issues: headings.issues,
      outline: cap(headings.headings, 25).map((h) => `H${h.level}: ${h.text}`),
    },
    structuredData: {
      jsonLdTypes: [...new Set(structured.jsonLd.entities.flatMap((e) => e.shortTypes))].slice(0, 20),
      microdataTypes: structured.microdata.types.map((t) => t.type),
      errors: structured.summary.errors,
      warnings: structured.summary.warnings,
      invalidBlocks: structured.summary.invalidBlocks,
    },
    analytics: {
      tags: analytics.tags.map((t) => ({ name: t.name, category: t.category, ids: t.ids.map((i) => i.id) })),
      warnings: analytics.warnings.map((w) => w.text),
    },
    thirdPartyScripts: cap(
      scripts.filter((s) => s.isThirdParty).map((s) => ({ domain: s.domain, service: s.service ?? null })),
      30,
    ),
    links: { total: links.length, internal, external: links.length - internal },
    platform: {
      wordpress: wp.signals.length > 0 ? { version: wp.version, plugins: cap(detectPlugins(html), 25).map((p) => p.name) } : null,
      shopify: shopify.isShopify
        ? { theme: shopify.theme?.name ?? null, apps: cap(shopify.apps, 20).map((a) => a.name) }
        : null,
    },
  });
}

async function checkRobots(rawUrl: string): Promise<AskToolResult> {
  const page = parseUrlInput(rawUrl);
  if (!page) return fail("That is not a valid URL.");
  const fetched = await safeFetch(robotsTxtUrl(page), { maxBytes: 512 * 1024 });
  const effect = robotsStatusEffect(fetched.status);
  const text = effect === "parse" ? fetched.body : "";
  const parsed = parseRobotsTxt(text);
  const path = robotsPath(page);
  const agents = ROBOTS_TEST_AGENTS.map((a) => {
    if (effect !== "parse") return { agent: a.label, allowed: effect === "allow-all", rule: null };
    const v = isAllowed(parsed, a.token, path);
    return {
      agent: a.label,
      allowed: v.allowed,
      rule: v.rule ? `${v.rule.type === "allow" ? "Allow" : "Disallow"}: ${v.rule.path}` : null,
    };
  });
  return ok({
    robotsUrl: robotsTxtUrl(page),
    httpStatus: fetched.status,
    testedPath: path,
    effect,
    sitemaps: parsed.sitemaps,
    homepageBlockedForGooglebot: effect === "parse" ? !isAllowed(parsed, "Googlebot", "/").allowed : effect === "disallow-all",
    agents,
    firstLines: text.split(/\r\n|\r|\n/).slice(0, 60).join("\n"),
  });
}

async function checkRedirects(rawUrl: string): Promise<AskToolResult> {
  const parsed = parseUrlInput(rawUrl);
  if (!parsed) return fail("That is not a valid URL.");
  const chain = await followRedirectChain(parsed.href);
  return ok(chain);
}

async function listMyWebsites(ctx: AskToolContext): Promise<AskToolResult> {
  const sites = await prisma.website.findMany({
    where: { workspaceId: ctx.workspaceId },
    select: { id: true, name: true, url: true, status: true, lastScanAt: true },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  return ok({ websites: sites, note: sites.length === 0 ? "This user does not monitor any website with MyKavo yet." : undefined });
}

async function getRecentChanges(ctx: AskToolContext, websiteId: string, limit: number): Promise<AskToolResult> {
  // Scoped to the user's workspace: another workspace's id finds nothing.
  const site = await prisma.website.findFirst({
    where: { id: websiteId, workspaceId: ctx.workspaceId },
    select: { id: true, name: true, url: true },
  });
  if (!site) return fail("No monitored website with that id in this workspace.");
  const changes = await prisma.changeEvent.findMany({
    where: { websiteId: site.id },
    orderBy: { detectedAt: "desc" },
    take: limit,
    select: {
      severity: true,
      category: true,
      title: true,
      description: true,
      previousValue: true,
      currentValue: true,
      status: true,
      detectedAt: true,
      monitoredPage: { select: { url: true } },
    },
  });
  return ok({
    website: site,
    changes: changes.map((c) => ({
      severity: c.severity,
      category: c.category,
      title: c.title,
      description: c.description,
      page: c.monitoredPage?.url ?? null,
      previous: c.previousValue?.slice(0, 400) ?? null,
      current: c.currentValue?.slice(0, 400) ?? null,
      status: c.status,
      detectedAt: c.detectedAt,
    })),
  });
}

async function getChange(ctx: AskToolContext, changeId: string): Promise<AskToolResult> {
  const change = await prisma.changeEvent.findFirst({
    where: { id: changeId, website: { workspaceId: ctx.workspaceId } },
    select: {
      id: true,
      scanId: true,
      severity: true,
      category: true,
      changeType: true,
      title: true,
      description: true,
      previousValue: true,
      currentValue: true,
      metadata: true,
      status: true,
      detectedAt: true,
      website: { select: { id: true, name: true, url: true } },
      monitoredPage: { select: { url: true } },
    },
  });
  if (!change) return fail("No change with that id in this workspace.");
  const sameScan = await prisma.changeEvent.findMany({
    where: { scanId: change.scanId, id: { not: change.id } },
    orderBy: { severity: "desc" },
    take: 10,
    select: { severity: true, category: true, title: true, monitoredPage: { select: { url: true } } },
  });
  const metadata = change.metadata ? JSON.stringify(change.metadata).slice(0, 2_000) : null;
  return ok({
    website: change.website,
    page: change.monitoredPage?.url ?? null,
    severity: change.severity,
    category: change.category,
    type: change.changeType,
    title: change.title,
    description: change.description,
    previous: change.previousValue?.slice(0, 1_500) ?? null,
    current: change.currentValue?.slice(0, 1_500) ?? null,
    metadata,
    status: change.status,
    detectedAt: change.detectedAt,
    otherChangesInSameScan: sameScan.map((c) => ({
      severity: c.severity,
      category: c.category,
      title: c.title,
      page: c.monitoredPage?.url ?? null,
    })),
  });
}

function sumTraffic(rows: { clicks: number; impressions: number; position: number }[]) {
  const clicks = rows.reduce((a, r) => a + r.clicks, 0);
  const impressions = rows.reduce((a, r) => a + r.impressions, 0);
  // Average position weighted by impressions, like Search Console.
  const weighted = rows.reduce((a, r) => a + r.position * r.impressions, 0);
  return {
    clicks,
    impressions,
    ctrPercent: impressions > 0 ? Math.round((clicks / impressions) * 10_000) / 100 : 0,
    avgPosition: impressions > 0 ? Math.round((weighted / impressions) * 10) / 10 : null,
  };
}

async function getSearchTraffic(ctx: AskToolContext, websiteId: string, days: number): Promise<AskToolResult> {
  const site = await prisma.website.findFirst({
    where: { id: websiteId, workspaceId: ctx.workspaceId },
    select: { id: true, name: true, url: true, gscConnection: { select: { property: true, lastSyncAt: true } } },
  });
  if (!site) return fail("No monitored website with that id in this workspace.");
  if (!site.gscConnection) {
    return ok({
      website: { name: site.name, url: site.url },
      connected: false,
      note: "Search Console is not connected for this website. The user can connect it in MyKavo: open the website, then Search Console.",
    });
  }
  const latest = await prisma.gscDaily.findFirst({ where: { websiteId: site.id }, orderBy: { date: "desc" } });
  if (!latest) return ok({ website: { name: site.name, url: site.url }, connected: true, note: "No Search Console data synced yet." });

  const dayMs = 86_400_000;
  const end = latest.date;
  const currentStart = new Date(end.getTime() - (days - 1) * dayMs);
  const previousStart = new Date(currentStart.getTime() - days * dayMs);
  const previousEnd = new Date(currentStart.getTime() - dayMs);

  const daily = await prisma.gscDaily.findMany({
    where: { websiteId: site.id, date: { gte: previousStart, lte: end } },
    orderBy: { date: "asc" },
    select: { date: true, clicks: true, impressions: true, position: true },
  });
  const current = daily.filter((d) => d.date >= currentStart);
  const previous = daily.filter((d) => d.date < currentStart);

  const pages = await prisma.gscPageDaily.groupBy({
    by: ["page"],
    where: { websiteId: site.id, date: { gte: currentStart, lte: end } },
    _sum: { clicks: true },
  });
  const pagesBefore = await prisma.gscPageDaily.groupBy({
    by: ["page"],
    where: { websiteId: site.id, date: { gte: previousStart, lte: previousEnd } },
    _sum: { clicks: true },
  });
  const before = new Map(pagesBefore.map((p) => [p.page, p._sum.clicks ?? 0]));
  const now = new Map(pages.map((p) => [p.page, p._sum.clicks ?? 0]));
  const allPages = new Set([...before.keys(), ...now.keys()]);
  const deltas = [...allPages].map((page) => ({
    page,
    before: before.get(page) ?? 0,
    now: now.get(page) ?? 0,
    change: (now.get(page) ?? 0) - (before.get(page) ?? 0),
  }));

  const day = (d: Date) => d.toISOString().slice(0, 10);
  return ok({
    website: { name: site.name, url: site.url, property: site.gscConnection.property },
    lastSync: site.gscConnection.lastSyncAt,
    periodDays: days,
    current: { from: day(currentStart), to: day(end), ...sumTraffic(current) },
    previous: { from: day(previousStart), to: day(previousEnd), ...sumTraffic(previous) },
    dailyClicks: current.map((d) => [day(d.date), d.clicks]),
    biggestLosses: deltas.filter((d) => d.change < 0).sort((a, b) => a.change - b.change).slice(0, 10),
    biggestGains: deltas.filter((d) => d.change > 0).sort((a, b) => b.change - a.change).slice(0, 5),
    note: "Search Console data is usually 2 to 3 days behind.",
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Most issues and example URLs per issue sent to the model. */
const AUDIT_MAX_ISSUES = 30;
const AUDIT_MAX_EXAMPLES = 3;

/**
 * A website in this workspace named by id, domain or name, the way a person
 * (or the model) refers to it. Another workspace's id finds nothing.
 */
export async function findWebsite(
  ctx: AskToolContext,
  ref: string,
): Promise<{ site: { id: string; name: string; url: string } } | { error: string }> {
  const sites = await prisma.website.findMany({
    where: { workspaceId: ctx.workspaceId },
    select: { id: true, name: true, url: true },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const raw = ref.trim();
  const byId = sites.find((s) => s.id === raw);
  if (byId) return { site: byId };
  const q = raw.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  const exact = sites.filter((s) => hostOf(s.url).toLowerCase() === q || s.name.toLowerCase() === raw.toLowerCase());
  const matches = exact.length > 0 ? exact : sites.filter((s) => q.length > 0 && hostOf(s.url).toLowerCase().includes(q));
  if (matches.length === 1) return { site: matches[0] };
  if (sites.length === 0) return { error: "This user does not monitor any website with MyKavo yet, so there is nothing to read for it here." };
  const options = sites.slice(0, 20).map((s) => `${s.name} (${hostOf(s.url)}, id ${s.id})`).join("; ");
  return {
    error:
      matches.length === 0
        ? `No website in this workspace matches "${raw.slice(0, 80)}". Websites: ${options}.`
        : `"${raw.slice(0, 80)}" matches several websites. Use one id: ${options}.`,
  };
}

async function getSiteAudit(ctx: AskToolContext, ref: string): Promise<AskToolResult> {
  const found = await findWebsite(ctx, ref);
  if ("error" in found) return fail(found.error);
  const { site } = found;
  // The same row the dashboard's audit report reads.
  const audit = await prisma.siteAudit.findFirst({
    where: { websiteId: site.id, status: "COMPLETED" },
    orderBy: { completedAt: "desc" },
    select: {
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
    },
  });
  if (!audit) {
    return ok({
      website: { id: site.id, name: site.name, url: site.url },
      audit: null,
      note: "This website has no completed Site Audit yet. The user can run one in MyKavo under Site Audit; until then, audit key pages live with audit_page.",
    });
  }

  const groups = (Array.isArray(audit.issues) ? audit.issues : []) as unknown as AuditIssueGroup[];
  const issues = groups
    .filter((g) => g && typeof g.checkId === "string" && AUDIT_CHECKS[g.checkId])
    .map((g) => ({ group: g, def: AUDIT_CHECKS[g.checkId] }))
    .sort((a, b) => SEVERITY_ORDER[b.def.severity] - SEVERITY_ORDER[a.def.severity] || (b.group.count ?? 0) - (a.group.count ?? 0));

  const build = (maxIssues: number, maxExamples: number) => ({
    website: { id: site.id, name: site.name, url: site.url },
    audit: {
      completedAt: audit.completedAt,
      healthScore: audit.healthScore,
      pagesCrawled: audit.pagesCrawled,
      urlsDiscovered: audit.urlsDiscovered,
      errors: audit.errorCount,
      warnings: audit.warningCount,
      notices: audit.noticeCount,
      pagesWithErrors: audit.pagesWithErrors,
      report: `/dashboard/site-audit/${audit.id}`,
    },
    note:
      audit.stoppedReason === "blocked"
        ? "The site's bot protection throttled the crawler (403/429), so some errors may reflect the firewall rather than the site."
        : audit.stoppedReason === "page-limit"
          ? "The crawl stopped at the plan's page limit, so more pages exist than were checked."
          : undefined,
    issues: issues.slice(0, maxIssues).map(({ group, def }) => ({
      severity: def.severity,
      category: def.category,
      issue: def.title,
      pages: group.count ?? 0,
      means: def.explain,
      costs: auditImpactOf(group.checkId).costs || undefined,
      fix: def.fix,
      examples: (Array.isArray(group.urls) ? group.urls : []).slice(0, maxExamples).map((u) => ({
        url: String(u.url).slice(0, 300),
        detail: u.detail ? String(u.detail).slice(0, 200) : undefined,
        foundOn: Array.isArray(u.foundOn) ? u.foundOn.slice(0, 3).map((f) => String(f).slice(0, 300)) : undefined,
      })),
    })),
    moreIssues: Math.max(0, issues.length - maxIssues),
  });

  // Fit the size cap by sending fewer examples, then fewer (least important)
  // issues, rather than cutting the JSON mid-way.
  let maxIssues = AUDIT_MAX_ISSUES;
  let maxExamples = AUDIT_MAX_EXAMPLES;
  let value = build(maxIssues, maxExamples);
  while (JSON.stringify(value).length > MAX_RESULT_CHARS && (maxExamples > 1 || maxIssues > 5)) {
    if (maxExamples > 1) maxExamples -= 1;
    else maxIssues -= 5;
    value = build(maxIssues, maxExamples);
  }
  return ok(value);
}

/** Searches listed per group, and per page. */
const KEYWORDS_PER_GROUP = 12;
const KEYWORDS_PER_PAGE = 25;

async function getKeywords(ctx: AskToolContext, ref: string, page?: string): Promise<AskToolResult> {
  const found = await findWebsite(ctx, ref);
  if ("error" in found) return fail(found.error);
  const { site } = found;
  const website = { id: site.id, name: site.name, url: site.url };
  const connection = await prisma.gscConnection.findUnique({
    where: { websiteId: site.id },
    select: { property: true, lastSyncAt: true, lastError: true },
  });
  const state = searchState(connection);
  if (state !== "ready") {
    return ok({
      website,
      searchConsole: state,
      note: {
        connect: "Search Console is not connected for this website. The user can connect it from Keywords in Ask Kavo's sidebar (read-only, about a minute).",
        property: "Google is connected, but no Search Console property was chosen yet. The user can finish it from Keywords in Ask Kavo's sidebar.",
        reconnect: "Google ended the connection. The user can reconnect it from Keywords in Ask Kavo's sidebar.",
        syncing: "Search Console was just connected and the first numbers are still arriving. Try again in a few minutes.",
      }[state],
    });
  }
  const freePlan = (await getWorkspacePlan(ctx.workspaceId)).id === "free";

  if (!page) {
    const { groups, hidden } = await loadKeywordGroups(site, freePlan);
    const list = (kind: KeywordKind) =>
      groups[kind].slice(0, KEYWORDS_PER_GROUP).map((k) => ({
        search: k.query,
        page: k.page,
        position: k.position,
        impressions: k.impressions,
        clicks: k.clicks,
        ctrPercent: k.ctrPercent,
        ...(k.extraClicks !== null ? { estimatedExtraClicks: k.extraClicks } : {}),
        ...(k.before ? { before: k.before } : {}),
        ...(k.alsoRanking.length > 0 ? { otherPagesForThisSearch: k.alsoRanking } : {}),
      }));
    return ok({
      website,
      period: "last 28 days",
      lastSync: connection!.lastSyncAt,
      close: list("close"),
      unclicked: list("unclicked"),
      slipping: list("slipping"),
      ...(hidden.close + hidden.unclicked + hidden.slipping > 0
        ? { note: "The Free plan shows the first 10 searches of each list; paid plans show all of them." }
        : {}),
      estimates: "estimatedExtraClicks is an estimate from typical click rates by position. Say so when you quote it.",
    });
  }

  const wanted = pageKey(page.startsWith("/") ? new URL(page, site.url).href : page);
  const rows = await prisma.gscQueryPage.findMany({
    where: { websiteId: site.id },
    select: { query: true, page: true, clicks: true, impressions: true, position: true },
  });
  const mine = rows.filter((r) => pageKey(r.page) === wanted).sort((a, b) => b.impressions - a.impressions);
  if (mine.length === 0) {
    const pages = [...new Set([...rows].sort((a, b) => b.impressions - a.impressions).map((r) => r.page))].slice(0, 15);
    return ok({
      website,
      page,
      searches: [],
      note: "Search Console shows no searches in the top 30 results for this page in the last 28 days. These pages of the site do show up:",
      pagesThatRank: pages,
    });
  }
  const live = mine[0]!.page;
  const shown = mine.slice(0, freePlan ? FREE_VISIBLE_OPPORTUNITIES : KEYWORDS_PER_PAGE);
  let onPage: PageText | null = null;
  let fetchNote: string | undefined;
  try {
    const fetched = await safeFetch(live, { timeoutMs: 15_000 });
    if (fetched.status >= 400) fetchNote = `The live page answered HTTP ${fetched.status}, so its text could not be compared.`;
    else {
      const tags = extractMetaTags(fetched.body);
      const headings = buildHeadingsReport({ url: live, finalUrl: fetched.finalUrl, httpStatus: fetched.status, html: fetched.body });
      onPage = {
        title: tags.title,
        description: tags.metaDescription,
        h1: tags.h1Values,
        headings: headings.headings.map((h) => h.text),
        body: visibleText(fetched.body),
      };
    }
  } catch (err) {
    fetchNote = err instanceof UnsafeUrlError ? SAFE_FETCH_USER_MESSAGES[err.code] : "The live page could not be read right now.";
  }
  return ok({
    website,
    page: live,
    period: "last 28 days",
    livePage: onPage
      ? { title: onPage.title, description: onPage.description, h1: onPage.h1.slice(0, 3), words: onPage.body.split(" ").length }
      : null,
    searches: shown.map((r) => ({
      search: r.query,
      position: Math.round(r.position * 10) / 10,
      impressions: r.impressions,
      clicks: r.clicks,
      ...(onPage ? { wordsFoundIn: coverageOf(r.query, onPage) } : {}),
    })),
    moreSearches: Math.max(0, mine.length - shown.length),
    note: fetchNote,
  });
}

/** Run one tool call. Never throws: failures come back as an error result. */
export async function runAskTool(name: string, input: unknown, ctx: AskToolContext): Promise<AskToolResult> {
  try {
    switch (name) {
      case "audit_page": {
        const p = urlInput.safeParse(input);
        return p.success ? await auditPage(p.data.url) : fail("Invalid input: a url is required.");
      }
      case "check_robots_txt": {
        const p = urlInput.safeParse(input);
        return p.success ? await checkRobots(p.data.url) : fail("Invalid input: a url is required.");
      }
      case "check_redirects": {
        const p = urlInput.safeParse(input);
        return p.success ? await checkRedirects(p.data.url) : fail("Invalid input: a url is required.");
      }
      case "list_my_websites": {
        noInput.parse(input ?? {});
        return await listMyWebsites(ctx);
      }
      case "get_recent_changes": {
        const p = changesInput.safeParse(input);
        return p.success
          ? await getRecentChanges(ctx, p.data.website_id, p.data.limit ?? 15)
          : fail("Invalid input: website_id is required.");
      }
      case "get_change": {
        const p = changeInput.safeParse(input);
        return p.success ? await getChange(ctx, p.data.change_id) : fail("Invalid input: change_id is required.");
      }
      case "get_search_traffic": {
        const p = trafficInput.safeParse(input);
        return p.success
          ? await getSearchTraffic(ctx, p.data.website_id, p.data.days ?? 28)
          : fail("Invalid input: website_id is required.");
      }
      case "get_site_audit": {
        const p = auditInput.safeParse(input);
        return p.success ? await getSiteAudit(ctx, p.data.website) : fail("Invalid input: website (an id or domain) is required.");
      }
      case "get_keywords": {
        const p = keywordInput.safeParse(input);
        return p.success
          ? await getKeywords(ctx, p.data.website, p.data.page)
          : fail("Invalid input: website (an id or domain) is required.");
      }
      default:
        return fail(`Unknown tool ${name}.`);
    }
  } catch (err) {
    if (err instanceof UnsafeUrlError) return fail(SAFE_FETCH_USER_MESSAGES[err.code]);
    return fail("The check failed. The site may be down, slow or blocking automated requests.");
  }
}

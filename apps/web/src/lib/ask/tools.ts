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
];

/** What the chat shows while a tool runs, e.g. "Auditing example.com/pricing". */
export function toolActivityLabel(name: string, input: unknown): string {
  const url = typeof (input as { url?: unknown })?.url === "string" ? (input as { url: string }).url : "";
  const short = url.replace(/^https?:\/\//, "").replace(/\/$/, "").slice(0, 60);
  switch (name) {
    case "audit_page":
      return short ? `Auditing ${short}` : "Auditing the page";
    case "check_robots_txt":
      return short ? `Reading robots.txt for ${short.split("/")[0]}` : "Reading robots.txt";
    case "check_redirects":
      return short ? `Following redirects from ${short}` : "Following redirects";
    case "list_my_websites":
      return "Looking up your monitored websites";
    case "get_recent_changes":
      return "Reading the changes MyKavo detected";
    default:
      return "Working";
  }
}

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
      default:
        return fail(`Unknown tool ${name}.`);
    }
  } catch (err) {
    if (err instanceof UnsafeUrlError) return fail(SAFE_FETCH_USER_MESSAGES[err.code]);
    return fail("The check failed. The site may be down, slow or blocking automated requests.");
  }
}

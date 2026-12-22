import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { fail, ok, type AskToolResult } from "@/lib/ask/tools";
import { parseRobotsSitemaps, parseSitemapXml } from "@/lib/discovery/parse";
import { logger } from "@/lib/logger";
import { safeFetch, UnsafeUrlError } from "@/lib/security/ssrf";
import { classifyLink, extractLinks, mapWithBudget, NOT_CHECKED_TIME_LIMIT, siteHost, type LinkProbe } from "@/lib/tools/broken-links";
import { checkUrlStatus } from "@/lib/tools/status-check";
import { SAFE_FETCH_USER_MESSAGES } from "@/lib/tools/user-messages";
import { isSameSite, normalizeUrl, parseUrlInput } from "@/lib/url";

/**
 * Two live checks for whole-site questions: what the sitemap lists right now
 * (so "it shrank" can be confirmed or ruled out on the spot), and whether the
 * links on a page work. Every request goes through the same address checks as
 * the rest of MyKavo, on every redirect.
 */

export const SITE_CHECK_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "check_sitemap",
    description:
      "Read a site's XML sitemap live (declared in robots.txt, else /sitemap.xml, following sitemap indexes) and report how many URLs it lists now, how many per section (/blog, /products), the newest lastmod date, whether one given page is in it, and the live status of a small sample. Use it when a sitemap changed or shrank, when pages are not indexed, or to confirm a sitemap problem still exists before advising.",
    input_schema: {
      type: "object",
      properties: { url: { type: "string", description: "Any page on the site, or the sitemap's own address. A page's address is also looked up in the sitemap." } },
      required: ["url"],
    },
    eager_input_streaming: true,
  },
  {
    name: "check_page_links",
    description:
      "Open one page, find its links and test up to 60 of them live. Reports broken links (with their link text and status), links that redirect, and links that could not be verified. Use it for broken link questions, after a migration, or when a change says links broke.",
    input_schema: {
      type: "object",
      properties: { url: { type: "string", description: "The page whose links to test." } },
      required: ["url"],
    },
    eager_input_streaming: true,
  },
];

export const SITE_CHECK_TOOL_NAMES: ReadonlySet<string> = new Set(SITE_CHECK_TOOLS.map((t) => t.name));

const input = z.object({ url: z.string().trim().min(1).max(2048) });

// Together these stay well inside the 30 seconds one request gets.
const MAX_SITEMAPS = 12;
const MAX_SITEMAP_BYTES = 8 * 1024 * 1024;
const SITEMAP_BUDGET_MS = 11_000;
const SAMPLE = 10;
const SAMPLE_BUDGET_MS = 5_000;
const MAX_LINKS = 60;
const LINKS_BUDGET_MS = 12_000;
const LINK_TIMEOUT_MS = 6_000;

export async function runSiteCheckTool(name: string, raw: unknown): Promise<AskToolResult> {
  const p = input.safeParse(raw);
  if (!p.success) return fail("Invalid input: a url is required.");
  const url = parseUrlInput(p.data.url);
  if (!url) return fail("That is not a valid URL.");
  try {
    return name === "check_sitemap" ? await checkSitemap(url) : await checkPageLinks(url);
  } catch (err) {
    if (err instanceof UnsafeUrlError) return fail(SAFE_FETCH_USER_MESSAGES[err.code]);
    logger.warn("ask: site check failed", { tool: name, error: err instanceof Error ? err.message : String(err) });
    return fail("That check did not finish. The site may be slow or refusing automated requests.");
  }
}

/** "/blog/my-post" is in "/blog"; the homepage and single pages are "top level". */
export function sectionOf(url: string): string {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return parts.length > 1 ? `/${parts[0]}` : "top level";
  } catch {
    return "top level";
  }
}

/** How many URLs each section has, largest first, the long tail summed up. */
export function countSections(urls: readonly string[], max = 12): { section: string; urls: number }[] {
  const counts = new Map<string, number>();
  for (const u of urls) counts.set(sectionOf(u), (counts.get(sectionOf(u)) ?? 0) + 1);
  const all = [...counts].map(([section, n]) => ({ section, urls: n })).sort((a, b) => b.urls - a.urls);
  if (all.length <= max) return all;
  const rest = all.slice(max);
  return [...all.slice(0, max), { section: `${rest.length} other sections`, urls: rest.reduce((n, s) => n + s.urls, 0) }];
}

/** The newest <lastmod> in a sitemap, as a date, or null when it has none that can be read. */
export function newestLastmod(xml: string): string | null {
  let newest = 0;
  for (const m of xml.matchAll(/<lastmod>\s*([^<\s]{4,40})\s*<\/lastmod>/gi)) {
    const t = Date.parse(m[1]);
    if (Number.isFinite(t) && t > newest) newest = t;
  }
  return newest ? new Date(newest).toISOString() : null;
}

/** Evenly spread picks, so the sample is not just the first section. */
export function spread<T>(items: readonly T[], n: number): T[] {
  if (items.length <= n) return [...items];
  return Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]!);
}

async function checkSitemap(url: URL): Promise<AskToolResult> {
  const deadline = Date.now() + SITEMAP_BUDGET_MS;
  const isSitemap = /\.xml$/i.test(url.pathname);
  let queue: string[] = isSitemap ? [url.href] : [];
  let declared = false;
  if (!isSitemap) {
    try {
      const robots = await safeFetch(`${url.origin}/robots.txt`, { maxBytes: 512 * 1024 });
      if (robots.status === 200) queue = parseRobotsSitemaps(robots.body, robots.finalUrl);
    } catch {
      // No robots.txt to read: the usual address is tried instead.
    }
    declared = queue.length > 0;
    if (!declared) queue = [`${url.origin}/sitemap.xml`];
  }

  const files: { url: string; status: number | null; urls?: number; index?: boolean; note?: string }[] = [];
  const pages = new Set<string>();
  const seen = new Set<string>();
  let newest: string | null = null;
  let skipped = 0;
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (seen.has(next)) continue;
    seen.add(next);
    if (files.length >= MAX_SITEMAPS || Date.now() > deadline) {
      skipped += 1;
      continue;
    }
    if (/\.gz($|\?)/i.test(next)) {
      files.push({ url: next, status: null, note: "compressed, not read" });
      continue;
    }
    try {
      const res = await safeFetch(next, { maxBytes: MAX_SITEMAP_BYTES });
      if (res.status !== 200) {
        files.push({ url: next, status: res.status });
        continue;
      }
      const parsed = parseSitemapXml(res.body);
      files.push({ url: next, status: 200, urls: parsed.locs.length, ...(parsed.isIndex ? { index: true } : {}), ...(parsed.locs.length === 0 ? { note: "no URLs in it, or not a sitemap" } : {}) });
      if (parsed.isIndex) queue.push(...parsed.locs);
      else {
        for (const loc of parsed.locs) pages.add(loc);
        const last = newestLastmod(res.body);
        if (last && (!newest || last > newest)) newest = last;
      }
    } catch (err) {
      files.push({ url: next, status: null, note: err instanceof UnsafeUrlError ? SAFE_FETCH_USER_MESSAGES[err.code] : "could not be read" });
    }
  }

  const urls = [...pages];
  const sample = await mapWithBudget(
    spread(urls, SAMPLE),
    { concurrency: 5, budgetMs: SAMPLE_BUDGET_MS },
    async (u) => {
      const r = await checkUrlStatus(u, { timeoutMs: SAMPLE_BUDGET_MS });
      return { url: u, status: r.status, ...(r.redirectCount > 0 ? { redirectsTo: r.finalUrl } : {}), ...(r.error ? { note: r.error } : {}) };
    },
    (u) => ({ url: u, status: null, note: "not checked in time" }),
  );
  const wanted = isSitemap ? null : normalizeUrl(url);
  return ok({
    checkedAt: new Date().toISOString(),
    declaredInRobots: isSitemap ? null : declared,
    totalUrls: urls.length,
    complete: skipped === 0 && files.every((f) => f.status === 200),
    sections: countSections(urls),
    newestLastmod: newest,
    otherHosts: urls.filter((u) => !sameSite(u, url)).slice(0, 5),
    page: wanted ? { url: wanted, inSitemap: urls.some((u) => sameUrl(u, wanted)) } : null,
    files: files.slice(0, MAX_SITEMAPS),
    ...(skipped > 0 ? { sitemapsNotRead: skipped } : {}),
    sample,
    note: "This is the sitemap as it is right now. A drop that MyKavo detected earlier may already be over: compare the numbers before advising.",
  });
}

function sameUrl(a: string, normalized: string): boolean {
  try {
    return normalizeUrl(new URL(a)) === normalized;
  } catch {
    return false;
  }
}

function sameSite(a: string, site: URL): boolean {
  try {
    return isSameSite(new URL(a), site);
  } catch {
    return false;
  }
}

async function checkPageLinks(url: URL): Promise<AskToolResult> {
  const page = await safeFetch(url.href);
  if (page.status >= 400) return fail(`The page itself returned HTTP ${page.status}, so its links could not be read.`);
  const found = extractLinks(page.body, page.finalUrl);
  // The site's own links first: those are the ones its owner can fix.
  const links = [...found.filter((l) => l.internal), ...found.filter((l) => !l.internal)].slice(0, MAX_LINKS);
  const probes = await mapWithBudget<(typeof links)[number], LinkProbe>(
    links,
    { concurrency: 8, budgetMs: LINKS_BUDGET_MS },
    (l) => checkUrlStatus(l.url, { timeoutMs: LINK_TIMEOUT_MS }),
    () => ({ status: null, finalUrl: null, redirectCount: 0, error: NOT_CHECKED_TIME_LIMIT }),
  );
  const results = links.map((l, i) => ({ ...l, ...classifyLink(probes[i]!, LINK_TIMEOUT_MS / 1000) }));
  const of = (outcome: string, max: number) =>
    results.filter((r) => r.outcome === outcome).slice(0, max).map((r) => ({ url: r.url, text: r.text, internal: r.internal, reason: r.reason }));
  const count = (outcome: string) => results.filter((r) => r.outcome === outcome).length;
  return ok({
    page: page.finalUrl,
    host: siteHost(new URL(page.finalUrl)),
    linksOnPage: found.length,
    tested: results.length,
    counts: { working: count("ok"), broken: count("broken"), redirecting: count("redirect"), couldNotVerify: count("unverified") },
    broken: of("broken", 25),
    redirecting: of("redirect", 12),
    couldNotVerify: of("unverified", 8),
    note: "Links are read from the page's HTML as served, before scripts run. 'Could not verify' is never proof that a link is broken.",
  });
}

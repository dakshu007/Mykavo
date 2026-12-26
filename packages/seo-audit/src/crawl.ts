/**
 * The Site Audit crawler + site-level analysis. Fetch-only (no browser), so
 * a 1,500-page audit costs a few minutes of worker time and nothing else -
 * the zero-budget answer to Ahrefs/Semrush credits.
 *
 * Safety: every request (pages, redirect hops, robots.txt, sitemaps,
 * llms.txt, link and image probes) goes through the shared safeFetch, which
 * validates each hop, pins the socket to the vetted IP and caps the body.
 * robots.txt is respected, concurrency/size/duration are capped, and
 * crawling never leaves the start host.
 */

import { safeFetch } from "@mykavo/shared/ssrf";
import { blockedAiCrawlers } from "@mykavo/shared/ai-crawlers";
import { extractFacts, pageIssues, type PageFacts, type PageIssue } from "./page";
import { AUDIT_CHECKS, SEVERITY_ORDER, type AuditSeverity } from "./registry";

export interface CrawlLimits {
  maxPages: number;
  maxDurationMs: number;
  concurrency: number;
  maxHtmlBytes: number;
  /** External links to liveness-probe (sampled). */
  maxExternalProbes: number;
}

export const DEFAULT_LIMITS: CrawlLimits = {
  maxPages: 150,
  maxDurationMs: 10 * 60 * 1000,
  concurrency: 5,
  maxHtmlBytes: 2 * 1024 * 1024,
  maxExternalProbes: 100,
};

export interface AuditIssueGroup {
  checkId: string;
  count: number;
  /** Sampled affected URLs with optional details (capped for DB size).
   *  foundOn = pages that link to the URL (or the sitemap) - where the user
   *  actually goes to fix a 3XX/4XX/5XX. */
  urls: { url: string; detail?: string; foundOn?: string[] }[];
}

export interface AuditResult {
  pagesCrawled: number;
  urlsDiscovered: number;
  healthScore: number;
  errorCount: number;
  warningCount: number;
  noticeCount: number;
  pagesWithErrors: number;
  issues: AuditIssueGroup[];
  stoppedReason: "completed" | "page-limit" | "time-limit" | "blocked";
}

const URL_SAMPLE_CAP = 100;
/** Checks whose affected URL is a DESTINATION - the fix lives on the pages
 *  linking to it, so those get surfaced as "found on". */
const FOUND_ON_CHECKS = new Set([
  "http-redirect",
  "http-4xx",
  "http-5xx",
  "http-fetch-error",
  "sitemap-broken-url",
  "sitemap-redirect-url",
  "redirect-chain",
  "redirect-loop",
]);
const USER_AGENT = "Mozilla/5.0 (compatible; MyKavoAudit/1.0; +https://mykavo.app)";
/** Page fetches follow at most this many redirects (each one revalidated). */
const MAX_PAGE_REDIRECTS = 10;
const MAX_ROBOTS_BYTES = 512 * 1024;
const MAX_LLMS_BYTES = 64 * 1024;
const MAX_SITEMAP_BYTES = 5_000_000;
const GENERIC_DIRECTIVE_BLOCK = /^user-agent:\s*\*/im;

interface Fetched {
  url: string;
  status: number;
  html: string;
  fetchMs: number;
  finalUrl: string;
  hops: number;
  headers: { contentEncoding: string | null; cacheControl: string | null; hsts: boolean };
  error?: string;
}

async function fetchPage(url: string, limits: CrawlLimits): Promise<Fetched> {
  const started = Date.now();
  try {
    // Only HTML under 400 is downloaded, and only up to maxHtmlBytes - the
    // rest is cut, as before, rather than failing the page.
    const res = await safeFetch(url, {
      timeoutMs: 20_000,
      maxRedirects: MAX_PAGE_REDIRECTS,
      maxBytes: limits.maxHtmlBytes,
      truncate: true,
      userAgent: USER_AGENT,
      readBody: (status, headers) =>
        status < 400 && (headers.get("content-type") ?? "").includes("text/html"),
    });
    return {
      url,
      status: res.status,
      html: res.body,
      fetchMs: res.responseTimeMs,
      finalUrl: res.finalUrl,
      hops: res.redirectChain.length > 0 ? 1 : 0,
      headers: {
        contentEncoding: res.headers.get("content-encoding"),
        cacheControl: res.headers.get("cache-control"),
        hsts: res.headers.has("strict-transport-security"),
      },
    };
  } catch (err) {
    return {
      url,
      status: 0,
      html: "",
      fetchMs: Date.now() - started,
      finalUrl: url,
      hops: 0,
      headers: { contentEncoding: null, cacheControl: null, hsts: false },
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Walk a redirecting URL hop by hop (SSRF-checked each hop). Returns the
 *  hop count and whether a loop was seen; both capped at 6 hops. */
async function walkRedirects(
  startUrl: string,
): Promise<{ hops: number; loop: boolean; finalUrl: string }> {
  const seen = new Set<string>([startUrl]);
  let current = startUrl;
  for (let hop = 0; hop < 6; hop++) {
    try {
      const res = await safeFetch(current, {
        timeoutMs: 10_000,
        userAgent: USER_AGENT,
        followRedirects: false,
        readBody: () => false,
      });
      if (res.status < 300 || res.status >= 400) return { hops: hop, loop: false, finalUrl: current };
      const location = res.headers.get("location");
      if (!location) return { hops: hop, loop: false, finalUrl: current };
      const next = new URL(location, current).href;
      if (seen.has(next)) return { hops: hop + 1, loop: true, finalUrl: next };
      seen.add(next);
      current = next;
    } catch {
      return { hops: 0, loop: false, finalUrl: current };
    }
  }
  return { hops: 6, loop: false, finalUrl: current };
}

/** Liveness probe: GET, status only - the body is never downloaded. */
async function probeStatus(url: string): Promise<number> {
  try {
    const res = await safeFetch(url, {
      timeoutMs: 10_000,
      userAgent: USER_AGENT,
      followRedirects: false,
      readBody: () => false,
    });
    return res.status;
  } catch {
    return 0;
  }
}

/** GET a small text resource; null unless 2xx. Body capped at maxBytes. */
async function fetchSmallText(url: string, timeoutMs: number, maxBytes: number): Promise<string | null> {
  const res = await safeFetch(url, {
    timeoutMs,
    maxBytes,
    truncate: true,
    userAgent: USER_AGENT,
    readBody: (status) => status >= 200 && status < 300,
  });
  return res.status >= 200 && res.status < 300 ? res.body : null;
}

function normalizeForQueue(raw: string): string | null {
  try {
    const url = new URL(raw);
    url.hash = "";
    // Skip obvious non-HTML assets.
    if (/\.(png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|json|xml|pdf|zip|mp4|webm|woff2?|ttf)$/i.test(url.pathname))
      return null;
    return url.href;
  } catch {
    return null;
  }
}

interface RobotsInfo {
  present: boolean;
  /** The robots.txt body (capped), for the AI crawler checks. */
  text: string;
  disallows: string[];
  allows: string[];
  sitemaps: string[];
  blocksAssets: boolean;
}

async function fetchRobots(origin: string): Promise<RobotsInfo> {
  try {
    const body = await fetchSmallText(`${origin}/robots.txt`, 10_000, MAX_ROBOTS_BYTES);
    if (body === null) return { present: false, text: "", disallows: [], allows: [], sitemaps: [], blocksAssets: false };
    const text = body.slice(0, 100_000);
    const sitemaps = [...text.matchAll(/^sitemap:\s*(\S+)/gim)].map((m) => m[1]);
    // Only honor the generic (*) group - we crawl as a generic bot.
    const disallows: string[] = [];
    const allows: string[] = [];
    if (GENERIC_DIRECTIVE_BLOCK.test(text)) {
      let inStar = false;
      for (const line of text.split(/\r?\n/)) {
        const ua = line.match(/^user-agent:\s*(.+)$/i);
        if (ua) inStar = ua[1].trim() === "*";
        else if (inStar) {
          const dis = line.match(/^disallow:\s*(\S*)/i);
          if (dis && dis[1]) disallows.push(dis[1]);
          const allow = line.match(/^allow:\s*(\S+)/i);
          if (allow) allows.push(allow[1]);
        }
      }
    }
    const blocksAssets = disallows.some((d) => /\.(css|js)|\/(css|js|assets|static|wp-includes)\b/i.test(d));
    return { present: true, text, disallows, allows, sitemaps, blocksAssets };
  } catch {
    return { present: false, text: "", disallows: [], allows: [], sitemaps: [], blocksAssets: false };
  }
}

type LlmsTxtState = "ok" | "missing" | "html";

async function fetchLlmsTxt(origin: string): Promise<LlmsTxtState> {
  try {
    const body = await fetchSmallText(`${origin}/llms.txt`, 10_000, MAX_LLMS_BYTES);
    if (body === null) return "missing";
    const text = body.slice(0, 5_000).trim();
    if (!text) return "missing";
    return /^<(!doctype|html|head|body)\b/i.test(text) ? "html" : "ok";
  } catch {
    return "missing";
  }
}

/** Types that tell an answer engine who is behind the site. */
const ENTITY_TYPES = /^(Organization|Corporation|LocalBusiness|OnlineStore|Store|WebSite|Person|NGO|EducationalOrganization|ProfessionalService|.+Business)$/;

/**
 * Site-level AI search checks. Pure over what the crawl already gathered,
 * plus the llms.txt probe - exported for tests.
 */
export function aiSiteIssues(
  origin: string,
  robots: { present: boolean; text: string },
  llms: LlmsTxtState,
  pages: Pick<PageFacts, "url" | "jsonLdTypes">[],
): PageIssue[] {
  const out: PageIssue[] = [];
  const robotsUrl = `${origin}/robots.txt`;
  if (robots.present) {
    const blocked = blockedAiCrawlers(robots.text);
    const answering = blocked.filter((c) => c.purpose !== "training");
    const training = blocked.filter((c) => c.purpose === "training");
    if (answering.length > 0)
      out.push({ checkId: "ai-crawlers-blocked", url: robotsUrl, detail: answering.map((c) => c.agent).join(", ") });
    if (training.length > 0)
      out.push({ checkId: "ai-training-crawlers-blocked", url: robotsUrl, detail: training.map((c) => c.agent).join(", ") });
  }
  if (llms === "missing") out.push({ checkId: "ai-llms-txt-missing", url: `${origin}/llms.txt` });
  if (llms === "html") out.push({ checkId: "ai-llms-txt-invalid", url: `${origin}/llms.txt` });

  const home = pages.find((p) => {
    try {
      const u = new URL(p.url);
      return u.origin === origin && (u.pathname === "/" || u.pathname === "");
    } catch {
      return false;
    }
  });
  if (home && !home.jsonLdTypes.some((t) => ENTITY_TYPES.test(t))) {
    out.push({ checkId: "ai-no-entity-schema", url: home.url });
  }
  return out;
}

function robotsAllows(path: string, disallows: string[]): boolean {
  return !disallows.some((rule) => rule !== "/" ? path.startsWith(rule.replace(/\*$/, "")) : true);
}

async function fetchSitemapUrls(origin: string, robotsSitemaps: string[]): Promise<string[]> {
  const candidates = robotsSitemaps.length > 0 ? robotsSitemaps : [`${origin}/sitemap.xml`];
  const urls = new Set<string>();
  const queue = [...candidates.slice(0, 5)];
  let fetched = 0;
  while (queue.length > 0 && fetched < 10 && urls.size < 5_000) {
    const next = queue.shift()!;
    fetched++;
    try {
      // Sitemap URLs come from robots.txt and index files - site-controlled,
      // so each one goes through the guard like any page.
      const xml = await fetchSmallText(next, 15_000, MAX_SITEMAP_BYTES);
      if (xml === null) continue;
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]);
      if (/<sitemapindex/i.test(xml)) queue.push(...locs.slice(0, 10));
      else for (const loc of locs) urls.add(loc);
    } catch {
      // Sitemap fetch failures are reported via the sitemap-missing check.
    }
  }
  return [...urls];
}

/**
 * Group raw issue instances for storage/display. Counts are DISTINCT affected
 * URLs (Ahrefs semantics): a page linking to the same broken target from nav
 * + footer is ONE affected page, and a busted global nav cannot explode into
 * tens of thousands of "issues". Destination-type issues (3XX/4XX/5XX,
 * sitemap problems) carry `foundOn` - the pages linking to the URL (or the
 * sitemap) - so users know WHERE to fix each one.
 */
export function aggregateIssues(
  issues: PageIssue[],
  ctx: {
    linkSources: Map<string, string[]>;
    sitemapUrlSet: Set<string>;
    sitemapLocation: string;
  },
): AuditIssueGroup[] {
  const grouped = new Map<string, AuditIssueGroup>();
  const seenPairs = new Set<string>();
  for (const issue of issues) {
    if (!AUDIT_CHECKS[issue.checkId]) continue;
    const pairKey = `${issue.checkId}|${issue.url}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    let group = grouped.get(issue.checkId);
    if (!group) {
      group = { checkId: issue.checkId, count: 0, urls: [] };
      grouped.set(issue.checkId, group);
    }
    group.count++;
    if (group.urls.length < URL_SAMPLE_CAP) {
      const entry: AuditIssueGroup["urls"][number] = { url: issue.url, detail: issue.detail };
      if (FOUND_ON_CHECKS.has(issue.checkId)) {
        const sources = ctx.linkSources.get(issue.url);
        if (sources && sources.length > 0) entry.foundOn = sources.slice(0, 3);
        else if (ctx.sitemapUrlSet.has(issue.url)) entry.foundOn = [ctx.sitemapLocation];
      }
      group.urls.push(entry);
    }
  }
  return [...grouped.values()].sort((a, b) => {
    const sevDiff =
      SEVERITY_ORDER[AUDIT_CHECKS[b.checkId].severity] - SEVERITY_ORDER[AUDIT_CHECKS[a.checkId].severity];
    return sevDiff !== 0 ? sevDiff : b.count - a.count;
  });
}

export async function runSiteAudit(
  startUrl: string,
  limits: CrawlLimits = DEFAULT_LIMITS,
  /** Called before each batch of pages with how far the crawl has got. */
  onProgress?: (progress: { pagesCrawled: number; urlsDiscovered: number }) => void,
): Promise<AuditResult> {
  const start = new URL(startUrl);
  const origin = start.origin;
  const deadline = Date.now() + limits.maxDurationMs;

  const robots = await fetchRobots(origin);
  const sitemapUrls = (await fetchSitemapUrls(origin, robots.sitemaps))
    .map(normalizeForQueue)
    .filter((u): u is string => Boolean(u))
    .filter((u) => u.startsWith(origin));

  // BFS queue: homepage first, then sitemap URLs, then discovered links.
  const queued = new Set<string>();
  const queue: { url: string; depth: number }[] = [];
  const enqueue = (url: string, depth: number) => {
    if (queued.has(url) || queued.size >= limits.maxPages * 4) return;
    if (!url.startsWith(origin)) return;
    if (!robotsAllows(new URL(url).pathname, robots.disallows)) return;
    queued.add(url);
    queue.push({ url, depth });
  };
  enqueue(normalizeForQueue(start.href) ?? start.href, 0);
  for (const u of sitemapUrls) enqueue(u, 1);

  const pages: PageFacts[] = [];
  const seenPages = new Set<string>();
  const issues: PageIssue[] = [];
  const statusByUrl = new Map<string, number>();
  const inboundLinks = new Map<string, number>();
  // First few pages linking to each URL - the "found on" fix locations.
  const linkSources = new Map<string, string[]>();
  // Sampled image URL → first page using it (broken-image probing).
  const imageSources = new Map<string, string>();
  const depthByUrl = new Map<string, number>();
  const redirectHops = new Map<string, number>();
  let stoppedReason: AuditResult["stoppedReason"] = "completed";

  while (queue.length > 0 && statusByUrl.size < limits.maxPages) {
    onProgress?.({ pagesCrawled: statusByUrl.size, urlsDiscovered: queued.size });
    if (Date.now() > deadline) {
      stoppedReason = "time-limit";
      break;
    }
    // Politeness: a short pause between batches keeps bot-protection happier.
    await new Promise((resolve) => setTimeout(resolve, 150));
    const batch = queue.splice(0, limits.concurrency);
    const results = await Promise.all(batch.map((b) => fetchPage(b.url, limits)));
    for (let i = 0; i < results.length; i++) {
      const fetched = results[i];
      const depth = batch[i].depth;
      depthByUrl.set(fetched.url, depth);
      if (fetched.error) {
        statusByUrl.set(fetched.url, 0);
        issues.push({ checkId: "http-fetch-error", url: fetched.url, detail: fetched.error.slice(0, 120) });
        continue;
      }
      statusByUrl.set(fetched.url, fetched.status);
      if (fetched.finalUrl !== fetched.url) {
        redirectHops.set(fetched.url, 1);
        issues.push({ checkId: "http-redirect", url: fetched.url, detail: `→ ${fetched.finalUrl.slice(0, 100)}` });
      }
      if (!fetched.html) {
        if (fetched.status >= 500) issues.push({ checkId: "http-5xx", url: fetched.url, detail: `HTTP ${fetched.status}` });
        else if (fetched.status >= 400) issues.push({ checkId: "http-4xx", url: fetched.url, detail: `HTTP ${fetched.status}` });
        continue;
      }
      const facts = extractFacts({
        url: fetched.finalUrl.startsWith(origin) ? fetched.finalUrl : fetched.url,
        status: fetched.status,
        html: fetched.html,
        fetchMs: fetched.fetchMs,
        headers: fetched.headers,
      });
      // An address that redirects lands on a page the crawl may also reach
      // directly. It is one page: counted twice, it looks like its own copy.
      const pageKey = normalizeForQueue(facts.url) ?? facts.url;
      if (seenPages.has(pageKey)) continue;
      seenPages.add(pageKey);
      pages.push(facts);
      issues.push(...pageIssues(facts));
      for (const imageUrl of facts.imageUrls) {
        if (imageSources.size >= 60) break;
        if (!imageSources.has(imageUrl)) imageSources.set(imageUrl, facts.url);
      }
      if (depth >= 5) issues.push({ checkId: "crawl-depth", url: facts.url, detail: `depth ${depth}` });
      for (const link of facts.internalLinks) {
        const normalized = normalizeForQueue(link);
        if (!normalized) continue;
        inboundLinks.set(normalized, (inboundLinks.get(normalized) ?? 0) + 1);
        const sources = linkSources.get(normalized);
        if (!sources) linkSources.set(normalized, [facts.url]);
        else if (sources.length < 3 && !sources.includes(facts.url)) sources.push(facts.url);
        enqueue(normalized, depth + 1);
      }
    }
  }
  if (statusByUrl.size >= limits.maxPages && queue.length > 0) stoppedReason = "page-limit";

  // ---- Site-level checks ----
  if (!robots.present) issues.push({ checkId: "robots-missing", url: `${origin}/robots.txt` });
  else {
    if (robots.sitemaps.length === 0) issues.push({ checkId: "robots-no-sitemap", url: `${origin}/robots.txt` });
    if (robots.blocksAssets) issues.push({ checkId: "robots-blocks-assets", url: `${origin}/robots.txt` });
  }
  if (sitemapUrls.length === 0) issues.push({ checkId: "sitemap-missing", url: `${origin}/sitemap.xml` });

  // AI search: can answer engines read the site, and does it introduce itself?
  issues.push(...aiSiteIssues(origin, robots, await fetchLlmsTxt(origin), pages));

  // Duplicates across pages
  const byTitle = new Map<string, string[]>();
  const byDesc = new Map<string, string[]>();
  const byH1 = new Map<string, string[]>();
  const byText = new Map<string, string[]>();
  for (const p of pages) {
    if (p.titles[0]) byTitle.set(p.titles[0], [...(byTitle.get(p.titles[0]) ?? []), p.url]);
    if (p.descriptions[0]) byDesc.set(p.descriptions[0], [...(byDesc.get(p.descriptions[0]) ?? []), p.url]);
    if (p.h1s[0]) byH1.set(p.h1s[0], [...(byH1.get(p.h1s[0]) ?? []), p.url]);
    if (p.wordCount > 50) byText.set(p.textHash, [...(byText.get(p.textHash) ?? []), p.url]);
  }
  const pushDupes = (map: Map<string, string[]>, checkId: string) => {
    for (const urls of map.values()) {
      if (urls.length > 1)
        for (const url of urls) issues.push({ checkId, url, detail: `${urls.length} pages share this` });
    }
  };
  pushDupes(byTitle, "title-duplicate");
  pushDupes(byDesc, "desc-duplicate");
  pushDupes(byH1, "h1-duplicate");
  pushDupes(byText, "content-duplicate");

  // Broken internal links: every crawled page's links whose target we know is 4xx/5xx,
  // plus probes for a sample of uncrawled targets.
  const uncrawledTargets = new Set<string>();
  for (const p of pages) {
    for (const link of p.internalLinks) {
      const normalized = normalizeForQueue(link);
      if (!normalized) continue;
      const status = statusByUrl.get(normalized);
      if (status === undefined) uncrawledTargets.add(normalized);
      else if (status >= 400 || status === 0)
        issues.push({ checkId: "link-internal-broken", url: p.url, detail: normalized.slice(0, 120) });
      else if (redirectHops.has(normalized))
        issues.push({ checkId: "link-internal-redirect", url: p.url, detail: normalized.slice(0, 120) });
    }
  }

  // External link probes (sampled, deduped).
  const externalTargets = new Map<string, string>();
  for (const p of pages) {
    for (const link of p.externalLinks) {
      if (!externalTargets.has(link)) externalTargets.set(link, p.url);
      if (externalTargets.size >= limits.maxExternalProbes) break;
    }
    if (externalTargets.size >= limits.maxExternalProbes) break;
  }
  const externalEntries = [...externalTargets.entries()];
  for (let i = 0; i < externalEntries.length; i += limits.concurrency) {
    if (Date.now() > deadline) break;
    const slice = externalEntries.slice(i, i + limits.concurrency);
    const statuses = await Promise.all(slice.map(([target]) => probeStatus(target)));
    statuses.forEach((status, j) => {
      const [target, fromPage] = slice[j];
      if (status >= 400 || status === 0)
        issues.push({ checkId: "link-external-broken", url: fromPage, detail: target.slice(0, 120) });
    });
  }

  // Sitemap hygiene + orphans (limited to URLs we actually have data for).
  const crawledNoindex = new Set(pages.filter((p) => p.noindex).map((p) => p.url));
  for (const url of sitemapUrls) {
    const path = new URL(url).pathname;
    // A matching Allow can win over the Disallow, so those are left alone.
    if (!robotsAllows(path, robots.disallows) && !robots.allows.some((rule) => path.startsWith(rule.replace(/[*$].*$/, ""))))
      issues.push({ checkId: "sitemap-robots-blocked", url });
    const status = statusByUrl.get(url);
    if (status !== undefined) {
      if (status >= 400 || status === 0) issues.push({ checkId: "sitemap-broken-url", url, detail: `HTTP ${status}` });
      else if (redirectHops.has(url)) issues.push({ checkId: "sitemap-redirect-url", url });
    }
    if (crawledNoindex.has(url)) issues.push({ checkId: "sitemap-noindex-url", url });
    if (statusByUrl.has(url) && !inboundLinks.has(url) && url !== normalizeForQueue(start.href))
      issues.push({ checkId: "link-orphan", url });
  }

  // Canonical target health: a canonical pointing at a redirect or a broken
  // URL undermines the annotation (statuses come from the crawl itself).
  for (const p of pages) {
    const canonical = p.canonicals.length === 1 ? p.canonicals[0] : null;
    if (!canonical || !/^https?:\/\//i.test(canonical)) continue;
    const normalized = normalizeForQueue(canonical);
    if (!normalized || !normalized.startsWith(origin)) continue;
    const status = statusByUrl.get(normalized);
    if (status !== undefined && (status >= 400 || status === 0))
      issues.push({ checkId: "canonical-broken", url: p.url, detail: `${normalized.slice(0, 100)} (HTTP ${status})` });
    else if (redirectHops.has(normalized))
      issues.push({ checkId: "canonical-redirect", url: p.url, detail: normalized.slice(0, 120) });
  }

  // Redirect chains and loops: walk a sample of redirecting URLs hop by hop.
  const redirecting = [...redirectHops.keys()].slice(0, 25);
  for (let i = 0; i < redirecting.length; i += limits.concurrency) {
    if (Date.now() > deadline) break;
    const slice = redirecting.slice(i, i + limits.concurrency);
    const walks = await Promise.all(slice.map((u) => walkRedirects(u)));
    walks.forEach((walk, j) => {
      const url = slice[j];
      if (walk.loop) issues.push({ checkId: "redirect-loop", url, detail: `${walk.hops} hops` });
      else if (walk.hops >= 2)
        issues.push({ checkId: "redirect-chain", url, detail: `${walk.hops} hops → ${walk.finalUrl.slice(0, 80)}` });
    });
  }

  // Broken images: probe the sampled image URLs; report on the using page.
  const imageEntries = [...imageSources.entries()];
  for (let i = 0; i < imageEntries.length; i += limits.concurrency) {
    if (Date.now() > deadline) break;
    const slice = imageEntries.slice(i, i + limits.concurrency);
    const statuses = await Promise.all(slice.map(([imageUrl]) => probeStatus(imageUrl)));
    statuses.forEach((status, j) => {
      const [imageUrl, fromPage] = slice[j];
      if (status >= 400 || status === 0)
        issues.push({ checkId: "img-broken", url: fromPage, detail: imageUrl.slice(0, 120) });
    });
  }

  // Trust pages (site-level, judged from crawled URL set).
  const allPaths = new Set(pages.map((p) => new URL(p.url).pathname.toLowerCase()));
  const hasPath = (pattern: RegExp) => [...allPaths].some((p) => pattern.test(p));
  if (!hasPath(/contact/)) issues.push({ checkId: "trust-no-contact", url: origin });
  if (!hasPath(/privacy/)) issues.push({ checkId: "trust-no-privacy", url: origin });

  const sitemapUrlSet = new Set(sitemapUrls);
  const sitemapLocation = robots.sitemaps[0] ?? `${origin}/sitemap.xml`;

  // Bot-protection heuristic: when a third of fetches come back 403/429,
  // the numbers describe the firewall, not the site - say so in the UI.
  const blockedResponses = [...statusByUrl.values()].filter((s) => s === 403 || s === 429).length;
  if (statusByUrl.size >= 20 && blockedResponses / statusByUrl.size >= 0.3) stoppedReason = "blocked";

  // ---- Aggregate ----
  const groupedList = aggregateIssues(issues, { linkSources, sitemapUrlSet, sitemapLocation });

  const countBySeverity = (severity: AuditSeverity) =>
    groupedList
      .filter((g) => AUDIT_CHECKS[g.checkId].severity === severity)
      .reduce((sum, g) => sum + g.count, 0);

  const urlsWithErrors = new Set(
    issues.filter((i) => AUDIT_CHECKS[i.checkId]?.severity === "ERROR").map((i) => i.url),
  );
  const auditedUrls = Math.max(1, statusByUrl.size);
  const healthScore = Math.max(
    0,
    Math.round(((auditedUrls - urlsWithErrors.size) / auditedUrls) * 100),
  );

  return {
    pagesCrawled: statusByUrl.size,
    urlsDiscovered: queued.size,
    healthScore,
    errorCount: countBySeverity("ERROR"),
    warningCount: countBySeverity("WARNING"),
    noticeCount: countBySeverity("NOTICE"),
    pagesWithErrors: urlsWithErrors.size,
    issues: groupedList,
    stoppedReason,
  };
}

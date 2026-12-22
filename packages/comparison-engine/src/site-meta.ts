/**
 * Site-level SEO comparators: robots.txt + sitemap.xml (spec §19 family,
 * "robots.txt Monitoring" / "Sitemap Monitoring" scenarios). Pure functions - * the worker does the fetching, these decide what changed; severity and copy
 * come from @mykavo/severity-engine like every other signal.
 */

import { scoreChange, type ChangeSignal, type ScoredChange } from "@mykavo/severity-engine";
import { HIGH_IMPACT_AI_AGENTS, blockedAiCrawlers } from "@mykavo/shared";

/** One scan's captured robots.txt + sitemap state (SiteMetaSnapshot row). */
export interface SiteMetaComparable {
  robotsTxtStatus: number | null;
  robotsTxtContent: string | null;
  robotsTxtHash: string | null;
  sitemapUrl: string | null;
  sitemapStatus: number | null;
  sitemapUrlCount: number | null;
  sitemapHash: string | null;
  /**
   * /llms.txt: its status and a hash of the file, set only when it answered
   * with a real text file (not an HTML error page). Undefined when this
   * capture predates llms.txt monitoring - then it is not compared at all.
   */
  llmsTxtStatus?: number | null;
  llmsTxtHash?: string | null;
}

/**
 * Does this robots.txt block ALL crawling for every crawler? True only when a
 * `User-agent: *` group contains `Disallow: /` (the whole site) and no
 * `Allow: /` softens it. Deliberately conservative - this drives a CRITICAL
 * alert and false positives are poison (spec §4.5). Agent-specific groups
 * (e.g. only Googlebot blocked) do NOT count as blocking all.
 */
export function robotsBlocksAll(content: string): boolean {
  // Groups are runs of User-agent lines followed by rules (RFC 9309).
  let agents: string[] = [];
  let lastWasAgent = false;
  let starDisallowedAll = false;
  let starAllowedRoot = false;

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line.length === 0) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === "user-agent") {
      if (!lastWasAgent) agents = [];
      agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;

    if (!agents.includes("*")) continue;
    if (field === "disallow" && value === "/") starDisallowedAll = true;
    if (field === "allow" && value === "/") starAllowedRoot = true;
  }

  return starDisallowedAll && !starAllowedRoot;
}

export type ParsedSitemap =
  | { kind: "urlset"; count: number }
  | { kind: "index"; children: string[] }
  | { kind: "invalid" };

/**
 * Minimal sitemap parse: count `<loc>` entries in a urlset, or list child
 * sitemaps in a sitemap index. Regex-based on purpose - sitemaps in the wild
 * are frequently malformed, and we only need counts, never the URLs' content.
 */
export function parseSitemap(xml: string): ParsedSitemap {
  const locs = [...xml.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/gi)].map((m) => m[1]);
  if (/<sitemapindex[\s>]/i.test(xml)) {
    return { kind: "index", children: locs.filter((l) => l.length > 0) };
  }
  if (/<urlset[\s>]/i.test(xml)) {
    return { kind: "urlset", count: locs.length };
  }
  return { kind: "invalid" };
}

const OK = (status: number | null): boolean => status !== null && status >= 200 && status < 300;

/** Sitemap shrank enough to alert: previous ≥ 10 URLs and a >50% drop. */
const SIGNIFICANT_SHRINK_MIN_PREVIOUS = 10;

/**
 * What one capture says about a file. "unclear" is no answer, a 5xx, or a
 * refusal such as 402, 403 or 429: the file may be fine and the server was
 * not, so nothing is concluded from it on its own.
 */
type FileState = "there" | "gone" | "unclear";

function stateOf(status: number | null, isTheFile: boolean): FileState {
  if (OK(status)) return isTheFile ? "there" : "gone";
  return status === 404 || status === 410 ? "gone" : "unclear";
}

/** A catch-all route answers /robots.txt with the site's own web page. */
function isWebPage(body: string | null): boolean {
  return /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype|html|head|body)\b/i.test(body ?? "");
}

const robotsState = (m: SiteMetaComparable) => stateOf(m.robotsTxtStatus, !isWebPage(m.robotsTxtContent));
const sitemapState = (m: SiteMetaComparable) => stateOf(m.sitemapStatus, true);
const llmsState = (m: SiteMetaComparable) => stateOf(m.llmsTxtStatus ?? null, Boolean(m.llmsTxtHash));

/**
 * The last capture worth comparing with, and whether the file was lost.
 *
 * A 404 is an answer and counts at once. An unclear capture counts only when
 * the one before it was unclear too, and then exactly once: one slow or
 * overloaded moment must not read as "your sitemap is gone".
 */
function settle(
  earlier: readonly SiteMetaComparable[],
  current: SiteMetaComparable,
  state: (m: SiteMetaComparable) => FileState,
): { before: SiteMetaComparable; lost: boolean; now: FileState } | null {
  const run = earlier.findIndex((m) => state(m) !== "unclear");
  if (run === -1) return null; // never seen clearly: nothing to compare with
  const before = earlier[run];
  const now = state(current);
  const was = state(before) === "there";
  if (now === "unclear") return run === 1 && was ? { before, lost: true, now } : null;
  return { before, lost: was && now === "gone" && run < 2, now };
}

/** robots.txt as rules only: comments, blank lines, spacing and letter case of the fields do not count. */
function robotsRules(content: string | null): string {
  return (content ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter(Boolean)
    .map((line) => line.replace(/^([\w-]+)\s*:\s*/, (_, field: string) => `${field.toLowerCase()}:`))
    .join("\n");
}

/**
 * Compare a site-meta capture with the earlier ones, newest first (site meta
 * has no user-approved baseline concept). No earlier capture, no signals.
 *
 * `siteDown`: every page of this scan failed. That is one problem and the
 * pages already say so; robots.txt, sitemap and llms.txt answering with the
 * same error are not three more.
 */
export function compareSiteMeta(
  earlier: readonly SiteMetaComparable[],
  current: SiteMetaComparable,
  options: { siteDown?: boolean } = {},
): ScoredChange[] {
  if (earlier.length === 0 || options.siteDown) return [];

  const signals: ChangeSignal[] = [];

  // robots.txt
  const robots = settle(earlier, current, robotsState);
  if (robots) {
    const { before, now } = robots;
    const had = robotsState(before) === "there";
    if (robots.lost) {
      signals.push({
        kind: "robots_txt_removed",
        previousStatus: before.robotsTxtStatus as number,
        currentStatus: current.robotsTxtStatus,
      });
    } else if (now === "there" && (!had || robotsRules(before.robotsTxtContent) !== robotsRules(current.robotsTxtContent))) {
      signals.push({
        kind: "robots_txt_changed",
        appeared: !had,
        newlyBlocksAll:
          robotsBlocksAll(current.robotsTxtContent ?? "") && !(had && robotsBlocksAll(before.robotsTxtContent ?? "")),
        previous: had ? before.robotsTxtContent : null,
        current: current.robotsTxtContent,
      });
    }

    // AI crawlers: which ones robots.txt keeps out of the whole site. A
    // missing robots.txt allows everyone. Skipped when the whole site was just
    // blocked for every crawler - that CRITICAL already says it.
    const blockedEveryone = signals.some((sig) => sig.kind === "robots_txt_changed" && sig.newlyBlocksAll);
    if (now !== "unclear" && !blockedEveryone) {
      const wasBlocked = new Set(blockedAiCrawlers(had ? (before.robotsTxtContent ?? "") : "").map((c) => c.agent));
      const blocked = blockedAiCrawlers(now === "there" ? (current.robotsTxtContent ?? "") : "");
      const newly = blocked.filter((c) => !wasBlocked.has(c.agent));
      if (newly.length > 0) {
        signals.push({
          kind: "ai_crawlers_blocked",
          crawlers: newly.map((c) => `${c.agent} (${c.owner})`),
          highImpact: newly.some((c) => HIGH_IMPACT_AI_AGENTS.has(c.agent)),
        });
      }
      const blockedNow = new Set(blocked.map((c) => c.agent));
      const unblocked = [...wasBlocked].filter((a) => !blockedNow.has(a));
      if (unblocked.length > 0) signals.push({ kind: "ai_crawlers_unblocked", crawlers: unblocked });
    }
  }

  // llms.txt - only captures that looked for it.
  if (current.llmsTxtStatus !== undefined) {
    const llms = settle(earlier.filter((m) => m.llmsTxtStatus !== undefined), current, llmsState);
    if (llms?.lost) {
      signals.push({ kind: "llms_txt_removed", currentStatus: current.llmsTxtStatus ?? null });
    } else if (llms?.now === "there") {
      if (llmsState(llms.before) === "gone") signals.push({ kind: "llms_txt_appeared" });
      else if (llms.before.llmsTxtHash !== current.llmsTxtHash) signals.push({ kind: "llms_txt_changed" });
    }
  }

  // sitemap
  const sitemap = settle(earlier, current, sitemapState);
  if (sitemap) {
    const sitemapUrl = current.sitemapUrl ?? sitemap.before.sitemapUrl ?? "sitemap.xml";
    // A capture that could not read a child sitemap has no count: use the last one that has.
    const counted = earlier.find((m) => sitemapState(m) === "there" && m.sitemapUrlCount !== null);
    if (sitemap.lost) {
      signals.push({ kind: "sitemap_removed", sitemapUrl, currentStatus: current.sitemapStatus });
    } else if (
      sitemap.now === "there" &&
      sitemapState(sitemap.before) === "there" &&
      counted &&
      current.sitemapUrlCount !== null &&
      counted.sitemapUrlCount! >= SIGNIFICANT_SHRINK_MIN_PREVIOUS &&
      current.sitemapUrlCount < counted.sitemapUrlCount! / 2
    ) {
      signals.push({
        kind: "sitemap_url_count",
        previous: counted.sitemapUrlCount!,
        current: current.sitemapUrlCount,
        sitemapUrl,
      });
    } else if (sitemap.now === "there" && sitemap.before.sitemapHash !== current.sitemapHash) {
      signals.push({ kind: "sitemap_content_changed", sitemapUrl });
    }
  }

  return signals
    .map(scoreChange)
    .filter((change): change is ScoredChange => change !== null);
}

/**
 * Whether a reported loss is over, judged by the newest capture. False when
 * that capture cannot tell: an unclear answer closes nothing.
 */
export function siteMetaRecovered(changeType: string, previousValue: string | null, current: SiteMetaComparable): boolean {
  const robots = robotsState(current);
  switch (changeType) {
    case "robots_txt_removed":
      return robots === "there";
    case "robots_txt_blocks_all":
      return robots === "gone" || (robots === "there" && !robotsBlocksAll(current.robotsTxtContent ?? ""));
    case "ai_crawlers_blocked":
      return robots === "gone" || (robots === "there" && blockedAiCrawlers(current.robotsTxtContent ?? "").length === 0);
    case "llms_txt_removed":
      return current.llmsTxtStatus !== undefined && llmsState(current) === "there";
    case "sitemap_removed":
      return sitemapState(current) === "there";
    case "sitemap_shrank": {
      const before = Number(/^(\d+)/.exec(previousValue ?? "")?.[1] ?? NaN);
      return sitemapState(current) === "there" && current.sitemapUrlCount !== null && current.sitemapUrlCount >= before * 0.8;
    }
    default:
      return false;
  }
}

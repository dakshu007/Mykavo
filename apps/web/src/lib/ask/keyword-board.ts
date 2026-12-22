import { brandTermsFor, findStrikingDistance, isBranded, typicalCtr, type QueryPageRow } from "@mykavo/shared";
import type { KeywordKind, KeywordPick } from "@/lib/ask/ui-keywords";

/**
 * The keyword board: which searches a page already shows up for and could win
 * with some work. Three groups, each with its own kind of fix:
 *   close:     ranks just below the top (positions 8 to 20), so a stronger
 *              page can move up.
 *   unclicked: ranks near the top but few people click, so the title and
 *              description need work.
 *   slipping:  lost clicks or places against the 28 days before.
 *
 * Pure and deterministic, from Search Console's own numbers. The only
 * estimate is the extra clicks, from a fixed CTR curve, and it is labelled as
 * an estimate wherever it is shown.
 */

export interface QueryPeriodRow {
  query: string;
  period: "CURRENT" | "PREVIOUS";
  clicks: number;
  impressions: number;
  position: number;
}

export type KeywordGroups = Record<KeywordKind, KeywordPick[]>;

/** Below this share of the usual CTR for its position, a result is being passed over. */
const LOW_CTR_SHARE = 0.5;
const MIN_UNCLICKED_IMPRESSIONS = 50;
/** Too few clicks or impressions and a "drop" is just noise. */
const MIN_LOST_CLICKS = 3;
const MIN_SLIP_IMPRESSIONS = 50;

const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildKeywordGroups(rows: QueryPageRow[], periods: QueryPeriodRow[], siteUrl: string): KeywordGroups {
  const brandTerms = brandTermsFor(siteUrl);
  // Each search once, against the page Google shows most for it.
  const byQuery = new Map<string, QueryPageRow[]>();
  for (const row of rows) {
    const query = row.query.trim().toLowerCase();
    if (!query || !row.page) continue;
    byQuery.set(query, [...(byQuery.get(query) ?? []), { ...row, query }]);
  }
  for (const list of byQuery.values()) list.sort((a, b) => b.impressions - a.impressions || a.position - b.position);
  const others = (query: string) => (byQuery.get(query) ?? []).slice(1, 4).map((r) => r.page);

  const close = findStrikingDistance(rows, { brandTerms }).map(
    (o): KeywordPick => ({
      kind: "close",
      query: o.query,
      page: o.page,
      position: o.position,
      impressions: o.impressions,
      clicks: o.clicks,
      ctrPercent: round1(o.ctr * 100),
      extraClicks: o.estimatedExtraClicks,
      ...(o.action === "supporting_post" ? { postHelps: true } : {}),
      alsoRanking: o.competingPages.slice(0, 3),
    }),
  );

  const unclicked: KeywordPick[] = [];
  for (const [query, [main]] of byQuery) {
    if (!main || isBranded(query, brandTerms) || main.position >= 7.5 || main.impressions < MIN_UNCLICKED_IMPRESSIONS) continue;
    const usual = typicalCtr(main.position);
    if (main.ctr >= usual * LOW_CTR_SHARE) continue;
    const extraClicks = Math.round(main.impressions * (usual - main.ctr));
    if (extraClicks < 1) continue;
    unclicked.push({
      kind: "unclicked",
      query,
      page: main.page,
      position: round1(main.position),
      impressions: main.impressions,
      clicks: main.clicks,
      ctrPercent: round1(main.ctr * 100),
      extraClicks,
      alsoRanking: others(query),
    });
  }
  unclicked.sort((a, b) => b.extraClicks! - a.extraClicks! || a.query.localeCompare(b.query));

  // Only searches present in both periods: Search Console gives the top 100
  // of each, so a missing one may simply have dropped off the list.
  const before = new Map(periods.filter((p) => p.period === "PREVIOUS").map((p) => [p.query.trim().toLowerCase(), p]));
  const slipping: (KeywordPick & { lost: number })[] = [];
  for (const now of periods) {
    if (now.period !== "CURRENT") continue;
    const query = now.query.trim().toLowerCase();
    const was = before.get(query);
    const main = byQuery.get(query)?.[0];
    if (!was || !main) continue;
    const lost = was.clicks - now.clicks;
    const clicksFell = lost >= MIN_LOST_CLICKS && lost / was.clicks >= 0.25;
    const placesFell = now.position - was.position >= 2 && was.position <= 20 && Math.max(now.impressions, was.impressions) >= MIN_SLIP_IMPRESSIONS;
    if (!clicksFell && !placesFell) continue;
    slipping.push({
      kind: "slipping",
      query,
      page: main.page,
      position: round1(now.position),
      impressions: now.impressions,
      clicks: now.clicks,
      ctrPercent: now.impressions > 0 ? round1((now.clicks / now.impressions) * 100) : 0,
      extraClicks: null,
      before: { clicks: was.clicks, position: round1(was.position) },
      alsoRanking: others(query),
      lost,
    });
  }
  slipping.sort((a, b) => b.lost - a.lost || b.impressions - a.impressions || a.query.localeCompare(b.query));

  return {
    close,
    unclicked,
    slipping: slipping.map((s) => {
      const { lost, ...pick } = s;
      void lost;
      return pick;
    }),
  };
}

/** The same page however it is written: host without www, no trailing slash, no fragment. */
export function pageKey(page: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(page) ? page : `https://${page}`);
    return `${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`;
  } catch {
    return null;
  }
}

const STOP = new Set("a an and are as at be by for from how in is it of on or that the this to vs what when where which who why with your you my do does can".split(" "));

function words(text: string): string[] {
  return text.toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Loose match: "monitor", "monitors" and "monitoring" count as the same word, as do "agency" and "agencies". */
function stem(w: string): string {
  if (w.length < 4) return w;
  const one = w.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
  const base = one.replace(/(ing|er|ed)$/, "");
  return (base.length >= 3 ? base.replace(/([^aeiou])\1$/, "$1") : one).replace(/e$/, "");
}

export type Coverage = "all words" | "some words" | "none";

export interface PageText {
  title: string | null;
  description: string | null;
  h1: string[];
  headings: string[];
  body: string;
}

/** Where a search's words appear on a page. A guide for writing, not a ranking factor. */
export function coverageOf(query: string, page: PageText) {
  const asked = [...new Set(words(query).filter((w) => !STOP.has(w)))];
  const wanted = [...new Set(asked.map(stem))];
  const check = (text: string): Coverage => {
    if (wanted.length === 0) return "none";
    const have = new Set(words(text).map(stem));
    const n = wanted.filter((w) => have.has(w)).length;
    return n === wanted.length ? "all words" : n > 0 ? "some words" : "none";
  };
  const body = new Set(words(page.body).map(stem));
  return {
    title: check(page.title ?? ""),
    description: check(page.description ?? ""),
    h1: check(page.h1.join(" ")),
    // The best single heading: words scattered over ten headings answer nothing.
    aHeading: page.headings.map(check).sort((a, b) => RANK[a] - RANK[b])[0] ?? ("none" as Coverage),
    missingFromPage: asked.filter((w) => !body.has(stem(w))),
  };
}
const RANK: Record<Coverage, number> = { "all words": 0, "some words": 1, none: 2 };

/** The words a visitor reads, from raw HTML: no scripts, styles or tags. */
export function visibleText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<head\b[\s\S]*?<\/head\s*>/i, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;|&rsquo;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

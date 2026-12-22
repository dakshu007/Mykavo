import { prisma } from "@mykavo/database";
import { findStrikingDistance, brandTermsFor, isGscReauthMessage } from "@mykavo/shared";
import { hostOf } from "@/lib/ask/briefing";
import { buildKeywordGroups, type KeywordGroups } from "@/lib/ask/keyword-board";
import type { KeywordKind } from "@/lib/ask/ui-keywords";
import { limitForPlan } from "@/lib/keywords/striking";

/**
 * Loading for the keyword board, Kavo's keyword tool and the first screen.
 * Reads only what the daily Search Console sync stored, inside the caller's
 * workspace. On the Free plan the rows past the limit never leave the server.
 */

/** Where a site stands with Search Console. */
export type SearchState = "connect" | "property" | "reconnect" | "syncing" | "ready";

export interface KeywordSite {
  id: string;
  host: string;
  state: SearchState;
}

export interface KeywordBoardData {
  sites: KeywordSite[];
  /** The site shown, or null when the workspace has none. */
  site: KeywordSite | null;
  groups: KeywordGroups;
  /** Rows the Free plan leaves out, per group. */
  hidden: Record<KeywordKind, number>;
  lastSyncAt: string | null;
  freePlan: boolean;
  /** Connecting Search Console needs an owner or admin. */
  canConnect: boolean;
}

const MAX_PER_GROUP = 40;
const KINDS: KeywordKind[] = ["close", "unclicked", "slipping"];

export function searchState(
  c: { property: string | null; lastSyncAt: Date | null; lastError: string | null } | null,
): SearchState {
  if (!c) return "connect";
  if (isGscReauthMessage(c.lastError)) return "reconnect";
  if (!c.property) return "property";
  return c.lastSyncAt ? "ready" : "syncing";
}

/** Every search group for one website, cut to the plan. */
export async function loadKeywordGroups(
  site: { id: string; url: string },
  freePlan: boolean,
): Promise<{ groups: KeywordGroups; hidden: Record<KeywordKind, number>; hasData: boolean }> {
  const [rows, periods] = await Promise.all([
    prisma.gscQueryPage.findMany({
      where: { websiteId: site.id },
      select: { query: true, page: true, clicks: true, impressions: true, ctr: true, position: true },
    }),
    prisma.gscDimensionRow.findMany({
      where: { websiteId: site.id, dimension: "QUERY" },
      select: { key: true, period: true, clicks: true, impressions: true, position: true },
    }),
  ]);
  const all = buildKeywordGroups(rows, periods.map((p) => ({ ...p, query: p.key })), site.url);
  const groups = { close: [], unclicked: [], slipping: [] } as KeywordGroups;
  const hidden = { close: 0, unclicked: 0, slipping: 0 };
  for (const kind of KINDS) {
    const cut = limitForPlan(all[kind], freePlan);
    groups[kind] = cut.visible.slice(0, MAX_PER_GROUP);
    hidden[kind] = cut.hiddenCount;
  }
  return { groups, hidden, hasData: rows.length > 0 };
}

/** Every website in the workspace, oldest first, with where its Search Console connection stands. */
export async function loadSearchSites(workspaceId: string) {
  const websites = await prisma.website.findMany({
    where: { workspaceId },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, url: true, gscConnection: { select: { property: true, lastSyncAt: true, lastError: true } } },
  });
  return websites.map((w) => ({ id: w.id, url: w.url, host: hostOf(w.url), state: searchState(w.gscConnection), lastSyncAt: w.gscConnection?.lastSyncAt ?? null }));
}

export async function loadKeywordBoard(params: {
  workspaceId: string;
  planId: string;
  canConnect: boolean;
  /** The site to show; the first one with data otherwise. */
  websiteId: string | null;
}): Promise<KeywordBoardData> {
  const websites = await loadSearchSites(params.workspaceId);
  const sites = websites.map((w): KeywordSite => ({ id: w.id, host: w.host, state: w.state }));
  // Sites with something to show come first in the picker.
  sites.sort((a, b) => Number(b.state === "ready") - Number(a.state === "ready"));
  const site = sites.find((s) => s.id === params.websiteId) ?? sites[0] ?? null;
  const freePlan = params.planId === "free";
  const base = { sites, site, freePlan, canConnect: params.canConnect };
  const row = site ? websites.find((w) => w.id === site.id)! : null;
  if (!site || !row || site.state !== "ready") {
    return {
      ...base,
      groups: { close: [], unclicked: [], slipping: [] },
      hidden: { close: 0, unclicked: 0, slipping: 0 },
      lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
    };
  }
  const { groups, hidden } = await loadKeywordGroups(row, freePlan);
  return { ...base, groups, hidden, lastSyncAt: row.lastSyncAt?.toISOString() ?? null };
}

/** The first screen's teaser: the best searches to win on one site, or the offer to connect. */
export interface KeywordTeaser {
  /** No site has Search Console yet. */
  connect: boolean;
  websiteId: string | null;
  host: string | null;
  picks: { query: string; page: string; position: number; impressions: number }[];
}

/**
 * Deliberately light, since it runs on every visit to the first screen: it
 * reads a few candidate rows, then only the other pages of those searches.
 */
export async function loadKeywordTeaser(websites: { id: string; url: string }[]): Promise<KeywordTeaser | null> {
  if (websites.length === 0) return null;
  const connections = await prisma.gscConnection.findMany({
    where: { websiteId: { in: websites.map((w) => w.id) } },
    select: { websiteId: true, property: true, lastSyncAt: true },
  });
  if (connections.length === 0) return { connect: true, websiteId: null, host: null, picks: [] };
  const synced = new Set(connections.filter((c) => c.property && c.lastSyncAt).map((c) => c.websiteId));
  for (const site of websites.filter((w) => synced.has(w.id)).slice(0, 3)) {
    const select = { query: true, page: true, clicks: true, impressions: true, ctr: true, position: true } as const;
    const near = await prisma.gscQueryPage.findMany({
      where: { websiteId: site.id, position: { gte: 7.5, lt: 20.5 }, impressions: { gte: 20 } },
      orderBy: { impressions: "desc" },
      take: 40,
      select,
    });
    if (near.length === 0) continue;
    const rows = await prisma.gscQueryPage.findMany({
      where: { websiteId: site.id, query: { in: [...new Set(near.map((r) => r.query))] } },
      take: 200,
      select,
    });
    const picks = findStrikingDistance(rows, { brandTerms: brandTermsFor(site.url) }).slice(0, 3);
    if (picks.length === 0) continue;
    return {
      connect: false,
      websiteId: site.id,
      host: hostOf(site.url),
      picks: picks.map((p) => ({ query: p.query, page: p.page, position: p.position, impressions: p.impressions })),
    };
  }
  return null;
}

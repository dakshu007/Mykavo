/**
 * The first screen's briefing: how the workspace's monitored sites are doing
 * right now, from what MyKavo already recorded. No AI, no page fetches, and
 * it never counts against the question allowance. Pure; the route loads.
 */

import type { ChangeSeverity, WebsiteStatus } from "@mykavo/database";
import type { KeywordTeaser } from "@/lib/ask/keyword-data";

export type SiteState = "down" | "critical" | "attention" | "ok" | "waiting" | "paused";

export interface BriefingSite {
  id: string;
  host: string;
  state: SiteState;
  /** Unreviewed changes of medium severity or higher. */
  open: number;
  lastScanAt: string | null;
  /** The health score of the newest finished site audit, 0 to 100. Absent before the first one. */
  seoScore?: number;
  /** The most severe of those changes, the newest one when several tie. */
  top?: BriefingChange;
}

export interface BriefingChange {
  id: string;
  title: string;
  severity: ChangeSeverity;
  detectedAt: string;
}

export interface Briefing {
  sites: BriefingSite[];
  /** All monitored websites; `sites` lists the ones that need attention first, at most MAX_SITES. */
  totalSites: number;
  needAttention: number;
  /** Whether this person may mark a change as expected (everyone but a viewer). */
  canApprove: boolean;
  /** Searches worth winning, or the offer to connect Search Console. Absent when there is nothing to say. */
  keywords?: KeywordTeaser;
}

export const MAX_SITES = 6;
/** What is worth a person's attention on this screen. */
export const BRIEFING_SEVERITIES: ChangeSeverity[] = ["CRITICAL", "HIGH", "MEDIUM"];

const URGENCY: Record<SiteState, number> = { down: 0, critical: 1, attention: 2, waiting: 3, ok: 4, paused: 5 };

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function buildBriefing(input: {
  websites: { id: string; url: string; status: WebsiteStatus; lastScanAt: Date | null }[];
  openChanges: { websiteId: string; severity: ChangeSeverity; count: number }[];
  downWebsiteIds: string[];
  /** At most one per website: its most severe open change. */
  topChanges: { id: string; websiteId: string; title: string; severity: ChangeSeverity; detectedAt: Date }[];
  /** At most one per website: its newest finished audit. */
  audits?: { websiteId: string; healthScore: number | null }[];
  canApprove?: boolean;
}): Briefing {
  const down = new Set(input.downWebsiteIds);
  const tops = new Map(input.topChanges.map((c) => [c.websiteId, c]));
  const scores = new Map((input.audits ?? []).map((a) => [a.websiteId, a.healthScore]));
  const sites = input.websites.map((w): BriefingSite => {
    const mine = input.openChanges.filter((c) => c.websiteId === w.id);
    const open = mine.reduce((n, c) => n + c.count, 0);
    const state: SiteState =
      w.status === "PAUSED"
        ? "paused"
        : down.has(w.id)
          ? "down"
          : mine.some((c) => c.severity === "CRITICAL" && c.count > 0)
            ? "critical"
            : open > 0 || w.status === "ERROR"
              ? "attention"
              : w.lastScanAt
                ? "ok"
                : "waiting";
    const top = open > 0 && state !== "paused" ? tops.get(w.id) : undefined;
    const seoScore = scores.get(w.id);
    return {
      id: w.id,
      host: hostOf(w.url),
      state,
      open,
      lastScanAt: w.lastScanAt?.toISOString() ?? null,
      ...(typeof seoScore === "number" ? { seoScore } : {}),
      ...(top ? { top: { id: top.id, title: top.title, severity: top.severity, detectedAt: top.detectedAt.toISOString() } } : {}),
    };
  });
  sites.sort((a, b) => URGENCY[a.state] - URGENCY[b.state] || b.open - a.open || a.host.localeCompare(b.host));
  return {
    sites: sites.slice(0, MAX_SITES),
    totalSites: sites.length,
    needAttention: sites.filter((s) => URGENCY[s.state] <= URGENCY.attention).length,
    canApprove: input.canApprove ?? false,
  };
}

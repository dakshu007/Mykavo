/**
 * What a website's earlier change events say, loaded once per scan for the
 * alert rules in @mykavo/comparison-engine (alerts.ts): what is already
 * reported, what is still open, and what its owner decided before.
 */

import { prisma } from "@mykavo/database";
import {
  changeConditionKey,
  KNOWN_CHANGE_STATUSES,
  KNOWN_PAGE_CHANGE_STATUSES,
  type KnownChange,
  type PastChange,
} from "@mykavo/comparison-engine";
import { groupedPages, learnedOf, type GroupedPage } from "@mykavo/shared";

/** How far back decisions and comings and goings count. */
const LEARNING_DAYS = 120;
const MAX_PAST = 3000;

const reportedOnPage: readonly string[] = KNOWN_PAGE_CHANGE_STATUSES;
const reportedOnSite: readonly string[] = KNOWN_CHANGE_STATUSES;

export interface OpenEvent extends KnownChange {
  id: string;
  status: string;
  monitoredPageId: string | null;
  previousSnapshotId: string | null;
  previousValue: string | null;
  /** The pages of a grouped change. */
  pages: GroupedPage[];
  /** The links of a broken links change. */
  brokenUrls: string[];
  metadata: Record<string, unknown>;
}

export interface AlertHistory {
  /** Already reported, per page, against its current baseline. */
  knownByPage: Map<string, KnownChange[]>;
  /** Condition keys of site-wide changes that are open or ignored. */
  siteKeys: Set<string>;
  /** The same, counting approved ones: for changes measured from the baselines. */
  siteKeysWithApproved: Set<string>;
  open: OpenEvent[];
  /** Broken links in an open or ignored change. */
  reportedBrokenLinks: Set<string>;
  /** Broken links someone approved: known for as long as they stay broken. */
  approvedBrokenLinks: Set<string>;
  /** Pages still monitored against a baseline. */
  livePages: Set<string>;
  past: PastChange[];
}

function brokenUrlsOf(metadata: Record<string, unknown>): string[] {
  if (Array.isArray(metadata.brokenUrls)) return metadata.brokenUrls.filter((u): u is string => typeof u === "string");
  // Events from before every URL was kept: the sample is what there is.
  if (!Array.isArray(metadata.brokenLinks)) return [];
  return metadata.brokenLinks
    .map((l) => (typeof l === "object" && l !== null ? (l as { url?: unknown }).url : null))
    .filter((u): u is string => typeof u === "string");
}

export async function loadAlertHistory({ websiteId, scanId }: { websiteId: string; scanId: string }): Promise<AlertHistory> {
  const baselines = await prisma.baseline.findMany({
    where: { websiteId, status: "ACTIVE" },
    select: { monitoredPageId: true, pageSnapshotId: true },
  });
  const baselineOf = new Map(baselines.map((b) => [b.monitoredPageId, b.pageSnapshotId]));

  const select = {
    id: true,
    scanId: true,
    status: true,
    monitoredPageId: true,
    previousSnapshotId: true,
    changeType: true,
    category: true,
    severity: true,
    previousValue: true,
    currentValue: true,
    metadata: true,
  } as const;
  const [rows, older] = await Promise.all([
    // Everything that can still count as reported, however old.
    prisma.changeEvent.findMany({
      where: {
        websiteId,
        scanId: { not: scanId },
        OR: [
          { status: { in: ["NEW", "REVIEWED"] } },
          { status: { in: ["IGNORED", "APPROVED"] }, previousSnapshotId: { in: [...baselineOf.values()] } },
          { status: { in: ["IGNORED", "APPROVED"] }, monitoredPageId: null },
        ],
      },
      select,
    }),
    prisma.changeEvent.findMany({
      where: {
        websiteId,
        scanId: { not: scanId },
        OR: [
          { detectedAt: { gte: new Date(Date.now() - LEARNING_DAYS * 86_400_000) } },
          // "Alert me about this again" does not wear off.
          { metadata: { path: ["keepAlerting"], equals: true } },
        ],
      },
      orderBy: { detectedAt: "desc" },
      take: MAX_PAST,
      select,
    }),
  ]);

  const history: AlertHistory = {
    knownByPage: new Map(),
    siteKeys: new Set(),
    siteKeysWithApproved: new Set(),
    open: [],
    reportedBrokenLinks: new Set(),
    approvedBrokenLinks: new Set(),
    livePages: new Set(baselineOf.keys()),
    past: [],
  };
  const addKnown = (pageId: string, baseline: string | null, known: KnownChange) => {
    if (baseline === null || baselineOf.get(pageId) !== baseline) return;
    const list = history.knownByPage.get(pageId);
    if (list) list.push(known);
    else history.knownByPage.set(pageId, [known]);
  };

  for (const row of rows) {
    const metadata = (typeof row.metadata === "object" && row.metadata !== null ? row.metadata : {}) as Record<string, unknown>;
    const pages = row.monitoredPageId ? [] : groupedPages(metadata);
    // Turned down by learning: repeats are matched on what it really was.
    const severity = learnedOf(metadata)?.from ?? row.severity;
    const event: OpenEvent = { ...row, severity, pages, brokenUrls: brokenUrlsOf(metadata), metadata };
    if (row.status === "NEW" || row.status === "REVIEWED") history.open.push(event);
    if (reportedOnPage.includes(row.status)) {
      if (row.monitoredPageId) addKnown(row.monitoredPageId, row.previousSnapshotId, event);
      for (const p of pages) {
        addKnown(p.pageId, p.baseline, {
          changeType: row.changeType,
          category: row.category,
          severity: p.severity,
          previousValue: p.previous,
          currentValue: p.current,
        });
      }
    }
    if (!row.monitoredPageId && pages.length === 0) {
      const key = changeConditionKey(event);
      history.siteKeysWithApproved.add(key);
      const reported = reportedOnSite.includes(row.status);
      if (reported) history.siteKeys.add(key);
      if (row.changeType === "internal_links_broken") {
        for (const url of event.brokenUrls) (reported ? history.reportedBrokenLinks : history.approvedBrokenLinks).add(url);
      }
    }
  }
  history.past = older.map((row) => {
    const metadata = (typeof row.metadata === "object" && row.metadata !== null ? row.metadata : {}) as Record<string, unknown>;
    return {
      changeType: row.changeType,
      status: row.status,
      previousValue: row.previousValue,
      currentValue: row.currentValue,
      pageIds: row.monitoredPageId ? [row.monitoredPageId] : groupedPages(metadata).map((p) => p.pageId),
      baseline: row.previousSnapshotId,
      scanId: row.scanId,
      keep: metadata.keepAlerting === true,
    };
  });
  return history;
}

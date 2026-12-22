/**
 * What the alert rules leave on a change event's `metadata`: the pages of a
 * change found on several, and why an alert was turned down. Written by the
 * comparison (packages/comparison-engine/src/alerts.ts), read by everything
 * that shows a change, so the shapes live here.
 */

type Severity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

/** One page of a grouped change, kept on the event's metadata.pages. */
export interface GroupedPage {
  pageId: string;
  url: string;
  /** The baseline it differs from: a new baseline makes the change new again. */
  baseline: string;
  /** What the scan captured: what "Update baseline" promotes. */
  snapshot: string;
  severity: Severity;
  previous: string | null;
  current: string | null;
  /** What changed on this page in particular, when there is more to say. */
  note?: string;
}

/** The pages of a grouped change, read back from stored metadata. */
export function groupedPages(metadata: unknown): GroupedPage[] {
  const list = typeof metadata === "object" && metadata !== null ? (metadata as { pages?: unknown }).pages : null;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (p): p is GroupedPage =>
      typeof p === "object" && p !== null && typeof p.pageId === "string" && typeof p.url === "string" && typeof p.baseline === "string",
  );
}

export type LearnedReason = "comes_and_goes" | "changes_often" | "approved" | "ignored";

export interface Learned {
  reason: LearnedReason;
  /** On how many earlier scans. */
  times: number;
  /** The severity it would have had. */
  from: Severity;
}

/** What learning decided about a stored change, read back from its metadata. */
export function learnedOf(metadata: unknown): Learned | null {
  const l = typeof metadata === "object" && metadata !== null ? (metadata as { learned?: Partial<Learned> }).learned : null;
  if (!l || typeof l.times !== "number" || typeof l.from !== "string") return null;
  if (!l.reason || !["comes_and_goes", "changes_often", "approved", "ignored"].includes(l.reason)) return null;
  return { reason: l.reason, times: l.times, from: l.from };
}

/** The same, in a sentence for the person reading it. */
export function learnedSentence(l: Learned): string {
  const times = l.times === 1 ? "once" : l.times === 2 ? "twice" : `${l.times} times`;
  switch (l.reason) {
    case "comes_and_goes":
      return `This has come and gone ${times} before on this website, so MyKavo lists it without alerting you.`;
    case "changes_often":
      return `This changed ${times} before on this website, so MyKavo lists it without alerting you.`;
    case "approved":
      return `You approved this kind of change here ${times} before, so MyKavo lists it without alerting you.`;
    case "ignored":
      return `You ignored this here ${times} before, so MyKavo lists it without alerting you.`;
  }
}

/** Where a change is, in words: a path, "3 pages", or "Site-wide". */
export function changeLocation(change: { pageUrl: string | null; metadata: unknown }): string {
  if (change.pageUrl) {
    try {
      const u = new URL(change.pageUrl);
      return u.pathname + u.search;
    } catch {
      return change.pageUrl;
    }
  }
  const pages = groupedPages(change.metadata).length;
  return pages > 0 ? `${pages} pages` : "Site-wide";
}

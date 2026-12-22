/**
 * From "what differs on each page" to "what is worth telling someone".
 *
 * The comparison finds every difference, on every page, on every scan. Said
 * one by one that is noise: in 60 days of production, one tag missing from 15
 * pages was 15 HIGH alerts, and a rotating list was a new HIGH alert on 11
 * scans in a row. These rules turn the list into one line per real event:
 *
 * - dropEchoes: a redesigned page is one change, not that plus its text,
 *   links and weight.
 * - isKnown: a change already reported is not reported again, whatever its
 *   exact percentage or count is today.
 * - groupAcrossPages: the same change on several pages is one change.
 * - learnFrom: what this website's own history says about a kind of change:
 *   it comes and goes, or its owner keeps approving or ignoring it.
 * - isOver: a reported problem that is no longer there closes itself.
 *
 * Pure functions, no severity rules of their own (those are in
 * @mykavo/severity-engine); the worker loads the history and stores results.
 */

import { compareSeverity, type ScoredChange, type Severity } from "@mykavo/severity-engine";
import { changeConditionKey } from "./dedupe";

export type AlertChange = ScoredChange & { metadata?: Record<string, unknown> };

/** Page values kept on a grouped change are cut to this, so its row stays small. */
const VALUE_MAX = 300;
const clip = (v: string | null): string | null => (v !== null && v.length > VALUE_MAX ? `${v.slice(0, VALUE_MAX)}…` : v);

/* ---------- One page: what a redesign already says ---------- */

/** What a page rebuilt from scratch implies. SEO tags, scripts and monitored elements still speak for themselves. */
const REDESIGN_ECHOES: ReadonlySet<string> = new Set([
  "text_changed",
  "visual_difference",
  "h1_changed",
  "internal_links_removed",
  "page_weight_increased",
  "request_count_increased",
]);

export function dropEchoes(changes: AlertChange[]): AlertChange[] {
  if (!changes.some((c) => c.changeType === "page_redesigned")) return changes;
  return changes.filter((c) => !REDESIGN_ECHOES.has(c.changeType));
}

/**
 * When the website as a whole was redesigned, that headline is the alert. The
 * pages under it stay in the list, with their screenshots, one step down.
 */
export function underSiteRedesign(change: AlertChange): AlertChange {
  if (change.changeType !== "page_redesigned") return change;
  return { ...change, severity: "MEDIUM", notify: false };
}

/* ---------- Already reported ---------- */

/** A reported change, on one page against one baseline (or site-wide). */
export interface KnownChange {
  changeType: string;
  category: string;
  /** Its severity before learning turned it down (metadata.learned.from). */
  severity: string;
  currentValue: string | null;
  previousValue?: string | null;
}

const LOOKS: ReadonlySet<string> = new Set(["page_redesigned", "visual_difference"]);

/** Their value is a measurement that drifts from scan to scan; only getting worse is news. */
function isMeasured(c: { changeType: string; category: string }): boolean {
  return c.category === "VISUAL" || c.category === "PERFORMANCE" || c.changeType === "internal_links_removed";
}

/** gtag.js was called Tag Manager before the two were told apart; same tag, same condition. */
const SCRIPT_ALIASES: Record<string, string> = { "Google Tag Manager": "Google tag", "Google Analytics": "Google tag" };

function scriptOf(c: { previousValue?: string | null; currentValue: string | null }): string {
  const name = c.currentValue && c.currentValue !== "-" ? c.currentValue : (c.previousValue ?? "");
  return SCRIPT_ALIASES[name] ?? name;
}

function isScript(changeType: string): boolean {
  return changeType === "script_added" || changeType === "script_removed";
}

export function isKnown(change: AlertChange, known: readonly KnownChange[]): boolean {
  // Values are compared cut: a grouped change stored its pages' values that way.
  const keyOf = (c: { changeType: string; category: string; severity: string; currentValue: string | null }) =>
    changeConditionKey({ ...c, currentValue: clip(c.currentValue) });
  const key = keyOf(change);
  return known.some((k) => {
    // A page known to be redesigned keeps looking different, by a percentage
    // that hovers around the redesign line: all the same redesign.
    if (k.changeType === "page_redesigned" && LOOKS.has(change.changeType)) return true;
    if (k.changeType !== change.changeType) return false;
    if (isMeasured(change)) return compareSeverity(k.severity as Severity, change.severity) >= 0;
    if (isScript(change.changeType)) {
      // Rows from before previousValue was read say "-": the name is unknown, so they match nothing.
      return scriptOf(k) !== "" && scriptOf(k) === scriptOf(change);
    }
    return keyOf(k) === key;
  });
}

/* ---------- The same change on several pages ---------- */

export interface PageAlerts {
  pageId: string;
  url: string;
  baselineSnapshotId: string;
  currentSnapshotId: string;
  changes: AlertChange[];
}

/** One page of a grouped change, kept on the event's metadata.pages. */
export interface GroupedPage {
  pageId: string;
  url: string;
  /** The baseline it differs from: a new baseline makes the change new again. */
  baseline: string;
  severity: Severity;
  previous: string | null;
  current: string | null;
  /** What changed on this page in particular, when there is more to say. */
  note?: string;
}

export type StoredChange =
  | { pages: 1; page: PageAlerts; change: AlertChange }
  | { pages: number; page: null; change: AlertChange };

/** Same change on this many pages becomes one. */
const GROUP_FROM = 3;
/** Naming the same script or plugin twice says nothing new, so two pages are enough. */
const GROUP_NAMED_FROM = 2;
function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/** What makes two pages' changes "the same", or null when each needs its own page (screenshots, elements the owner chose). */
function groupKey(c: AlertChange): string | null {
  if (c.category === "VISUAL" || c.category === "CONVERSION") return null;
  if (isScript(c.changeType)) return `${c.changeType}|${scriptOf(c)}`;
  if (c.changeType === "http_status_changed") return `${c.changeType}|${c.currentValue}`;
  return c.changeType;
}

/** Titles that carry a number or a page's own wording, said for several pages. */
const GROUP_TITLES: Record<string, (pages: number) => string> = {
  text_changed: (n) => `Content changed on ${n} pages`,
  page_weight_increased: (n) => `${n} pages got heavier`,
  request_count_increased: (n) => `${n} pages make more requests`,
  response_time_increased: (n) => `${n} pages respond more slowly`,
  internal_links_removed: (n) => `Fewer internal links on ${n} pages`,
  robots_noindex: (n) => `${n} pages changed to noindex`,
  http_status_recovered: (n) => `${n} pages are reachable again`,
  login_wall: (n) => `${n} pages now redirect to a sign-in page`,
  platform_components_added: (n) => `Plugins or themes now active on ${n} pages`,
  platform_components_removed: (n) => `Plugins or themes no longer loading on ${n} pages`,
};

function mergeGroup(members: { page: PageAlerts; change: AlertChange }[]): AlertChange {
  // The most severe one speaks for the group; between equals, the one that says the most.
  const lead = members.reduce((a, b) => {
    const by = compareSeverity(b.change.severity, a.change.severity);
    return by > 0 || (by === 0 && (b.change.currentValue ?? "").length > (a.change.currentValue ?? "").length) ? b : a;
  }).change;
  const n = members.length;
  const paths = members.map((m) => pathOf(m.page.url));
  const where = `On ${n} pages: ${paths.slice(0, 4).join(", ")}${n > 4 ? ` and ${n - 4} more` : ""}.`;
  const same = (pick: (c: AlertChange) => string | null) =>
    members.every((m) => pick(m.change) === pick(lead)) ? pick(lead) : null;
  const pages: GroupedPage[] = members.map(({ page, change }) => ({
    pageId: page.pageId,
    url: page.url,
    baseline: page.baselineSnapshotId,
    severity: change.severity,
    previous: clip(change.previousValue),
    current: clip(change.currentValue),
    // "Content changed" has no before and after of its own: say which words.
    ...(change.changeType === "text_changed" ? { note: clip(change.description) as string } : {}),
  }));
  // Every page's own list of versions stays on the page rows; the headline names them once.
  const listsVersions = lead.changeType.startsWith("platform_");
  return {
    ...lead,
    title: GROUP_TITLES[lead.changeType]?.(n) ?? `${lead.title} on ${n} pages`,
    description: `${where} ${lead.description}`,
    previousValue: listsVersions ? lead.previousValue : same((c) => c.previousValue),
    currentValue: listsVersions ? lead.currentValue : same((c) => c.currentValue),
    metadata: { pages },
  };
}

export function groupAcrossPages(pages: readonly PageAlerts[]): StoredChange[] {
  const groups = new Map<string, { page: PageAlerts; change: AlertChange }[]>();
  const out: StoredChange[] = [];
  for (const page of pages) {
    for (const change of page.changes) {
      const key = groupKey(change);
      if (key === null) {
        out.push({ pages: 1, page, change });
        continue;
      }
      const list = groups.get(key);
      if (list) list.push({ page, change });
      else groups.set(key, [{ page, change }]);
    }
  }
  for (const members of groups.values()) {
    const type = members[0].change.changeType;
    const from = isScript(type) || type.startsWith("platform_") ? GROUP_NAMED_FROM : GROUP_FROM;
    if (members.length >= from) out.push({ pages: members.length, page: null, change: mergeGroup(members) });
    else for (const { page, change } of members) out.push({ pages: 1, page, change });
  }
  return out;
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

/* ---------- Learning from this website's history ---------- */

/** A past change event of the same website. */
export interface PastChange {
  changeType: string;
  status: string;
  previousValue: string | null;
  currentValue: string | null;
  /** The page, or the pages of a grouped change; empty for a site-wide one. */
  pageIds: string[];
  /** The baseline it was measured against, when it was on one page. */
  baseline: string | null;
  scanId: string;
  /** The owner said this one matters (metadata.keepAlerting), whatever its status is now. */
  keep: boolean;
}

export type LearnedReason = "comes_and_goes" | "changes_often" | "approved" | "ignored";

export interface Learned {
  reason: LearnedReason;
  /** On how many earlier scans. */
  times: number;
  /** The severity it would have had. */
  from: Severity;
}

/**
 * Only kinds of change where "it always does that" is a fair answer. A page
 * that is down, hidden from Google or missing its signup button is never
 * turned down, however often it happens.
 */
const LEARNABLE: ReadonlySet<string> = new Set([
  "script_removed",
  "script_added",
  "title_changed",
  "meta_description_changed",
  "h1_changed",
  "text_changed",
  "robots_changed",
  "robots_txt_changed",
  "visual_difference",
  "page_weight_increased",
  "request_count_increased",
  "response_time_increased",
  "platform_components_added",
  "platform_components_removed",
  "llms_txt_removed",
  "bot_challenge",
]);

/** A named script that vanished twice before, and came back each time, comes and goes. */
const RETURNS_NAMED = 2;
/** For the rest (a rotating headline, a carousel) it takes a clearer pattern. */
const CHANGES_OFTEN = 3;
const APPROVALS = 3;
const IGNORES = 2;

/**
 * What history says about this change on these pages, or null when it should
 * be reported as usual.
 *
 * "Comes and goes" counts the times it was really over in between: closed by
 * itself, or measured against another baseline. Rows from before repeats were
 * suppressed can say the same thing on every scan; those count once.
 * "Mark reviewed" on any of them is the owner saying it matters, and keeps
 * the alerts on.
 */
export function learnFrom(change: AlertChange, pageIds: readonly string[], past: readonly PastChange[]): Learned | null {
  if (!LEARNABLE.has(change.changeType) || change.severity === "CRITICAL") return null;
  const named = isScript(change.changeType);
  const pages = new Set(pageIds);
  const same = past.filter(
    (p) =>
      p.changeType === change.changeType &&
      (!named || scriptOf(p) === scriptOf(change)) &&
      (pages.size === 0 ? p.pageIds.length === 0 : p.pageIds.some((id) => pages.has(id))),
  );
  if (same.some((p) => p.keep || p.status === "REVIEWED")) return null;
  const scans = (status?: string) => new Set(same.filter((p) => !status || p.status === status).map((p) => p.scanId)).size;
  const learned = (reason: LearnedReason, times: number): Learned => ({ reason, times, from: change.severity });

  const ignored = scans("IGNORED");
  if (ignored >= (named ? 1 : IGNORES)) return learned("ignored", ignored);
  const approved = scans("APPROVED");
  if (approved >= APPROVALS) return learned("approved", approved);
  const times = new Set(same.map((p) => (p.status === "RESOLVED" ? `scan:${p.scanId}` : `base:${p.baseline ?? "site"}`))).size;
  if (named) return times >= RETURNS_NAMED ? learned("comes_and_goes", times) : null;
  return times >= CHANGES_OFTEN ? learned("changes_often", times) : null;
}

/** Turned down, not dropped: it stays in the list as LOW and sends nothing. */
export function applyLearning(change: AlertChange, learned: Learned | null): AlertChange {
  if (!learned) return change;
  const quiet = compareSeverity(change.severity, "LOW") > 0;
  return {
    ...change,
    severity: quiet ? "LOW" : change.severity,
    notify: false,
    metadata: { ...change.metadata, learned },
  };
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

/* ---------- All of it together ---------- */

/**
 * What to store for one scan: the pages' new changes, grouped, with this
 * website's history applied. `known` holds what is already reported per page.
 */
export function selectAlerts(input: {
  pages: readonly PageAlerts[];
  known: ReadonlyMap<string, readonly KnownChange[]>;
  past: readonly PastChange[];
  /** Most pages were rebuilt in this scan, which has its own headline. */
  siteRedesigned: boolean;
}): StoredChange[] {
  const fresh = input.pages.map((page) => ({
    ...page,
    changes: page.changes
      .filter((c) => !isKnown(c, input.known.get(page.pageId) ?? []))
      .map((c) => (input.siteRedesigned ? underSiteRedesign(c) : c)),
  }));
  return groupAcrossPages(fresh).map((stored) => {
    const pageIds = stored.page ? [stored.page.pageId] : groupedPages(stored.change.metadata).map((p) => p.pageId);
    return { ...stored, change: applyLearning(stored.change, learnFrom(stored.change, pageIds, input.past)) } as StoredChange;
  });
}

/* ---------- Over ---------- */

/**
 * Conditions that either hold or do not. The rest (a title edit, a plugin
 * update) are things that happened: they stay until someone looks at them.
 */
const CONDITIONS: ReadonlySet<string> = new Set([
  "http_status_changed",
  "bot_challenge",
  "login_wall",
  "final_url_changed",
  "redirect_appeared",
  "title_changed",
  "title_removed",
  "meta_description_changed",
  "meta_description_removed",
  "canonical_changed",
  "canonical_removed",
  "robots_noindex",
  "robots_changed",
  "h1_changed",
  "h1_removed",
  "text_changed",
  "internal_links_removed",
  "script_removed",
  "script_added",
  "page_weight_increased",
  "request_count_increased",
  "response_time_increased",
  "visual_difference",
  "page_redesigned",
  "conversion_element_missing",
  "conversion_element_hidden",
  "conversion_element_appeared",
  "conversion_element_text_changed",
  "conversion_element_href_changed",
]);

/**
 * True when an open change is no longer there: this scan compared the same
 * page with the same baseline and found nothing of that kind. `found` must be
 * everything the comparison saw, before anything was held back or dropped.
 */
export function isOver(open: KnownChange, found: readonly AlertChange[]): boolean {
  if (!CONDITIONS.has(open.changeType)) return false;
  return !found.some((c) => {
    if (c.changeType === open.changeType) return !isScript(open.changeType) || scriptOf(c) === scriptOf(open);
    if (LOOKS.has(c.changeType) && LOOKS.has(open.changeType)) return true;
    // A page too broken, blocked or rebuilt to judge closes nothing.
    return c.changeType === "page_redesigned" || (c.category === "AVAILABILITY" && c.changeType !== "http_status_recovered");
  });
}

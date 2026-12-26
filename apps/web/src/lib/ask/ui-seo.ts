/**
 * The SEO Engineer's shapes and wording. No server imports: the panel in the
 * browser uses it too. The ranking itself is in seo-plan.ts.
 */

export type SeoSeverity = "ERROR" | "WARNING" | "NOTICE";
export type SeoArea = "visitors" | "sales" | "trust" | "ai";

export interface SeoExample {
  url: string;
  detail?: string;
  /** Pages that link to it: where the fix is made. */
  foundOn?: string[];
  /** Google clicks and views of this page in the last 28 days, when known. */
  clicks?: number;
  impressions?: number;
}

export interface SeoFix {
  checkId: string;
  title: string;
  category: string;
  severity: SeoSeverity;
  /** Pages affected. */
  pages: number;
  means: string;
  costs: string;
  fix: string;
  hurts: SeoArea[];
  /** Google clicks and views of the affected pages, last 28 days. */
  clicks: number;
  impressions: number;
  /** Against the audit before; null when there is nothing fair to compare with. */
  since: "new" | "worse" | "better" | "same" | null;
  /** How many pages it affected in the audit before. */
  pagesBefore: number | null;
  examples: SeoExample[];
}

/** An issue the audit before had and this one no longer finds. */
export interface SeoFixed {
  checkId: string;
  title: string;
  severity: SeoSeverity;
  pages: number;
}

export interface SeoPlan {
  fixes: SeoFix[];
  fixed: SeoFixed[];
  /** Kinds of issue hurting each area. */
  impact: Record<SeoArea, number>;
}

export interface SeoSite {
  id: string;
  host: string;
  score: number | null;
  audited: boolean;
}

export interface SeoAudit {
  id: string;
  completedAt: string | null;
  score: number | null;
  pagesCrawled: number;
  errors: number;
  warnings: number;
  notices: number;
  /** "completed", "page-limit", "time-limit" or "blocked". */
  stoppedReason: string | null;
}

export interface SeoBoardData {
  sites: SeoSite[];
  site: SeoSite | null;
  /** An audit under way right now. */
  running: { id: string; state: "queued" | "running"; pagesCrawled: number; pagesFound: number } | null;
  /** The newest finished audit. */
  audit: SeoAudit | null;
  plan: SeoPlan | null;
  /** Scores of the finished audits kept, oldest first. */
  scores: number[];
  /** The newest audit did not finish. */
  failed: boolean;
  /** Fixes are ranked with this site's Google traffic. */
  usesTraffic: boolean;
  /** Read-only members look but don't start audits. */
  canRun: boolean;
  audits: { used: number; limit: number | null };
}

export const SEVERITY_LABEL: Record<SeoSeverity, string> = { ERROR: "Error", WARNING: "Warning", NOTICE: "Notice" };

const n = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;

/** "12 pages with 340 Google clicks". */
export function reachLine(fix: Pick<SeoFix, "pages" | "clicks" | "impressions">): string {
  const pages = plural(fix.pages, "page");
  if (fix.clicks > 0) return `${pages} with ${plural(fix.clicks, "Google click")}`;
  if (fix.impressions > 0) return `${pages} seen ${plural(fix.impressions, "time")} on Google`;
  return pages;
}

/** What changed for one issue since the last audit, or null when there is nothing to say. */
export function sinceLine(fix: Pick<SeoFix, "since" | "pages" | "pagesBefore">): string | null {
  switch (fix.since) {
    case "new":
      return "New since the last audit";
    case "worse":
      return `Up from ${plural(fix.pagesBefore ?? 0, "page")}`;
    case "better":
      return `Down from ${plural(fix.pagesBefore ?? 0, "page")}`;
    default:
      return null;
  }
}

/** What the number is. Without it, 100 next to a list of warnings looks wrong. */
export const SCORE_MEANING = "The score is the share of checked pages without an error. Warnings don't lower it.";

/** One sentence for a health score. */
export function scoreLine(score: number, errors: number, issues = 1): string {
  if (issues === 0) return "Every check passed.";
  if (errors === 0) return "No errors found. The warnings below are still worth fixing.";
  if (score >= 90) return "Healthy, with a few things to clean up.";
  if (score >= 70) return "Decent, but some pages have real problems.";
  if (score >= 40) return "Many pages have errors. Start at the top of the list.";
  return "Most pages have errors. Start at the top of the list.";
}

/**
 * The question that hands one issue to Kavo. It names the audit, so Kavo
 * reads it first, and the pages, so it can start on them.
 */
export function fixPrompt(host: string, fix: Pick<SeoFix, "title" | "pages" | "examples">): string {
  const urls = fix.examples.slice(0, 3).map((e) => e.url);
  const where = urls.length > 0 ? ` For example: ${urls.join(" , ")} .` : "";
  return `Fix "${fix.title}" from the latest MyKavo site audit for ${host}. It affects ${plural(fix.pages, "page")}.${where} Look at the pages, find the cause, and give me the exact fix. Where my code or hosting is connected, prepare it for my approval.`;
}

/** The question that hands over the top of the plan. */
export function planPrompt(host: string): string {
  return `Be my SEO engineer for ${host}. Read the latest MyKavo site audit, take the top 3 fixes from its plan, find the cause of each, and give me the exact fix. Where my code or hosting is connected, prepare them for my approval.`;
}

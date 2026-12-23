import type { CheckResult, Verdict } from "@mykavo/shared/customer-check";

/** What the result card shows (types only, so the card stays small in the browser). */
export interface CustomerCheckView {
  websiteId: string;
  url: string;
  /** Where the page ended up, when it forwarded. */
  finalUrl: string | null;
  run: number;
  /** What was asked, in words, shown while it runs. */
  labels: string[];
  results: CheckResult[] | null;
  overall: Verdict | null;
  checkedAt: string | null;
  screenshot: boolean;
  /** Credits this run used; 0 when it could not check. */
  credits: number | null;
  /** Credits the next run costs. */
  price: number;
  /** The plan includes this. False shows the upgrade link. */
  unlocked: boolean;
  watch: {
    /** What "Keep watching this" would save, in words. */
    labels: string[];
    /** The page is not monitored yet, so saving adds it. */
    newPage: boolean;
    /** Passed, but cannot be followed by a scheduled scan. */
    notWatchable: string[];
    /** Already saved from this card. */
    saved: { count: number; newPage: boolean; pageId: string } | null;
  };
}

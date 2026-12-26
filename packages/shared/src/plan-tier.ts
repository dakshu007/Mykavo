/**
 * Plan tiers and prices shared by the web app and the worker. The web plan
 * config (apps/web/src/config/plans.ts) owns limits and features; this module
 * holds only what the worker also needs - which tiers exist, what they cost,
 * and which tier-gated features the worker enforces itself - because the
 * worker cannot import web modules.
 */

import type { ScanFrequency } from "./schedule";

export type PlanTier = "free" | "starter" | "pro" | "agency";

/** How often a tier's websites are scanned. Paid plans scan daily. */
export function scanFrequencyForTier(tier: PlanTier): ScanFrequency {
  return tier === "free" ? "WEEKLY" : "DAILY";
}

/** Free Pro trial: length, and the websites it allows (Pro features, smaller footprint). */
export const TRIAL_DAYS = 14;
export const TRIAL_MAX_WEBSITES = 3;
/** The "trial ending" email goes out when this many days are left. */
export const TRIAL_REMINDER_DAYS_LEFT = 3;

/**
 * Prices per tier, in USD. The one place a price is written down.
 *
 * Each set is a price list customers have paid. A subscription remembers the
 * list it was bought on (subscription.priceSet), so a new list never moves
 * someone who already pays. Yearly is one charge for twelve months, sold only
 * where a yearly Dodo product is configured (apps/web billing config).
 */
export type PriceSet = "2026" | "2027";

export const PRICE_SETS: Record<PriceSet, { month: Record<PlanTier, number>; year: Record<PlanTier, number> }> = {
  /** A year for the price of ten months. */
  "2026": {
    month: { free: 0, starter: 7, pro: 20, agency: 79 },
    year: { free: 0, starter: 70, pro: 200, agency: 790 },
  },
  /** From 6 January 2027. A year works out at $29 and $99 a month. */
  "2027": {
    month: { free: 0, starter: 7, pro: 39, agency: 129 },
    year: { free: 0, starter: 70, pro: 348, agency: 1188 },
  },
};

/**
 * The list new customers buy on. To switch: put the new list's Dodo products
 * in apps/web/src/lib/billing/config.ts, then change this one line. A test
 * fails while a product is missing. Steps: docs/PRICING.md.
 */
export const CURRENT_PRICE_SET: PriceSet = "2026";

/** What new customers pay a month, and a year. */
export const PLAN_PRICES_USD: Record<PlanTier, number> = PRICE_SETS[CURRENT_PRICE_SET].month;
export const PLAN_YEARLY_PRICES_USD: Record<PlanTier, number> = PRICE_SETS[CURRENT_PRICE_SET].year;

/** A stored price list name; anything unknown is the first list. */
export function toPriceSet(value: string | null | undefined): PriceSet {
  return value === "2027" ? "2027" : "2026";
}

/** What one subscription pays each time it renews. */
export function renewalPriceUsd(sub: { planId: string; billingInterval: string; priceSet?: string | null }): number {
  const list = PRICE_SETS[toPriceSet(sub.priceSet)];
  return (sub.billingInterval === "year" ? list.year : list.month)[toPlanTier(sub.planId)];
}

/**
 * How copy describes paying yearly, worked out from a price list so the words
 * can never promise more than the prices give. `label` is a tag, `deal`
 * follows "you get", `nudge` stands alone.
 */
export function yearlyWords(set: PriceSet = CURRENT_PRICE_SET): { label: string; deal: string; nudge: string } {
  const { month, year } = PRICE_SETS[set];
  const paid = ["pro", "agency"] as const;
  if (paid.every((p) => year[p] === month[p] * 10)) {
    return { label: "2 months free", deal: "12 months for the price of 10", nudge: "Pay yearly and get 2 months free." };
  }
  const percent = Math.floor(Math.max(...paid.map((p) => (1 - year[p] / (month[p] * 12)) * 100)));
  return {
    label: `Save up to ${percent}%`,
    deal: `up to ${percent}% off the monthly price`,
    nudge: `Pay yearly and save up to ${percent}%.`,
  };
}

/** How a paid plan is billed. */
export type BillingInterval = "month" | "year";

/**
 * Websites and monitored pages per website each tier allows. Here, not only
 * in the web plan config, because the worker enforces them too: a workspace
 * that moves to a smaller plan has the websites over its new limit paused
 * and scans only its first pages (plan-sweep.ts, scan-website.ts).
 */
export const PLAN_WEBSITE_LIMITS: Record<PlanTier, number> = {
  free: 1,
  starter: 2,
  pro: 8,
  agency: 30,
};

export const PLAN_PAGE_LIMITS: Record<PlanTier, number> = {
  free: 5,
  starter: 10,
  pro: 15,
  agency: 25,
};

/**
 * The website limit a workspace's entitlement gives: unlimited for the
 * platform admin, the trial cap during a trial, otherwise the tier's. The
 * free Pro offer (`pilot`, pilot.ts) is a trial without the cap.
 */
export function websiteLimitFor(ent: { planId: string; unlimited?: boolean; billedBy?: string | null; pilot?: boolean }): number {
  if (ent.unlimited) return Infinity;
  const tierLimit = PLAN_WEBSITE_LIMITS[toPlanTier(ent.planId)];
  return ent.billedBy === "trial" && !ent.pilot ? Math.min(tierLimit, TRIAL_MAX_WEBSITES) : tierLimit;
}

/** Monitored pages per website a workspace's entitlement allows. */
export function pageLimitFor(ent: { planId: string; unlimited?: boolean } | null): number {
  if (!ent) return PLAN_PAGE_LIMITS.free;
  return ent.unlimited ? Infinity : PLAN_PAGE_LIMITS[toPlanTier(ent.planId)];
}

/** Pages a technical SEO site audit may crawl, per plan. */
export const PLAN_SITE_AUDIT_PAGES: Record<PlanTier, number> = {
  free: 150,
  starter: 500,
  pro: 1500,
  agency: 2000,
};

export const PLAN_NAMES: Record<PlanTier, string> = {
  free: "Free",
  starter: "Starter",
  pro: "Pro",
  agency: "Agency",
};

/** Narrow an untrusted plan string (a DB column) to a tier, defaulting to Free. */
export function toPlanTier(value: string | null | undefined): PlanTier {
  return value === "starter" || value === "pro" || value === "agency" ? value : "free";
}

export function isPaidTier(tier: PlanTier): boolean {
  return tier !== "free";
}

/**
 * White-label client reports and their automatic email delivery. An Agency
 * feature - plus Pro subscriptions that started before Agency existed, which
 * keep what they bought (see isGrandfatheredPro in @mykavo/database).
 */
export function includesClientReports(tier: PlanTier, grandfathered: boolean): boolean {
  return tier === "agency" || (tier === "pro" && grandfathered);
}

/** Conversion element monitoring: every paid tier. */
export function includesConversionMonitoring(tier: PlanTier): boolean {
  return isPaidTier(tier);
}

/**
 * WordPress paid features the worker sends email for. Mirrors the
 * wpPluginHealth / wpAiInsights flags in apps/web/src/config/plans.ts
 * (Starter, Pro and Agency); keep the two in step.
 */
export function includesWpPluginHealth(tier: PlanTier): boolean {
  return isPaidTier(tier);
}

export function includesWpAiInsights(tier: PlanTier): boolean {
  return isPaidTier(tier);
}

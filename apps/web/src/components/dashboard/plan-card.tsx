import { cookies } from "next/headers";
import { trialDaysLeft } from "@mykavo/database";
import type { Plan } from "@/config/plans";
import { hasPixelBar, type Campaign } from "@/config/campaign";
import { UpgradeCard } from "@/components/dashboard/upgrade-card";
import { Dismissible } from "@/components/dashboard/dismissible";
import { PromoBar } from "@/components/promo/promo-bar";
import {
  HIDE_LIMIT_COOKIE,
  HIDE_OFFER_COOKIE,
  HIDE_PROMO_BAR_COOKIE,
  type LimitHit,
} from "@/lib/dashboard-cards";

/**
 * The sidebar's plan card and the seasonal offer bar. Both wait on lookups
 * the page itself does not need, so the dashboard layout renders them inside
 * Suspense and passes the lookups as promises already under way.
 *
 * Closed cards and bars stay closed (dismissible.tsx). Keyed by offer or by
 * limit and period, so a new one still shows.
 */
export async function PlanCard({
  plan,
  websitesUsed,
  websiteLimit,
  campaign,
  limitHit,
  importantOnly = false,
  className,
}: {
  plan: Plan;
  websitesUsed: number;
  websiteLimit: number;
  campaign: Promise<Campaign | null>;
  limitHit: Promise<LimitHit | null>;
  /** Only a running trial or a used-up limit, never the plain Free upsell. */
  importantOnly?: boolean;
  className?: string;
}) {
  const [live, limit, jar] = await Promise.all([campaign, limitHit, cookies()]);
  const offerKey = live ? `campaign:${live.id}` : "upgrade";
  const showLimit = limit !== null && jar.get(HIDE_LIMIT_COOKIE)?.value !== limit.key;
  const showOffer =
    Boolean(plan.trial) || (plan.id === "free" && jar.get(HIDE_OFFER_COOKIE)?.value !== offerKey);
  if (!showLimit && (importantOnly ? !plan.trial : !showOffer)) return null;

  const card = (
    <UpgradeCard
      websitesUsed={websitesUsed}
      websiteLimit={websiteLimit}
      trialDaysLeft={plan.trial ? trialDaysLeft(plan.trial.endsAt) : null}
      pilot={plan.trial?.pilot === true}
      campaign={live}
      limit={showLimit ? limit : null}
    />
  );
  const content = showLimit ? (
    <Dismissible cookie={HIDE_LIMIT_COOKIE} value={limit.key} days={30} label="Close this notice">
      {card}
    </Dismissible>
  ) : plan.trial ? (
    // A running trial's countdown can't be closed: it is the only place the end date shows.
    card
  ) : (
    <Dismissible cookie={HIDE_OFFER_COOKIE} value={offerKey} days={live ? 40 : 14} label="Close this offer">
      {card}
    </Dismissible>
  );
  return className ? <div className={className}>{content}</div> : content;
}

/** The seasonal offer across the top of the dashboard, once Dodo confirms it. */
export async function OfferBar({ campaign }: { campaign: Promise<Campaign | null> }) {
  const [live, jar] = await Promise.all([campaign, cookies()]);
  if (!live || jar.get(HIDE_PROMO_BAR_COOKIE)?.value === live.id) return null;
  return (
    <Dismissible
      cookie={HIDE_PROMO_BAR_COOKIE}
      value={live.id}
      days={40}
      label="Close this offer"
      // Centred in the bar, which is taller at Christmas and New Year.
      buttonClassName={`right-2 ${hasPixelBar(live.theme) ? "top-[26px]" : "top-[20px]"} -translate-y-1/2 text-[#9C9E93] hover:bg-white/10 hover:text-white`}
    >
      <PromoBar campaign={live} variant="inline" href="/dashboard/billing" placement="dashboard_bar" closable />
    </Dismissible>
  );
}

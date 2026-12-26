"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy } from "lucide-react";
import { PLAN_PRICES_USD } from "@mykavo/shared/plan-tier";
import { fontDisplay } from "@/components/landing/style";
import { NewYearScene } from "@/components/mascot/new-year-scene";
import { campaignPlansLabel, campaignPrice, countdownParts, formatUsd, welcomedYear, type Campaign } from "@/config/campaign";
import { track } from "@/lib/analytics";
import { useLiveCampaign } from "@/lib/campaign-client";

/**
 * The New Year offer's big banner, for the homepage and the pricing page.
 * Nothing outside the offer: useLiveCampaign answers only while the calendar
 * and Dodo both say it is on.
 */
export function NewYearBanner({ placement, className = "" }: { placement: "home" | "pricing"; className?: string }) {
  const campaign = useLiveCampaign();
  return campaign?.theme === "new-year" ? <Banner campaign={campaign} placement={placement} className={className} /> : null;
}

function Banner({ campaign, placement, className }: { campaign: Campaign; placement: "home" | "pricing"; className: string }) {
  const [left, setLeft] = useState(() => countdownParts(campaign.endsAt));
  const [copied, setCopied] = useState(false);
  const [hops, setHops] = useState(0);
  const year = welcomedYear(campaign);

  useEffect(() => {
    const timer = window.setInterval(() => setLeft(countdownParts(campaign.endsAt)), 1000);
    return () => window.clearInterval(timer);
  }, [campaign.endsAt]);

  useEffect(() => {
    track("campaign_banner_viewed", { campaign: campaign.id, placement: `${placement}_banner` });
  }, [campaign.id, placement]);

  if (left.done) return null;

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(campaign.code);
      setCopied(true);
      track("campaign_code_copied", { campaign: campaign.id, placement: `${placement}_banner` });
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked: the code is on screen anyway.
    }
  }

  const prices = campaign.plans.map((p) => ({
    name: p === "pro" ? "Pro" : p === "agency" ? "Agency" : "Starter",
    regular: PLAN_PRICES_USD[p],
    offer: formatUsd(campaignPrice(PLAN_PRICES_USD[p], campaign.percent)),
  }));
  const time: [number, string][] = [[left.days, "days"], [left.hours, "hours"], [left.minutes, "min"], [left.seconds, "sec"]];

  return (
    <section
      aria-labelledby={`new-year-${placement}`}
      // Its countdown never changes the page's height (SmoothScroll).
      data-scroll-static=""
      className={`relative isolate overflow-hidden rounded-[28px] bg-[#151515] text-left text-white ${className}`}
    >
      <NewYearScene year={year} hops={hops} onWave={() => setHops((n) => n + 1)} />
      <div className="relative z-10 px-6 pb-[236px] pt-8 sm:px-10 sm:pt-11 lg:max-w-[56%] lg:pb-[136px] lg:pl-14 lg:pr-0 lg:pt-12">
        <p className="inline-flex items-center gap-2 rounded-full bg-[#FFD400] px-3.5 py-1.5 text-[13px] font-semibold text-[#151515]">
          New Year offer: {campaign.percent}% off for {campaign.cycles} months
        </p>
        <h2 id={`new-year-${placement}`} className={`${fontDisplay} mt-5 text-balance text-[34px] leading-[1.06] sm:text-5xl`}>
          In {year}, take care of the site that <span className="text-[#FFD400]">makes you money</span>
        </h2>
        <p className="mt-4 max-w-[520px] text-pretty text-[16px] leading-7 text-[#D3D4CA]">
          MyKavo watches it every day. Ask Kavo finds what is holding it back and helps you fix it. Give your site that
          power from day one.
        </p>

        <ul className="mt-6 flex flex-wrap gap-x-7 gap-y-3">
          {prices.map((p) => (
            <li key={p.name}>
              <span className="block text-[13px] text-[#B8BAAE]">{p.name}</span>
              <span className="mt-0.5 flex items-baseline gap-2">
                <span className="text-[26px] font-semibold leading-none tabular-nums">{p.offer}</span>
                <span className="text-[14px] text-[#B8BAAE]">
                  a month <s className="ml-1">${p.regular}</s>
                </span>
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            prefetch={false}
            href={placement === "home" ? campaign.page : "/signup"}
            onClick={() => track("campaign_banner_clicked", { campaign: campaign.id, placement: `${placement}_banner` })}
            className="inline-flex h-12 items-center gap-2 rounded-full bg-[#FFD400] px-6 text-[15px] font-semibold text-[#151515] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {placement === "home" ? "Claim the offer" : "Start free, then upgrade"}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          <button
            type="button"
            onClick={() => void copyCode()}
            aria-label={copied ? `Copied ${campaign.code}` : `Copy code ${campaign.code}`}
            className="inline-flex h-12 items-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#FFD400] bg-[#151515] px-4 font-mono text-[15px] font-bold text-[#FFD400] transition-colors hover:bg-[#2A2A24] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400]"
          >
            {campaign.code}
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
          </button>
        </div>

        <div role="timer" aria-label={`Offer ends in ${left.days} days and ${left.hours} hours`} className="mt-6 flex flex-wrap items-baseline gap-x-4 text-[13px] text-[#B8BAAE]">
          <span className="basis-full sm:basis-auto">Ends in</span>
          {time.map(([n, unit]) => (
            <span key={unit} aria-hidden>
              <span className="mr-1 inline-block min-w-[1.3em] text-right text-[18px] font-semibold tabular-nums text-white">{String(n).padStart(2, "0")}</span>
              {unit}
            </span>
          ))}
        </div>
        <p className="mt-3 max-w-[520px] text-[13px] leading-5 text-[#B8BAAE]">
          {campaignPlansLabel(campaign)}, monthly billing. The code is applied at checkout. Regular price from month{" "}
          {campaign.cycles + 1}, cancel anytime.
        </p>
      </div>
    </section>
  );
}

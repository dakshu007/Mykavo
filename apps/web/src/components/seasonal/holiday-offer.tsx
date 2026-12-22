"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy } from "lucide-react";
import { PLAN_PRICES_USD } from "@mykavo/shared/plan-tier";
import { track } from "@/lib/analytics";
import { campaignEndsLabel, campaignPlansLabel, campaignPrice, formatUsd, hasPixelBar, welcomedYear } from "@/config/campaign";
import { useLiveCampaign } from "@/lib/campaign-client";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { SnowGround, Snowman } from "@/components/mascot/christmas";
import { CityGround, Firework, PixelYear } from "@/components/mascot/new-year";
import { fontDisplay } from "@/components/landing/style";

/**
 * The Christmas and New Year offers, dressed for the blog. It renders only
 * while the live campaign (calendar AND Dodo) is one of them, so it can sit in the
 * cached blog pages all year: outside the season it is simply nothing.
 *
 * "banner": a festive card under the blog index heading.
 * "strip": one line inside the dark end-of-post CTA (BlogCta).
 * "note": the same line for light pages, at the top of a post.
 */
export function HolidayOffer({ variant, placement }: { variant: "banner" | "strip" | "note"; placement: string }) {
  const campaign = useLiveCampaign();
  const [endsLabel, setEndsLabel] = useState("");
  const [copied, setCopied] = useState(false);
  const holiday = campaign && hasPixelBar(campaign.theme) ? campaign : null;

  useEffect(() => {
    if (!holiday) return;
    const timer = window.setTimeout(() => setEndsLabel(campaignEndsLabel(holiday)), 0);
    return () => window.clearTimeout(timer);
  }, [holiday]);

  useEffect(() => {
    if (holiday) track("campaign_banner_viewed", { campaign: holiday.id, placement });
  }, [holiday, placement]);

  if (!holiday) return null;

  const newYear = holiday.theme === "new-year";
  const year = welcomedYear(holiday);
  const hat = newYear ? "party" : true;
  const prices = holiday.plans.map((p) => ({
    name: p === "pro" ? "Pro" : p === "agency" ? "Agency" : "Starter",
    regular: PLAN_PRICES_USD[p],
    offer: formatUsd(campaignPrice(PLAN_PRICES_USD[p], holiday.percent)),
  }));
  const onClick = () => track("campaign_banner_clicked", { campaign: holiday.id, placement });

  async function copyCode() {
    if (!holiday) return;
    try {
      await navigator.clipboard.writeText(holiday.code);
      setCopied(true);
      track("campaign_code_copied", { campaign: holiday.id, placement });
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked: the code is on screen anyway.
    }
  }

  if (variant === "strip" || variant === "note") {
    const light = variant === "note";
    return (
      <Link
        prefetch={false}
        href={holiday.page}
        onClick={onClick}
        className={`group inline-flex max-w-full items-center gap-2.5 rounded-full border py-1.5 pl-1.5 pr-4 text-left text-[13px] transition-colors ${
          light
            ? "mb-2 border-[#151515]/20 bg-[#FFF3B0] text-[#3D3D36] hover:bg-[#FFE98A]"
            : "mb-6 border-[#FFD400]/50 bg-white/5 text-[#E9EBDF] hover:bg-white/10"
        }`}
      >
        <KavoPal scale={1.75} hat={hat} outlined={light} className="ml-1.5" />
        <span className="min-w-0">
          <span className={`font-semibold ${light ? "text-[#151515]" : "text-white"}`}>{newYear ? `Start ${year} with Ask Kavo:` : "Christmas sale:"}</span>{" "}
          {holiday.percent}% off{" "}
          {campaignPlansLabel(holiday)} for {holiday.cycles} months, code{" "}
          <span className={`font-mono font-semibold ${light ? "text-[#151515]" : "text-[#FFD400]"}`}>{holiday.code}</span>
          {endsLabel ? <span className={light ? "text-[#6B6B60]" : "text-[#9C9E93]"}> · {endsLabel}</span> : null}
        </span>
        <ArrowRight className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    );
  }

  return (
    <section
      aria-label={`${holiday.name} sale`}
      className="relative mx-auto mb-12 max-w-4xl overflow-hidden rounded-[28px] border border-[#151515] bg-[#151515] text-[#E9EBDF] shadow-[6px_6px_0_#FFD400,6px_6px_0_1px_#151515]"
    >
      {/* Kavo and a snowman out in the snow, or fireworks over the city. */}
      {newYear ? <CityGround className="absolute inset-x-0 bottom-0" /> : <SnowGround className="absolute inset-x-0 bottom-0" />}
      <div aria-hidden className={`absolute right-8 flex items-end gap-1 ${newYear ? "bottom-[14px]" : "bottom-[5px]"}`}>
        {newYear ? (
          <>
            <span className="ny-burst mb-6">
              <Firework scale={3} />
            </span>
            <PixelYear year={year} scale={3.5} />
          </>
        ) : null}
        <KavoPal scale={4} hat={hat} />
        {newYear ? null : <Snowman scale={3.5} />}
      </div>
      <div className="relative grid gap-6 px-7 pb-24 pt-8 sm:px-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[#FFD400]">
            {newYear ? "New year, fresh start" : "Holiday edition"}
            {endsLabel ? <span className="text-[#9C9E93]"> · {endsLabel}</span> : null}
          </p>
          <h2 className={`${fontDisplay} mt-3 text-3xl leading-[1.08] text-white sm:text-4xl`}>
            {newYear ? (
              <>
                Bring your website <span className="text-[#FFD400]">back to life</span> in {year}
              </>
            ) : (
              <>
                Christmas sale: <span className="text-[#FFD400]">{holiday.percent}% off</span> MyKavo
              </>
            )}
          </h2>
          <p className="mt-3 max-w-xl text-[15px] leading-7 text-[#B8BAAE]">
            {newYear
              ? "Start the year with Ask Kavo. It checks your site live, shows what is broken or slipping, and helps you fix it."
              : "Set up monitoring before you log off for the holidays, and let MyKavo watch your pages while you're away."}{" "}
            {holiday.percent}% off {campaignPlansLabel(holiday)} for your first {holiday.cycles} months.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2 text-[13px]">
            {prices.map((p) => (
              <li key={p.name} className="rounded-full border border-white/15 bg-white/5 px-3 py-1">
                {p.name} <span className="font-semibold text-white">{p.offer}/mo</span>{" "}
                <span className="text-[#9C9E93] line-through">${p.regular}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col items-start gap-3 md:items-end">
          <button
            type="button"
            onClick={() => void copyCode()}
            className="inline-flex items-center gap-2 rounded-lg border-[1.5px] border-dashed border-[#FFD400]/70 px-3 py-1.5 font-mono text-[14px] font-bold tracking-wider text-[#FFD400] transition-colors hover:bg-white/5"
            aria-label={`Copy code ${holiday.code}`}
          >
            {holiday.code}
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4 opacity-70" aria-hidden />}
          </button>
          <Link
            prefetch={false}
            href={holiday.page}
            onClick={onClick}
            className="inline-flex items-center gap-2 rounded-full bg-[#FFD400] px-5 py-2.5 text-[14px] font-semibold text-[#151515] transition-colors hover:bg-white"
          >
            See {holiday.name} pricing
            <ArrowRight className="size-4" aria-hidden />
          </Link>
          <p className="text-[12px] text-[#9C9E93]">Applied at checkout on monthly plans. Cancel anytime.</p>
        </div>
      </div>
    </section>
  );
}

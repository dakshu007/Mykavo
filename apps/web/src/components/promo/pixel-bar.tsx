"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy } from "lucide-react";
import { PLAN_PRICES_USD } from "@mykavo/shared/plan-tier";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { PixelGift, Sleigh, SnowGround, Snowman } from "@/components/mascot/christmas";
import { CityGround, Firework, PixelYear } from "@/components/mascot/new-year";
import { track } from "@/lib/analytics";
import { campaignPlansLabel, campaignPrice, formatUsd, welcomedYear, type Campaign, type countdownParts } from "@/config/campaign";

/**
 * The end-of-year offer bars: a small night in pixels, in MyKavo's own black,
 * gold and white. At Christmas Kavo and a snowman stand in the snow, and
 * every so often Santa flies past and drops two presents. From 27 December
 * Kavo puts on a party hat and fireworks go up over the city. The sky fades
 * behind the offer (.xm-sky), so the words are always easy to read. Sizes
 * follow the bar's own width, not the window's: in the dashboard the sidebar
 * takes a share. Everything stands still for reduced motion.
 */
export function PixelBar({
  campaign,
  variant,
  href,
  placement,
  closable,
  left,
  copied,
  onCopy,
}: {
  campaign: Campaign;
  variant: "fixed" | "inline";
  href: string;
  placement: string;
  closable: boolean;
  left: ReturnType<typeof countdownParts> | null;
  copied: boolean;
  onCopy: () => void;
}) {
  const [hops, setHops] = useState(0);
  const offer = formatUsd(campaignPrice(PLAN_PRICES_USD.pro, campaign.percent));
  const pad = (n: number) => String(n).padStart(2, "0");
  const time: [string, string][] = left
    ? [[String(left.days), "d"], [pad(left.hours), "h"], [pad(left.minutes), "m"], [pad(left.seconds), "s"]]
    : [["--", "d"], ["--", "h"], ["--", "m"], ["--", "s"]];
  const newYear = campaign.theme === "new-year";
  const year = welcomedYear(campaign);
  return (
    <div
      role="region"
      aria-label={`${campaign.name} offer`}
      data-scroll-static={variant === "fixed" ? "" : undefined}
      className={`@container overflow-hidden bg-[#151515] text-white ${
        variant === "fixed"
          ? "fixed inset-x-0 top-0 z-[60] h-[var(--promo-h,56px)] transform-gpu [contain:layout_paint]"
          : "relative mb-4 h-14 rounded-2xl"
      }`}
    >
      <div aria-hidden className="xm-sky pointer-events-none absolute inset-0">
        {STARS.map(([x, y], i) => (
          <span key={x} className="xm-star absolute size-[2px] bg-white" style={{ left: `${x}%`, top: y, animationDelay: `${-(i * 0.7) % 3}s` }} />
        ))}
        {FLAKES.map((f, i) => (
          <span
            key={f.x}
            className="bf-spark absolute top-0"
            style={{
              left: `${f.x}%`,
              width: f.s,
              height: f.s,
              background: newYear ? CONFETTI[i % CONFETTI.length] : "#fff",
              ["--fall" as string]: `${f.t}s`,
              ["--delay" as string]: `${f.d}s`,
            }}
          />
        ))}
        {newYear ? <Fireworks /> : <SantasNight />}
      </div>

      {newYear ? <CityGround className="absolute inset-x-0 bottom-0" /> : <SnowGround className="absolute inset-x-0 bottom-0" />}

      {/* Kavo and the snowman, or the new year. Say hello to Kavo and it hops. */}
      <div className="absolute bottom-[3px] left-2 flex items-end gap-0.5 @min-[560px]:left-5" onPointerEnter={() => setHops((n) => n + 1)}>
        <span key={hops} className={hops ? "pal-hop" : ""}>
          <KavoPal scale={2.25} hat={newYear ? "party" : true} />
        </span>
        {newYear ? (
          <PixelYear year={year} scale={3} outlined className="mb-px ml-1 hidden @min-[900px]:block" />
        ) : (
          <Snowman scale={2} className="hidden @min-[760px]:block" />
        )}
      </div>

      <div className={`relative flex h-full items-center justify-center gap-3 pb-1.5 pl-12 text-[13.5px] @min-[560px]:gap-4 @min-[560px]:pl-16 @min-[760px]:pl-24 @min-[900px]:pl-28 ${closable ? "pr-11" : "pr-3 @min-[1000px]:pr-24"}`}>
        <p className="min-w-0 truncate">
          <span className="hidden font-semibold text-[#FFD400] @min-[760px]:inline">{newYear ? `Take care of your site in ${year}` : `${campaign.name} sale`}</span>
          <span className="font-semibold @min-[760px]:ml-2.5">
            {campaign.percent}% off<span className="hidden @min-[480px]:inline @min-[760px]:hidden @min-[860px]:inline"> {campaignPlansLabel(campaign)}</span>
          </span>
          <span className="hidden text-[#C9CABF] @min-[1080px]:inline"> for {campaign.cycles} months, Pro {offer}/mo</span>
        </p>
        <span className="flex shrink-0 items-baseline gap-1.5 text-[13.5px] font-semibold tabular-nums" aria-label="Time left">
          {time.map(([value, unit], i) => (
            <span key={unit} className={i === 3 ? "hidden min-w-[22px] @min-[560px]:inline" : ""}>
              {value}
              <span className="font-normal text-[#C9CABF]">{unit}</span>
            </span>
          ))}
        </span>
        <button
          type="button"
          onClick={onCopy}
          className="hidden h-8 shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-[#FFD400] bg-[#151515] px-2.5 font-mono text-[13px] font-bold text-[#FFD400] transition-colors hover:bg-[#2A2A24] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400] @min-[760px]:inline-flex"
          aria-label={copied ? `Copied ${campaign.code}` : `Copy code ${campaign.code}`}
        >
          {campaign.code}
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        </button>
        <Link
          prefetch={false}
          href={href}
          onClick={() => track("campaign_banner_clicked", { campaign: campaign.id, placement })}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[#FFD400] px-3.5 text-[13px] font-semibold text-[#151515] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Claim<span className="hidden @min-[560px]:inline"> offer</span>
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

/** A moon, and Santa with his presents. */
function SantasNight() {
  return (
    <>
      <span className="absolute right-[7%] top-[9px] hidden size-[14px] bg-[#FFD400] shadow-[2px_0_0_#FFD400,-2px_0_0_#FFD400,0_2px_0_#FFD400,0_-2px_0_#FFD400] @min-[1240px]:block" />
      <span className="xm-sleigh absolute left-0 top-[3px]">
        <Sleigh scale={1.75} />
      </span>
      <span className="xm-gift absolute bottom-[4px] left-[16%] hidden @min-[1240px]:block">
        <PixelGift scale={1.75} />
      </span>
      <span className="xm-gift absolute bottom-[4px] left-[83%] hidden @min-[1240px]:block" style={{ ["--at" as string]: "6.8s" }}>
        <PixelGift scale={1.75} />
      </span>
    </>
  );
}

/** Fireworks on both sides of the offer, one after the other. */
function Fireworks() {
  return BURSTS.map((b) => (
    <span key={b.x} className={`ny-burst absolute ${b.wide ? "hidden @min-[1000px]:block" : ""}`} style={{ left: b.x, top: b.y, ["--at" as string]: `${b.at}s` }}>
      <Firework scale={b.s} />
    </span>
  ));
}

const CONFETTI = ["#FFD400", "#FFFFFF", "#CFE0F0"];
const BURSTS = [
  { x: "13%", y: -2, s: 2, at: 0, wide: false },
  { x: "20%", y: 6, s: 1.5, at: 1.5, wide: true },
  { x: "78%", y: 2, s: 1.75, at: 0.8, wide: true },
  { x: "85%", y: -4, s: 2.25, at: 2.2, wide: false },
  { x: "93%", y: 8, s: 1.5, at: 3, wide: true },
];
const STARS = [[17, 9], [24, 25], [31, 7], [44, 4], [57, 6], [69, 9], [77, 27], [86, 8], [95, 21]] as const;
const FLAKES = [
  { x: 4, s: 2, t: 5.2, d: -1 },
  { x: 12, s: 3, t: 6.4, d: -3 },
  { x: 21, s: 2, t: 5.6, d: -4.2 },
  { x: 29, s: 3, t: 6.8, d: -0.6 },
  { x: 38, s: 2, t: 5.9, d: -2.7 },
  { x: 49, s: 2, t: 6.2, d: -5 },
  { x: 62, s: 2, t: 5.4, d: -1.8 },
  { x: 73, s: 3, t: 6.6, d: -3.9 },
  { x: 82, s: 2, t: 5.8, d: -0.3 },
  { x: 90, s: 3, t: 6.1, d: -4.6 },
  { x: 97, s: 2, t: 5.5, d: -2.2 },
];

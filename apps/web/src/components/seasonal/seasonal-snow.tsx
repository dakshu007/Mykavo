"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Snowflake } from "lucide-react";
import { track } from "@/lib/analytics";

/**
 * Gentle snowfall across the marketing pages while it's Christmas on the
 * calendar (html[data-season="christmas"], stamped by the <head> boot script
 * from config/campaign.ts). After New Year the attribute is simply not set,
 * so the snow never renders and the pages are back to normal, no deploy.
 *
 * Marketing pages only (the ones with the landing nav): the dashboard and the
 * sign-in pages stay plain. The flakes are CSS-only transforms behind every
 * click (pointer-events: none), thinned out on phones, and gone entirely for
 * prefers-reduced-motion (globals.css). A small toggle lets readers turn the
 * snow off; the choice is remembered on this device.
 */

const STORAGE_KEY = "mk-snow-off";

/** Fixed, hand-spread flakes: same layout every render, no hydration drift. */
const FLAKES = Array.from({ length: 34 }, (_, i) => {
  const left = (i * 37 + 11) % 100;
  const size = 3 + ((i * 7) % 5);
  const fall = 11 + ((i * 5) % 10);
  const delay = -((i * 13) % fall);
  const sway = 12 + ((i * 9) % 22);
  const opacity = 0.45 + ((i * 3) % 5) / 10;
  return { left, size, fall, delay, sway, opacity };
});

export function SeasonalSnow() {
  const pathname = usePathname();
  const [season, setSeason] = useState(false);
  const [off, setOff] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const christmas = document.documentElement.getAttribute("data-season") === "christmas";
      const marketing = document.querySelector("[data-landing-nav]") !== null;
      setSeason(christmas && marketing);
      try {
        setOff(window.localStorage.getItem(STORAGE_KEY) === "1");
      } catch {
        // Storage blocked: snow stays on, and can still be turned off for this page.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  if (!season) return null;

  function toggle() {
    const next = !off;
    setOff(next);
    track("seasonal_snow_toggled", { on: !next });
    try {
      if (next) window.localStorage.setItem(STORAGE_KEY, "1");
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  return (
    <>
      {!off ? (
        <div aria-hidden className="xmas-snowfall pointer-events-none fixed inset-0 z-[45] overflow-hidden">
          {FLAKES.map((f, i) => (
            <span
              key={i}
              // Pale ice blue with a soft halo: readable on the cream pages
              // and the dark sections alike (pure white vanishes on cream).
              className="xmas-flake absolute top-0 rounded-full bg-[#E4F0FC] shadow-[0_0_3px_1px_rgb(46_144_250/0.35)]"
              style={{
                left: `${f.left}%`,
                width: f.size,
                height: f.size,
                opacity: f.opacity,
                ["--fall" as string]: `${f.fall}s`,
                ["--delay" as string]: `${f.delay}s`,
                ["--sway" as string]: `${f.sway}px`,
              }}
            />
          ))}
        </div>
      ) : null}
      <button
        type="button"
        onClick={toggle}
        aria-pressed={!off}
        className="xmas-snow-toggle fixed bottom-4 left-4 z-[46] hidden items-center gap-1.5 rounded-full border border-[#151515] bg-white/90 px-3 py-1.5 text-[12px] font-semibold text-[#151515] shadow-[2px_2px_0_#151515] backdrop-blur transition-transform hover:-translate-y-0.5 sm:inline-flex"
      >
        <Snowflake className={`size-3.5 ${off ? "text-[#9C9E93]" : "text-[#2E90FA]"}`} aria-hidden />
        {off ? "Let it snow" : "Snow off"}
      </button>
    </>
  );
}

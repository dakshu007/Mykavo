"use client";

import { CHANGE_CATEGORIES } from "@/config/change-categories";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Code2,
  Eye,
  FileSearch,
  Link2Off,
  MousePointerClick,
  Search,
  Timer,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { CategoryScene, SCENE_CYCLE, type SceneKey } from "./category-scenes";
import { fontDisplay } from "./style";

/**
 * Playground-style category tabs: eight pills, one for every change category
 * MyKavo watches. The active tab plays that category's animation
 * (category-scenes.tsx) - the page is fine, the change happens, MyKavo
 * catches it - ending on baseline vs current and the severity MyKavo
 * assigns. The tour advances by itself, with the active pill filling up as
 * a timer; hover or focus pauses it. Static data, no network.
 */

const ICONS: Record<SceneKey, LucideIcon> = {
  availability: Zap,
  visual: Eye,
  seo: Search,
  content: FileSearch,
  links: Link2Off,
  scripts: Code2,
  performance: Timer,
  conversion: MousePointerClick,
};
const CATEGORIES = CHANGE_CATEGORIES.map((c) => ({ ...c, icon: ICONS[c.key] }));
type Category = (typeof CATEGORIES)[number];

const SEVERITY_CHIP: Record<Category["severity"], string> = {
  CRITICAL: "bg-[#151515] text-[#FFD400]",
  HIGH: "bg-[#FFD400] text-[#151515] border border-black/15",
  MEDIUM: "bg-white text-[#151515] border border-black/15",
};

export function CategoryTabs() {
  const [activeKey, setActiveKey] = useState<SceneKey>("availability");
  const [paused, setPaused] = useState(false);
  const active = CATEGORIES.find((c) => c.key === activeKey) ?? CATEGORIES[2];
  const pausedRef = useRef(false);
  const barRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = useRef(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    reducedMotion.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  // The tour runs on the SCENE's clock, not a wall-clock timer: the scene
  // only plays once the page has settled and while it is on screen, so a
  // separate timer drifted and cut scenes short or left them sitting
  // finished. Each tab now gets exactly SCENE_CYCLE seconds of animation -
  // the scene, then at least a second on its verdict - and the pill's bar
  // fills on the same clock. Hovering or focusing inside holds the current
  // tab; reduced motion shows a static panel and never auto-advances.
  const onTick = useCallback(
    (t: number) => {
      if (barRef.current) barRef.current.style.width = `${Math.min(1, t / SCENE_CYCLE) * 100}%`;
      if (t < SCENE_CYCLE || pausedRef.current || reducedMotion.current) return;
      setActiveKey((current) => {
        if (current !== activeKey) return current;
        const index = CATEGORIES.findIndex((c) => c.key === current);
        return CATEGORIES[(index + 1) % CATEGORIES.length].key;
      });
    },
    [activeKey],
  );

  return (
    <div
      className="mt-12"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false);
      }}
    >
      {/* Tab pills */}
      <div role="tablist" aria-label="Change categories" className="flex flex-wrap justify-center gap-2">
        {CATEGORIES.map((c) => {
          const selected = c.key === activeKey;
          return (
            <button
              key={c.key}
              role="tab"
              id={`category-tab-${c.key}`}
              aria-selected={selected}
              aria-controls="category-panel"
              onClick={() => setActiveKey(c.key)}
              className={`relative flex items-center gap-2 overflow-hidden rounded-full border px-4 py-2 text-[13px] font-semibold transition-all ${
                selected
                  ? "border-[#151515] bg-[#FFD400] text-[#151515] shadow-[3px_3px_0_#151515]"
                  : "border-[#151515]/15 bg-white text-[#151515]/70 hover:-translate-y-0.5 hover:border-[#151515]/40 hover:text-[#151515]"
              }`}
            >
              {selected && (
                <span
                  key={c.key}
                  ref={barRef}
                  aria-hidden
                  className="cat-timer absolute bottom-0 left-0 h-[3px] w-0 bg-[#151515]"
                />
              )}
              <c.icon className="size-4" aria-hidden />
              {c.name}
            </button>
          );
        })}
      </div>

      {/* Demo panel */}
      <div
        id="category-panel"
        role="tabpanel"
        aria-labelledby={`category-tab-${active.key}`}
        className="mx-auto mt-8 max-w-5xl overflow-hidden rounded-[22px] border border-[#151515] bg-white shadow-[8px_8px_0_#151515]"
      >
        <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          {/* Story side */}
          <div key={active.key} className="cat-story flex flex-col justify-center p-7 sm:p-10">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl border border-[#151515] bg-[#FFD400] shadow-[2px_2px_0_#151515]">
                <active.icon className="size-5 text-[#151515]" aria-hidden />
              </span>
              <span
                className={`w-fit rounded-full px-3 py-1 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] ${SEVERITY_CHIP[active.severity]}`}
              >
                {active.severity}
              </span>
            </div>
            <h3 className={`${fontDisplay} mt-5 text-[28px] leading-tight text-[#151515] sm:text-[34px]`}>
              {active.headline}
            </h3>
            <p className="mt-3 text-[15px] leading-7 text-[#6B6B60]">{active.blurb}</p>
            <p className="mt-6 border-l-2 border-[#FFD400] pl-4 text-[13.5px] leading-6 text-[#151515]/80">
              {active.footnote}
            </p>
            <p className="mt-6 font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#6B6B60]">
              {active.field}
            </p>
          </div>

          {/* The animation */}
          <div className="relative border-t border-black/10 bg-[#F7F6EE] bg-[radial-gradient(rgba(21,21,21,0.07)_1px,transparent_1.2px)] [background-size:18px_18px] p-3 sm:p-5 md:border-l md:border-t-0">
            <CategoryScene
              key={active.key}
              scene={active.key}
              before={active.before}
              after={active.after}
              severity={active.severity}
              onTick={onTick}
              // Only the first scene waits to be scrolled near; once the
              // tabs move on, each next scene draws at once.
              lazy={activeKey === "availability"}
              label={`${active.name} example: ${active.headline}. Baseline ${active.before}, current scan ${active.after}, severity ${active.severity}.`}
            />
          </div>
        </div>
      </div>
      <style>{`
        @keyframes cat-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        .cat-story > * { animation: cat-in 450ms ease-out both; }
        .cat-story > *:nth-child(2) { animation-delay: 60ms; }
        .cat-story > *:nth-child(3) { animation-delay: 120ms; }
        .cat-story > *:nth-child(4) { animation-delay: 180ms; }
        @media (prefers-reduced-motion: reduce) {
          .cat-timer { display: none; }
          .cat-story > * { animation: none; }
        }
      `}</style>
    </div>
  );
}

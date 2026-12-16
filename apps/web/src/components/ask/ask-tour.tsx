"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileDown, Plug, Slash, X, type LucideIcon } from "lucide-react";

/**
 * A one-time welcome: three short coach marks (the prompt library,
 * Connections, the Report button). Each points at its control when it is on
 * screen and sits at the bottom otherwise. Esc or "Skip" ends it; either
 * way it is not shown again on this device.
 */

interface Step {
  /** Selectors for the control, first visible wins. */
  targets: string[];
  icon: LucideIcon;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  {
    targets: ['[data-tour="composer"]'],
    icon: Slash,
    title: "Type / for the prompt library",
    body: "Ready-made checks in one keystroke: a full audit, a traffic drop, redirects, tracking and more. Your last site is filled in for you.",
  },
  {
    targets: ['[data-tour="connections"]', '[data-tour="connections-header"]', '[data-tour="connections-inline"]'],
    icon: Plug,
    title: "Connect your stack",
    body: "Add GitHub, Netlify, Cloudflare and more. Kavo reads them to find the real cause, and proposes fixes that wait for your approval.",
  },
  {
    targets: ['[data-tour="report"]'],
    icon: FileDown,
    title: "Turn any answer into a report",
    body: "Under every answer, Report lays it out as a clean page you can print or save as a PDF for your client.",
  },
];

const CARD_W = 316;
const GAP = 12;

interface Place {
  card: { top?: number; bottom?: number; left: number };
  ring: { top: number; left: number; width: number; height: number } | null;
}

function visibleTarget(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) return el;
    }
  }
  return null;
}

function placeFor(step: Step): Place {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD_W, vw - 32);
  const el = visibleTarget(step.targets);
  if (!el) {
    // No control on screen (Report appears after the first answer): centre it over the thread.
    const main = document.querySelector("main")?.getBoundingClientRect();
    const centre = main ? main.left + main.width / 2 : vw / 2;
    return { card: { bottom: 24, left: Math.round(Math.min(Math.max(16, centre - width / 2), vw - width - 16)) }, ring: null };
  }
  const r = el.getBoundingClientRect();
  const ring = { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 };
  const left = Math.round(Math.min(Math.max(16, r.left + r.width / 2 - width / 2), vw - width - 16));
  // Below when there is room, else above.
  if (vh - r.bottom > 220) return { card: { top: Math.round(r.bottom + GAP), left }, ring };
  return { card: { bottom: Math.round(vh - r.top + GAP), left }, ring };
}

export function WelcomeTour({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  const measure = useCallback(() => setPlace(placeFor(STEPS[index])), [index]);

  // Measure once laid out (and again on resize or scroll), then focus the card.
  useEffect(() => {
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onDone();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [measure, onDone, index]);

  // Focus the card's main button once it is on screen, for each step.
  const placed = place !== null;
  useEffect(() => {
    if (placed) primary.current?.focus({ preventScroll: true });
  }, [placed, index]);

  if (!place) return null;
  const Icon = step.icon;

  return createPortal(
    <>
      {place.ring ? (
        <div
          aria-hidden
          className="ask-tour-ring pointer-events-none fixed z-[64] rounded-2xl border-2 border-[#FFD400]"
          style={place.ring}
        />
      ) : null}
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="ask-tour-title"
        aria-describedby="ask-tour-body"
        className="ask-pop fixed z-[65] rounded-2xl border border-[#151515] bg-[#151515] p-4 text-white shadow-[4px_4px_0_#FFD400]"
        style={{ ...place.card, width: Math.min(CARD_W, typeof window === "undefined" ? CARD_W : window.innerWidth - 32) }}
      >
        <div className="flex items-start gap-3">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#FFD400] text-[#151515]">
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#FFD400]">Welcome to Ask Kavo</p>
            <h2 id="ask-tour-title" className="mt-1 text-[15px] font-semibold leading-5">
              {step.title}
            </h2>
            <p id="ask-tour-body" className="mt-1 text-[13px] leading-5 text-[#D9D9CF]">
              {step.body}
            </p>
          </div>
          <button
            type="button"
            onClick={onDone}
            className="-mr-1 -mt-1 rounded-md p-1 text-[#9C9E93] hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#FFD400]"
            aria-label="Close the tour"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="sr-only">
            Step {index + 1} of {STEPS.length}
          </span>
          <span className="flex items-center gap-1" aria-hidden>
            {STEPS.map((s, i) => (
              <span key={s.title} className={`h-1.5 rounded-full transition-all motion-reduce:transition-none ${i === index ? "w-4 bg-[#FFD400]" : "w-1.5 bg-white/25"}`} />
            ))}
            <span className="ml-1.5 font-mono text-[10.5px] text-[#9C9E93]">
              {index + 1}/{STEPS.length}
            </span>
          </span>
          <button
            type="button"
            onClick={onDone}
            className="ml-auto rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold text-[#D9D9CF] hover:text-white focus-visible:outline-2 focus-visible:outline-[#FFD400]"
          >
            Skip
          </button>
          <button
            ref={primary}
            type="button"
            onClick={() => (last ? onDone() : setIndex((i) => i + 1))}
            className="rounded-lg bg-[#FFD400] px-3 py-1.5 text-[12.5px] font-semibold text-[#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400]"
          >
            {last ? "Got it" : "Next"}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

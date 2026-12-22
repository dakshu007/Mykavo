"use client";

import { useEffect, useRef } from "react";
import { fontDisplay } from "../style";
import { useTurns } from "./use-turns";

/**
 * A page as visitors see it, and through Kavo's lens what search engines and
 * scripts see. Move the pointer over it, or pick a finding. Both layers are
 * drawn from the same boxes, so they always line up.
 */

const FINDINGS = [
  { x: 23, y: 32, title: "Hidden from Google", desc: "A noindex tag tells Google to drop the page. Visitors never notice." },
  { x: 76, y: 38, title: "An image without words", desc: "No alt text, so search engines and screen readers get nothing." },
  { x: 19, y: 56, title: "A button to nowhere", desc: "It looks fine. The page behind it answers 404." },
  { x: 50, y: 7, title: "Visits counted twice", desc: "Google Analytics loads two times, so every number is wrong." },
];

export function XrayLens() {
  const { ref, active, choose, take } = useTurns(FINDINGS.length, 3400);
  const glass = useRef<HTMLDivElement>(null);

  function place(x: number, y: number, follow: boolean) {
    const el = glass.current;
    if (!el) return;
    el.style.setProperty("--x", `${x}%`);
    el.style.setProperty("--y", `${y}%`);
    el.dataset.follow = follow ? "yes" : "no";
  }

  const spot = FINDINGS[active];
  useEffect(() => place(spot.x, spot.y, false), [spot]);
  return (
    <div ref={ref} className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] lg:gap-14">
      <div
        aria-hidden
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          take();
          place(((e.clientX - box.left) / box.width) * 100, ((e.clientY - box.top) / box.height) * 100, true);
        }}
        onPointerLeave={() => place(spot.x, spot.y, false)}
        className="relative aspect-[4/3] touch-pan-y select-none overflow-hidden rounded-[24px] border-2 border-[#151515] bg-white [container-type:inline-size]"
      >
        <Page />
        <div
          ref={glass}
          className="kl-lens absolute inset-0 bg-[#151515]"
          style={{ "--x": `${FINDINGS[0].x}%`, "--y": `${FINDINGS[0].y}%` } as React.CSSProperties}
        >
          <Page xray />
        </div>
      </div>
      <ul className="divide-y divide-[#151515]/12 border-y border-[#151515]/12">
        {FINDINGS.map((f, i) => (
          <li key={f.title}>
            <button
              type="button"
              aria-pressed={i === active}
              onClick={() => choose(i)}
              className="block w-full py-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
            >
              <span className={`${fontDisplay} text-[19px] leading-7`}>
                <span className={`rounded-[4px] px-1 transition-colors duration-300 ${i === active ? "bg-[#FFD400]" : ""}`}>{f.title}</span>
              </span>
              <span className="mt-1 block px-1 text-[14.5px] leading-6 text-[#5B5B52]">{f.desc}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Page({ xray = false }: { xray?: boolean }) {
  const at = (l: number, t: number, w: number, h: number) => ({ left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${h}%` });
  const box = xray ? "border border-dashed border-[#FFD400]/55" : "";
  const tag = "absolute whitespace-nowrap rounded-[0.5cqw] bg-[#FFD400] px-[1cqw] py-[0.4cqw] font-mono text-[max(10px,1.75cqw)] font-semibold text-[#151515]";
  return (
    <div className={`absolute inset-0 ${xray ? "text-[#E9EBDF]" : "text-[#3A2A1D]"}`}>
      <div className={`absolute flex items-center justify-between px-[4cqw] ${xray ? "border-b border-dashed border-[#FFD400]/55" : "bg-[#FFF8EC]"}`} style={at(0, 0, 100, 13)}>
        <span className={`${fontDisplay} text-[3cqw]`}>Little Oven</span>
        <span className="flex gap-[3cqw] text-[1.9cqw]"><span>Bread</span><span>Cakes</span><span>Visit us</span></span>
        {xray ? <span className={`${tag} left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2`}>gtag.js loaded twice</span> : null}
      </div>
      <div className={`absolute ${xray ? "" : "bg-[#FFF8EC]"}`} style={at(0, 13, 100, 55)} />
      <div className={`absolute ${box}`} style={at(4, 20, 44, 26)}>
        <p className={`${fontDisplay} text-[5.6cqw] leading-[1.05]`}>Bread worth waking up for.</p>
        {xray ? <span className={`${tag} left-[2%] top-[70%]`}>robots: noindex</span> : null}
      </div>
      <div className={`absolute grid place-items-center rounded-[1.2cqw] text-[2.2cqw] font-semibold ${xray ? "border border-dashed border-[#FFD400]/55" : "bg-[#B4481E] text-white"}`} style={at(4, 52, 26, 9)}>
        {xray ? <span className={`${tag} left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2`}>/order returns 404</span> : "Order a loaf"}
      </div>
      <div className={`absolute overflow-hidden rounded-[2cqw] ${box}`} style={at(54, 19, 42, 43)}>
        {xray ? (
          <span className={`${tag} left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2`}>img, no alt text</span>
        ) : (
          <Loaf />
        )}
      </div>
      {["Sourdough", "Rye", "Brioche"].map((name, i) => (
        <div key={name} className={`absolute rounded-[1.6cqw] ${xray ? box : i === 1 ? "bg-[#E8D9C2]" : i === 2 ? "bg-[#F7D9A8]" : "bg-[#D9B98E]"}`} style={at(4 + i * 31.6, 73, 28.8, 22)}>
          <span className={`${fontDisplay} absolute bottom-[1.6cqw] left-[1.8cqw] text-[2.5cqw]`}>{name}</span>
        </div>
      ))}
    </div>
  );
}

function Loaf() {
  return (
    <svg viewBox="0 0 420 320" className="size-full" preserveAspectRatio="xMidYMid slice">
      <rect width="420" height="320" fill="#F2C265" />
      <circle cx="330" cy="70" r="46" fill="#FFF1CF" />
      <path d="M0 262c90-26 330-26 420 0v58H0z" fill="#8A5A33" />
      <path d="M58 226c-10-78 66-134 152-134s162 56 152 134c-3 30-36 40-152 40S61 256 58 226z" fill="#B4682E" />
      <path d="M78 214c0-62 60-102 132-102s132 40 132 102c-40-24-86-34-132-34s-92 10-132 34z" fill="#D08A45" />
      <g stroke="#FBE3B4" strokeWidth="9" strokeLinecap="round" fill="none">
        <path d="M138 142l24 52" /><path d="M192 126l14 58" /><path d="M250 128l2 56" /><path d="M300 148l-14 46" />
      </g>
    </svg>
  );
}

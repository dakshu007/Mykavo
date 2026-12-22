"use client";

import { ArrowUp, Check, GitPullRequest, RotateCcw } from "lucide-react";
import { LogoTile } from "@/components/brand/logo";
import { fontDisplay } from "../style";
import { useTurns } from "./use-turns";

/** One sentence becomes one safe fix, in five pictures. An example, and labelled as one. */

const STEPS = [
  { title: "You ask", desc: "In plain words. No SEO terms, no code." },
  { title: "Kavo looks", desc: "It opens the live page, your Site Audit and your Search Console traffic." },
  { title: "It finds the cause", desc: "Not only the symptom: the line of code or the setting behind it." },
  { title: "You approve the fix", desc: "The exact change, its checks and a preview, as a pull request on Pro and Agency." },
  { title: "It goes live, watched", desc: "Kavo follows the deploy, checks the page again and keeps rollback ready." },
];

export function FixStory() {
  const { ref, active, choose, auto } = useTurns(STEPS.length, 4200);
  const scenes = [<Ask key="a" />, <Look key="l" />, <Cause key="c" />, <Fix key="f" />, <Live key="v" />];
  return (
    <div ref={ref} className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
      <ol className="order-2 lg:order-1">
        {STEPS.map((s, i) => {
          const on = i === active;
          return (
            <li key={s.title}>
              <button
                type="button"
                aria-current={on ? "step" : undefined}
                onClick={() => choose(i)}
                className="group relative block w-full py-4 pl-7 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400]"
              >
                <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-white/12">
                  {on ? <span key={active} className={`block w-full origin-top bg-[#FFD400] ${auto ? "kl-fill h-full" : "h-full"}`} /> : null}
                </span>
                <span className={`${fontDisplay} block text-[22px] leading-7 transition-colors sm:text-[26px] sm:leading-8 ${on ? "text-[#FFD400]" : "text-[#E9EBDF] group-hover:text-white"}`}>
                  {s.title}
                </span>
                <span className="mt-1 block text-[15px] leading-6 text-[#B5B6AA]">{s.desc}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <figure className="order-1 lg:order-2">
        <div aria-hidden className="relative aspect-[5/4] overflow-hidden rounded-[28px] bg-[#FFD400] text-[#151515]">
          {scenes.map((scene, i) => (
            <div
              key={i}
              className={`absolute inset-0 grid place-items-center p-6 transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none sm:p-12 ${
                i === active ? "opacity-100" : i < active ? "-translate-y-6 opacity-0" : "translate-y-6 opacity-0"
              }`}
            >
              {scene}
            </div>
          ))}
        </div>
        <figcaption className="mt-3 text-[13px] text-[#9C9E93]">An example, with a made-up shop.</figcaption>
      </figure>
    </div>
  );
}

const sheet = "w-full max-w-[500px] rounded-[20px] bg-white shadow-[0_24px_50px_-24px_rgba(21,21,21,0.6)]";

function Ask() {
  return (
    <div className={`${sheet} p-5 sm:p-6`}>
      <p className={`${fontDisplay} text-[24px] leading-[1.2] sm:text-[34px]`}>Why did traffic drop on /pricing?</p>
      <div className="mt-6 flex items-center justify-between">
        <LogoTile size={34} className="rounded-[9px]" />
        <span className="grid size-11 place-items-center rounded-full bg-[#151515] text-[#FFD400]">
          <ArrowUp className="size-5" strokeWidth={2.5} />
        </span>
      </div>
    </div>
  );
}

function Look() {
  const bars = [84, 88, 82, 90, 86, 34, 26, 22];
  return (
    <div className="w-full max-w-[500px]">
      <div className="flex h-32 items-end gap-2 sm:h-44 sm:gap-3">
        {bars.map((h, i) => (
          <span key={i} className={`flex-1 rounded-t-[6px] ${i < 5 ? "bg-[#151515]" : "bg-white"}`} style={{ height: `${h}%` }} />
        ))}
      </div>
      <div className="h-[3px] bg-[#151515]" />
      <ul className="mt-5 space-y-1.5 text-[14px] font-medium sm:text-[16px]">
        <li className="flex justify-between gap-4"><span>Clicks fell on Tuesday</span><span>Search Console</span></li>
        <li className="flex justify-between gap-4"><span>The page still opens, 200</span><span>Live check</span></li>
        <li className="flex justify-between gap-4"><span className="bg-[#151515] px-1.5 text-[#FFD400]">noindex is on the page</span><span>Live check</span></li>
      </ul>
    </div>
  );
}

function Cause() {
  return (
    <div className="w-full max-w-[520px] overflow-hidden rounded-[20px] bg-[#151515] text-[#E9EBDF] shadow-[0_24px_50px_-24px_rgba(21,21,21,0.7)]">
      <p className="border-b border-white/10 px-5 py-3 font-mono text-[12px] text-[#B5B6AA] sm:text-[13px]">app/pricing/page.tsx</p>
      <pre className="overflow-hidden py-4 font-mono text-[12.5px] leading-7 sm:text-[15px] sm:leading-8">
        <span className="block px-5 text-[#9C9E93]">export const metadata = {"{"}</span>
        <span className="block px-5 text-[#9C9E93]">{"  "}title: &quot;Pricing&quot;,</span>
        <span className="block bg-[#FFD400] px-5 font-semibold text-[#151515]">{"  "}robots: {"{"} index: false {"}"},</span>
        <span className="block px-5 text-[#9C9E93]">{"}"};</span>
      </pre>
    </div>
  );
}

function Fix() {
  return (
    <div className={`${sheet} overflow-hidden`}>
      <p className="flex items-center gap-2 px-5 pt-5 text-[15px] font-semibold sm:text-[18px]">
        <GitPullRequest className="size-5 shrink-0" /> Let Google index /pricing
      </p>
      <pre className="mt-4 overflow-hidden font-mono text-[12.5px] leading-7 sm:text-[14px]">
        <span className="block bg-[#FFE4E1] px-5 text-[#912018]">- robots: {"{"} index: false {"}"},</span>
        <span className="block bg-[#DDF7E5] px-5 text-[#05603A]">+ robots: {"{"} index: true {"}"},</span>
      </pre>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 text-[13px] sm:text-[14px]">
        <span className="flex items-center gap-1.5"><Check className="size-4" strokeWidth={3} /> Checks passed</span>
        <span className="flex items-center gap-1.5"><Check className="size-4" strokeWidth={3} /> Preview built</span>
        <span className="ml-auto rounded-full bg-[#151515] px-4 py-2 font-semibold text-[#FFD400]">Approve</span>
      </div>
    </div>
  );
}

function Live() {
  return (
    <div className="flex w-full max-w-[500px] flex-col items-center text-center">
      <span className="grid size-20 place-items-center rounded-full bg-[#151515] text-[#FFD400] sm:size-28">
        <Check className="size-10 sm:size-14" strokeWidth={3} />
      </span>
      <p className={`${fontDisplay} mt-6 text-[28px] leading-[1.1] sm:text-[42px]`}>Live, and open to Google again.</p>
      <p className="mt-5 flex items-center gap-2 rounded-full border-2 border-[#151515] px-4 py-1.5 text-[14px] font-medium">
        <RotateCcw className="size-4" /> Rollback stays ready
      </p>
    </div>
  );
}

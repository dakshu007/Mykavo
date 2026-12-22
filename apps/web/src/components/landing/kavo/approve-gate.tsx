"use client";

import { useEffect, useState } from "react";
import { Check, Lock, RotateCcw } from "lucide-react";
import { fontDisplay } from "../style";

/**
 * Try the safety rules: nothing moves until the button is pressed, then the
 * fix passes each gate in turn, and can come back. Nothing real is changed.
 */

const GATES = ["You approve", "Checks pass", "Preview works", "Live"];

export function ApproveGate() {
  // How many gates the fix has passed; `running` while it is on its way.
  const [passed, setPassed] = useState(0);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      setPassed((n) => n + 1);
      if (passed + 1 >= GATES.length) setRunning(false);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [running, passed]);

  const live = passed === GATES.length;
  return (
    <div className="rounded-[28px] bg-[#151515] px-5 py-10 text-[#E9EBDF] sm:px-10 sm:py-14">
      <ol className="relative mx-auto flex max-w-3xl justify-between">
        <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-7 h-[4px] -translate-y-1/2 bg-white/15 sm:top-9">
          <span
            className="block h-full origin-left bg-[#FFD400] transition-transform duration-700 ease-out motion-reduce:transition-none"
            style={{ transform: `scaleX(${Math.max(0, passed - 1) / (GATES.length - 1)})` }}
          />
        </span>
        {GATES.map((g, i) => {
          const open = i < passed;
          return (
            <li key={g} className="relative flex w-1/4 flex-col items-center gap-3 text-center">
              <span
                className={`grid size-14 place-items-center rounded-full border-[3px] transition-[background-color,border-color,color,transform] duration-500 motion-reduce:transition-none sm:size-[72px] ${
                  open ? "scale-110 border-[#FFD400] bg-[#FFD400] text-[#151515]" : "border-[#55564E] bg-[#151515] text-[#9C9E93]"
                }`}
              >
                {open ? <Check className="size-6 sm:size-8" strokeWidth={3} aria-hidden /> : <Lock className="size-5 sm:size-6" aria-hidden />}
              </span>
              <span className={`max-w-[68px] text-[13px] font-medium leading-5 sm:max-w-none sm:text-[16px] ${open ? "text-[#FFD400]" : ""}`}>
                {g}
                <span className="sr-only">{open ? ", done" : ", locked"}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="mt-10 flex flex-col items-center gap-4 text-center">
        <button
          type="button"
          disabled={running}
          onClick={() => {
            if (live) setPassed(0);
            else setRunning(true);
          }}
          className={`${fontDisplay} inline-flex h-14 items-center gap-2.5 rounded-full px-8 text-[18px] transition-[transform,background-color] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FFD400] enabled:hover:scale-[1.03] enabled:active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none ${
            live ? "bg-white text-[#151515]" : "bg-[#FFD400] text-[#151515]"
          }`}
        >
          {live ? <RotateCcw className="size-5" aria-hidden /> : null}
          {live ? "Roll back" : running ? "On its way" : "Approve the fix"}
        </button>
        <p role="status" className="min-h-6 text-[14px] text-[#B5B6AA]">
          {live ? "Live. Changed your mind? One click puts the previous version back." : running ? "Kavo waits at every gate." : "Try it. Nothing moves until you press the button."}
        </p>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { track } from "@/lib/analytics";

/**
 * The real thing, on the landing page: type, press Enter, and Kavo takes it
 * from there. It is a plain form to /ask, so it works before any script has
 * loaded. People who are signed in get their answer; everyone else signs up
 * first with the question kept (see app/ask/page.tsx).
 *
 * The question itself is never sent to analytics.
 */

const EXAMPLES = [
  { label: "Audit my site", text: "Audit yourstore.com and show me what to fix first" },
  { label: "Why did traffic drop?", text: "Why did traffic drop on yourstore.com this month?" },
  { label: "Is Google blocked?", text: "Can Google index yourstore.com? Check noindex, robots.txt and canonicals" },
  { label: "Is my tracking working?", text: "Is Google Analytics installed correctly on yourstore.com?" },
];

const HINTS = ["yourstore.com", "Why did traffic drop on /pricing?", "Find my broken links", "Can Google see my homepage?"];

export function AskBox({ placement, autoHint = true }: { placement: string; autoHint?: boolean }) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState("");
  const [opening, setOpening] = useState(false);
  const hint = useTypedHint(autoHint && !value);

  // Coming back with the browser's Back button finds a working box again.
  useEffect(() => {
    const reset = () => setOpening(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  function fill(text: string) {
    const el = box.current;
    if (!el) return;
    setValue(text);
    el.focus();
    // Select the example address, so typing replaces it with the real one.
    const at = text.indexOf("yourstore.com");
    window.requestAnimationFrame(() => {
      if (at >= 0) el.setSelectionRange(at, at + "yourstore.com".length);
      el.dispatchEvent(new CustomEvent("input", { bubbles: true }));
    });
  }

  return (
    <div>
      <form
        action="/ask"
        method="get"
        onSubmit={(e) => {
          if (!value.trim()) {
            e.preventDefault();
            box.current?.focus();
            return;
          }
          setOpening(true);
          track("cta_clicked", { cta: "ask_kavo_box", placement });
        }}
        className="rounded-[28px] border-2 border-[#151515] bg-white text-left shadow-[0_26px_60px_-28px_rgba(21,21,21,0.55)] transition-shadow focus-within:shadow-[0_30px_70px_-24px_rgba(21,21,21,0.7)]"
      >
        <input type="hidden" name="go" value="1" />
        <label htmlFor={id} className="sr-only">
          Your website, or a question about it
        </label>
        <textarea
          id={id}
          ref={box}
          name="q"
          rows={1}
          required
          maxLength={2000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
          placeholder={hint}
          className="block max-h-[180px] min-h-[68px] w-full resize-none bg-transparent px-6 pb-1 pt-5 text-[17px] leading-7 text-[#151515] outline-none placeholder:text-[#6B6B60] sm:text-[19px]"
        />
        <div className="flex items-center gap-3 pb-3 pl-6 pr-3">
          <p className="min-w-0 flex-1 text-[13px] leading-5 text-[#6B6B60]" role="status">
            {opening ? "Opening Ask Kavo" : "Your first audit is free. No card."}
          </p>
          <button
            type="submit"
            aria-label="Ask Kavo"
            className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-[#151515] text-[#FFD400] transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] motion-reduce:transition-none"
          >
            <ArrowUp className={`size-5 ${opening ? "animate-bounce motion-reduce:animate-none" : ""}`} strokeWidth={2.5} aria-hidden />
          </button>
        </div>
      </form>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {EXAMPLES.map((x) => (
          <button
            key={x.label}
            type="button"
            onClick={() => fill(x.text)}
            className="h-10 rounded-full border border-[#151515]/35 bg-[#FFD400] px-4 text-[14px] font-medium text-[#151515] transition-colors hover:border-[#151515] hover:bg-[#151515] hover:text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
          >
            {x.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The placeholder writes itself, one example after another. */
function useTypedHint(running: boolean): string {
  const [text, setText] = useState(HINTS[0]);
  useEffect(() => {
    if (!running || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let which = 0;
    let at = HINTS[0].length;
    let step = -1;
    let timer = window.setTimeout(tick, 2600);
    function tick() {
      at += step;
      if (at <= 0) {
        which = (which + 1) % HINTS.length;
        step = 1;
        at = 1;
      }
      setText(HINTS[which].slice(0, at));
      const full = at >= HINTS[which].length;
      if (full) step = -1;
      timer = window.setTimeout(tick, full ? 2400 : step > 0 ? 55 : 22);
    }
    return () => window.clearTimeout(timer);
  }, [running]);
  return text;
}

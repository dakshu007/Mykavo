"use client";

import { useEffect, useState } from "react";
import { Quote, Sparkles } from "lucide-react";

/**
 * Highlight any words in an answer and ask about exactly those: a small bar
 * appears by the selection. Both actions fill the composer, never send.
 */

const MAX_QUOTE = 600;

interface Pick {
  text: string;
  top: number;
  left: number;
  below: boolean;
}

function readPick(): Pick | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const owner = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest(".ask-answer") ?? null;
  const from = owner(range.startContainer);
  if (!from || from !== owner(range.endContainer)) return null;
  const text = sel.toString().replace(/\s+/g, " ").trim();
  if (text.length < 3) return null;
  const r = range.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  // Touch devices put their own menu above the selection, so sit below it there.
  const below = r.top < 120 || window.matchMedia("(pointer: coarse)").matches;
  return {
    text: text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE).trimEnd()}...` : text,
    top: Math.min(below ? r.bottom + 10 : r.top - 46, window.innerHeight - 60),
    left: Math.min(Math.max(r.left + r.width / 2, 130), window.innerWidth - 130),
    below,
  };
}

export function SelectionAsk({ onPick }: { onPick: (prompt: string) => void }) {
  const [pick, setPick] = useState<Pick | null>(null);

  useEffect(() => {
    let timer = 0;
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setPick(readPick()), 180);
    };
    const hide = () => setPick(null);
    document.addEventListener("selectionchange", later);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", later);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);

  if (!pick) return null;
  const choose = (prompt: string) => {
    window.getSelection()?.removeAllRanges();
    setPick(null);
    onPick(prompt);
  };
  const button =
    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-[#FFD400]";
  return (
    <div
      role="toolbar"
      aria-label="Ask about the selected text"
      className="ask-pop fixed z-[60] flex -translate-x-1/2 gap-0.5 rounded-xl border border-kv-ink bg-kv-solid p-1 shadow-[2px_2px_0_#FFD400]"
      style={{ top: pick.top, left: pick.left }}
      // Keep the selection while a button is pressed.
      onMouseDown={(e) => e.preventDefault()}
    >
      <button type="button" className={button} onClick={() => choose(`About this part: "${pick.text}"\n\n`)}>
        <Quote className="size-3.5 text-[#FFD400]" aria-hidden /> Ask about this
      </button>
      <button type="button" className={button} onClick={() => choose(`Explain this in simple words, with an example: "${pick.text}"`)}>
        <Sparkles className="size-3.5 text-[#FFD400]" aria-hidden /> Simplify
      </button>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { movePen, visibleLength } from "@/lib/ask/ui-stream";

/** About 30 updates a second: smooth to read, light on the browser. */
const FRAME_MS = 32;

/**
 * The part of an answer to show right now. While `live`, words flow in
 * steadily however they arrive; afterwards the rest is written out quickly.
 * Saved answers, and people who prefer less motion, get all of it at once.
 */
export function useSmoothText(text: string, live: boolean): { shown: string; caughtUp: boolean } {
  const [length, setLength] = useState(live ? 0 : text.length);
  const [flowing, setFlowing] = useState(live);
  if (live && !flowing) setFlowing(true);
  const latest = useRef({ text, live });
  useEffect(() => {
    latest.current = { text, live };
  });

  useEffect(() => {
    if (!flowing) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = performance.now();
    let pen = 0;
    let shown = -1;
    const tick = (now: number) => {
      const { text: all, live: more } = latest.current;
      if (now - last >= FRAME_MS) {
        // A hidden tab stops the clock; don't pour everything out when it comes back.
        pen = still || document.hidden ? all.length : movePen(all, pen, Math.min(now - last, 250), !more);
        last = now;
        const next = visibleLength(all, pen, !more);
        if (next !== shown) {
          shown = next;
          setLength(next);
        }
        if (!more && next >= all.length) {
          setFlowing(false);
          return;
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [flowing]);

  if (!flowing) return { shown: text, caughtUp: true };
  return { shown: text.slice(0, length), caughtUp: false };
}

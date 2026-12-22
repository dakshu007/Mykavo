"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Steps through `count` views one after another while the element is on
 * screen. The first click, tap or key press hands control to the visitor for
 * good; people who prefer less motion always choose for themselves.
 */
export function useTurns(count: number, everyMs: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [taken, setTaken] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || taken || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const seen = new IntersectionObserver(
      ([e]) => {
        window.clearInterval(timer);
        if (e.isIntersecting) timer = window.setInterval(() => !document.hidden && setActive((n) => (n + 1) % count), everyMs);
      },
      { threshold: 0.35 },
    );
    seen.observe(el);
    return () => {
      window.clearInterval(timer);
      seen.disconnect();
    };
  }, [count, everyMs, taken]);

  function choose(n: number) {
    setTaken(true);
    setActive(n);
  }
  return { ref, active, choose, auto: !taken, take: () => setTaken(true) };
}

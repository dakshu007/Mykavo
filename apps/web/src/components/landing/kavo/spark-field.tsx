"use client";

import { useEffect, useRef } from "react";

/**
 * The burst from the MyKavo logo, grown to the size of the screen: ink rays
 * around whatever sits in the middle. They breathe slowly, lean out towards
 * the pointer, and every key typed in the box sends a wave through them.
 *
 * Decoration only. It is drawn on one canvas, runs only while on screen, and
 * stays a still picture for people who prefer less motion. The element marked
 * data-spark-core inside the same section is kept clear.
 */

interface Ray {
  angle: number;
  length: number;
  width: number;
  phase: number;
  gap: number;
}

const RAYS = 64;

/** The same burst on every visit: a fixed pattern, not a random one. */
function makeRays(): Ray[] {
  const noise = (i: number, salt: number) => {
    const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  return Array.from({ length: RAYS }, (_, i) => ({
    angle: ((i + (noise(i, 1) - 0.5) * 0.5) / RAYS) * Math.PI * 2,
    length: i % 2 ? 0.3 + noise(i, 2) * 0.35 : 0.65 + noise(i, 2) * 0.5,
    width: 0.036 + noise(i, 3) * 0.03,
    phase: noise(i, 4) * Math.PI * 2,
    gap: noise(i, 5),
  }));
}

export function SparkField({ color = "#151515", className = "" }: { color?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const section = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !section || !ctx) return;
    const rays = makeRays();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let core = { x: 0, y: 0, rx: 1, ry: 1 };
    let pointer: number | null = null;
    let lean = 0;
    let waves: number[] = [];
    let frame = 0;
    let visible = false;

    const measure = () => {
      const box = section.getBoundingClientRect();
      const inner = section.querySelector("[data-spark-core]")?.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = box.width;
      h = box.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (inner) {
        core = {
          x: inner.left - box.left + inner.width / 2,
          y: inner.top - box.top + inner.height / 2,
          rx: inner.width / 2,
          ry: inner.height / 2,
        };
      }
    };

    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      const reach = Math.min(300, Math.max(120, w * 0.2));
      waves = waves.filter((t) => now - t < 900);
      for (const r of rays) {
        const cos = Math.cos(r.angle);
        const sin = Math.sin(r.angle);
        // Start on a rounded frame around the content, so words stay clear.
        const n = 5;
        const edge = 1 / Math.pow(Math.pow(Math.abs(cos) / core.rx, n) + Math.pow(Math.abs(sin) / core.ry, n), 1 / n);
        let grow = still ? 0.85 : 0.8 + Math.sin(now / 1700 + r.phase) * 0.14;
        if (pointer !== null) {
          const off = Math.abs(Math.atan2(Math.sin(r.angle - pointer), Math.cos(r.angle - pointer)));
          grow += lean * 0.6 * Math.exp(-(off * off) / 0.09);
        }
        let push = 0;
        for (const t of waves) {
          const p = (now - t) / 900;
          const hit = Math.sin(Math.min(1, p * 1.35) * Math.PI) * (1 - p);
          grow += hit * 0.34;
          push += hit * 14;
        }
        const from = edge + 26 + r.gap * 34 + push;
        const len = reach * r.length * grow;
        const half = Math.min(15, len * r.width * 1.7);
        const x1 = core.x + cos * from;
        const y1 = core.y + sin * from;
        const x2 = core.x + cos * (from + len);
        const y2 = core.y + sin * (from + len);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2 - sin * half, y2 + cos * half);
        ctx.lineTo(x2 + sin * half, y2 - cos * half);
        ctx.closePath();
        ctx.fill();
      }
    };

    const loop = (now: number) => {
      lean += ((pointer === null ? 0 : 1) - lean) * 0.08;
      draw(now);
      frame = visible && !document.hidden ? window.requestAnimationFrame(loop) : 0;
    };
    const wake = () => {
      if (!still && visible && !document.hidden && !frame) frame = window.requestAnimationFrame(loop);
    };
    const size = new ResizeObserver(() => {
      measure();
      draw(performance.now());
    });
    size.observe(section);
    const core$ = section.querySelector("[data-spark-core]");
    if (core$) size.observe(core$);
    const seen = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      wake();
    });
    seen.observe(canvas);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const box = section.getBoundingClientRect();
      pointer = Math.atan2(e.clientY - box.top - core.y, e.clientX - box.left - core.x);
    };
    const onLeave = () => {
      pointer = null;
    };
    const onType = () => {
      if (waves.length < 4) waves.push(performance.now());
    };
    section.addEventListener("pointermove", onMove);
    section.addEventListener("pointerleave", onLeave);
    section.addEventListener("input", onType);
    section.addEventListener("submit", onType);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.cancelAnimationFrame(frame);
      size.disconnect();
      seen.disconnect();
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerleave", onLeave);
      section.removeEventListener("input", onType);
      section.removeEventListener("submit", onType);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [color]);

  return <canvas ref={ref} aria-hidden className={`pointer-events-none absolute inset-0 size-full ${className}`} />;
}

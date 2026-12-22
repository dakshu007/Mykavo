"use client";

import { useEffect, useRef, useState } from "react";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { ANSWER_STYLES, STYLE_LABELS, type AnswerStyle } from "@/lib/ask/answer-style";
import { createScene, nearestStop, SCENE_H, SCENE_W } from "@/lib/ask/style-scene";

/**
 * How Kavo writes, as a slider you drag. Kavo is the handle and walks from a
 * calm field (Simple), through snow (Balanced), to fire (Technical). It snaps
 * to the nearest style. Arrow keys, Home and End work the same way; with
 * reduced motion the scene is a still picture.
 */
export function StyleSlider({ style, onStyle }: { style: AnswerStyle; onStyle: (style: AnswerStyle) => void }) {
  const stop = ANSWER_STYLES.indexOf(style);
  const [drag, setDrag] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const target = useRef(stop);
  const pos = drag ?? stop;
  const shown = ANSWER_STYLES[nearestStop(pos)]!;

  useEffect(() => {
    target.current = pos;
  }, [pos]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const scene = createScene();
    const image = new ImageData(scene.pixels, SCENE_W, SCENE_H);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let at = target.current;
    let last = 0;
    let frame = 0;
    const draw = () => {
      scene.step(at);
      ctx.putImageData(image, 0, 0);
    };
    // The fire needs a moment to grow, so it is already burning when first seen.
    for (let i = 0; i < 50; i++) scene.step(at);
    draw();
    const tick = (now: number) => {
      frame = window.requestAnimationFrame(tick);
      if (now - last < 45) return;
      last = now;
      if (still) {
        if (at === target.current) return;
        at = target.current;
        for (let i = 0; i < 50; i++) scene.step(at);
      } else {
        at += (target.current - at) * 0.3;
        if (Math.abs(target.current - at) < 0.01) at = target.current;
      }
      draw();
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function posAt(clientX: number): number {
    const r = track.current?.getBoundingClientRect();
    if (!r) return stop;
    // The stops sit at a sixth, a half and five sixths of the track, over their labels.
    return Math.min(2, Math.max(0, ((clientX - r.left) / r.width) * 3 - 0.5));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const next = { ArrowRight: stop + 1, ArrowUp: stop + 1, ArrowLeft: stop - 1, ArrowDown: stop - 1, Home: 0, End: 2 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    onStyle(ANSWER_STYLES[Math.min(2, Math.max(0, next))]!);
  }

  return (
    <div>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="How Kavo writes"
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={nearestStop(pos)}
        aria-valuetext={`${STYLE_LABELS[shown].name}. ${STYLE_LABELS[shown].blurb}`}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(posAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (drag !== null) setDrag(posAt(e.clientX));
        }}
        onPointerUp={() => {
          if (drag === null) return;
          onStyle(ANSWER_STYLES[nearestStop(drag)]!);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        className="relative h-[92px] cursor-grab touch-none select-none overflow-hidden rounded-xl outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-kv-ink focus-visible:ring-offset-2 focus-visible:ring-offset-kv-card"
      >
        <canvas ref={canvas} width={SCENE_W} height={SCENE_H} aria-hidden className="absolute inset-0 size-full [image-rendering:pixelated]" />
        <span
          aria-hidden
          className={`absolute bottom-[9px] -translate-x-1/2 ${drag === null ? "transition-[left] duration-300 ease-out motion-reduce:transition-none" : ""}`}
          style={{ left: `${((pos + 0.5) / 3) * 100}%` }}
        >
          <KavoPal scale={2} outlined />
        </span>
      </div>
      <div className="mt-1.5 grid grid-cols-3" aria-hidden>
        {ANSWER_STYLES.map((id) => (
          <button
            key={id}
            type="button"
            tabIndex={-1}
            onClick={() => onStyle(id)}
            className={`h-7 rounded-lg text-[13px] transition-colors ${shown === id ? "font-medium text-kv-ink" : "text-kv-mut hover:text-kv-ink"}`}
          >
            {STYLE_LABELS[id].name}
          </button>
        ))}
      </div>
      <p className="mt-0.5 text-center text-[12.5px] leading-5 text-kv-mut" aria-hidden>
        {STYLE_LABELS[shown].blurb}
      </p>
    </div>
  );
}

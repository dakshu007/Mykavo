"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Glyph } from "./glyph";

/**
 * One motion scene, played like a short video.
 *
 * The scene itself is plain HTML from the server. Every moving part says when
 * it is on screen with two CSS variables (--in and --out, see `at()` in
 * kit.tsx), and this component only changes one number, --b, the current
 * beat; CSS transitions do the rest. So a scene costs no script of its own,
 * reads as normal text without JavaScript, and never runs off screen.
 *
 * It starts when it scrolls into view and stops when it leaves. With reduced
 * motion it rests on its last beat, the finished picture, and the chapter
 * buttons still work.
 */

export interface Beat {
  /** Chapter name on the timeline. */
  label: string;
  /** What is happening, in words, under the picture. */
  say: string;
  ms?: number;
}

export const STILL_EVENT = "gp-still";

export function Film({
  beats,
  title,
  children,
  bare = false,
  tabs = false,
  className = "",
  note,
}: {
  beats: Beat[];
  /** Names the film for screen readers. */
  title: string;
  children: ReactNode;
  /** No timeline: a small looping picture. */
  bare?: boolean;
  /** Chapters shown as a row of buttons above the picture. */
  tabs?: boolean;
  className?: string;
  note?: string;
}) {
  const last = beats.length - 1;
  const root = useRef<HTMLDivElement>(null);
  const [beat, setBeat] = useState(last);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(false);
  const wants = useRef(true);
  const visible = useRef(false);
  const started = useRef(false);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) wants.current = false;
    // Rewind just before it comes into view, so nobody sees the jump.
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || started.current || reduced) return;
        started.current = true;
        setBeat(0);
        setSeen(true);
        near.disconnect();
      },
      { rootMargin: "300px 0px" },
    );
    const inView = new IntersectionObserver(
      ([e]) => {
        visible.current = e.isIntersecting;
        setPlaying(e.isIntersecting && wants.current);
      },
      { threshold: 0.3 },
    );
    near.observe(el);
    inView.observe(el);
    const still = (e: Event) => {
      wants.current = !(e as CustomEvent<boolean>).detail;
      setPlaying(visible.current && wants.current);
    };
    window.addEventListener(STILL_EVENT, still);
    return () => {
      near.disconnect();
      inView.disconnect();
      window.removeEventListener(STILL_EVENT, still);
    };
  }, []);

  const ms = beats[beat].ms ?? 3000;
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => setBeat((b) => (b >= last ? 0 : b + 1)), ms);
    return () => window.clearTimeout(id);
  }, [playing, beat, ms, last]);

  // On a narrow screen the row of tabs scrolls: keep the current one in it.
  useEffect(() => {
    const row = root.current?.querySelector<HTMLElement>(".gp-tabs");
    const tab = row?.children[beat] as HTMLElement | undefined;
    if (row && tab && started.current) row.scrollTo({ left: tab.offsetLeft - row.offsetLeft - 60, behavior: "smooth" });
  }, [beat]);

  const seek = useCallback((to: number) => {
    started.current = true;
    setBeat(to);
    if (!tabs) return;
    wants.current = false;
    setPlaying(false);
  }, [tabs]);

  const toggle = () => {
    wants.current = !playing;
    setPlaying(!playing);
  };

  const chapters = beats.map((b, i) => (
    <button
      key={b.label}
      type="button"
      className="gp-chapter"
      aria-current={i === beat ? "step" : undefined}
      data-done={i < beat || undefined}
      onClick={() => seek(i)}
    >
      <i aria-hidden>
        <b style={i === beat ? { animationDuration: `${ms}ms` } : undefined} />
      </i>
      <span>{b.label}</span>
    </button>
  ));

  return (
    <div
      ref={root}
      className={`gp-film ${tabs ? "gp-film-tabs" : ""} ${className}`}
      style={{ "--b": beat } as CSSProperties}
      data-beat={beat}
      data-playing={playing || undefined}
      data-seen={seen || undefined}
      role={bare ? undefined : "group"}
      aria-label={bare ? undefined : title}
    >
      {tabs ? <div className="gp-tabs">{chapters}</div> : null}
      {children}
      {bare ? null : (
        <div className="gp-player">
          <button type="button" className="gp-play" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
            <Glyph name={playing ? "pause" : "play"} />
          </button>
          {tabs ? null : <div className="gp-chapters">{chapters}</div>}
          <p className="gp-say">
            {beats[beat].say}
            {note ? <small>{note}</small> : null}
          </p>
        </div>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, X } from "lucide-react";
import { speechChunks } from "@/lib/ask/ui-findings";
import { loadListenPrefs, saveListenPrefs } from "@/lib/ask/ui-prefs";
import { bestVoices, SPEEDS, voiceLabel } from "@/lib/ask/ui-voices";

/**
 * Reads an answer aloud with the clearest female voice this device has: free
 * and private, nothing leaves the browser. The voice and speed can be changed
 * while it reads, and both are remembered. Pausing keeps the place (the
 * browser's own pause is unreliable, so the current sentence starts again).
 */
export function ListenPlayer({ text, onClose }: { text: string; onClose: () => void }) {
  const chunks = useMemo(() => speechChunks(text), [text]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  // Every start gets a new number, so a cancelled sentence never moves it on.
  const run = useRef(0);
  // Kept while it is spoken: browsers drop an utterance nobody holds on to.
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  const speak = useCallback(
    (from: number, name: string | null, rate: number) => {
      const synth = window.speechSynthesis;
      const id = ++run.current;
      synth.cancel();
      const chosen = synth.getVoices().find((v) => v.name === name);
      const say = (i: number) => {
        if (id !== run.current) return;
        if (i >= chunks.length) {
          setPlaying(false);
          setAt(0);
          return;
        }
        setAt(i);
        const u = new SpeechSynthesisUtterance(chunks[i]);
        if (chosen) u.voice = chosen;
        u.lang = chosen?.lang ?? (document.documentElement.lang || "en-US");
        u.rate = rate;
        u.onend = () => say(i + 1);
        u.onerror = () => {
          if (id === run.current) setPlaying(false);
        };
        current.current = u;
        synth.speak(u);
      };
      setPlaying(true);
      say(from);
    },
    [chunks],
  );

  const stop = useCallback(() => {
    run.current += 1;
    window.speechSynthesis.cancel();
    setPlaying(false);
  }, []);

  // Voices arrive a moment after the page asks for them; start once they are here.
  useEffect(() => {
    const synth = window.speechSynthesis;
    let started = false;
    const begin = () => {
      const offered = bestVoices(synth.getVoices(), document.documentElement.lang || navigator.language || "en-US");
      setVoices(offered);
      if (started) return;
      started = true;
      const prefs = loadListenPrefs();
      const name = offered.find((v) => v.name === prefs.voice)?.name ?? offered[0]?.name ?? null;
      setVoice(name);
      setSpeed(prefs.speed);
      speak(0, name, prefs.speed);
    };
    const timer = window.setTimeout(begin, synth.getVoices().length > 0 ? 0 : 900);
    synth.addEventListener?.("voiceschanged", begin);
    return () => {
      window.clearTimeout(timer);
      synth.removeEventListener?.("voiceschanged", begin);
      run.current += 1;
      synth.cancel();
    };
  }, [speak]);

  function change(name: string | null, rate: number) {
    setVoice(name);
    setSpeed(rate);
    saveListenPrefs({ voice: name, speed: rate });
    if (playing) speak(at, name, rate);
  }

  return (
    <div className="ask-pop mt-2 flex max-w-[440px] items-center gap-2.5 rounded-full border border-kv-ink/12 bg-kv-card py-1.5 pl-1.5 pr-2" role="group" aria-label="Reading aloud">
      <button
        type="button"
        onClick={() => (playing ? stop() : speak(at, voice, speed))}
        aria-label={playing ? "Pause" : "Play"}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[#FFD400] text-[#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
      >
        {playing ? <Pause className="size-3.5 fill-current" aria-hidden /> : <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />}
      </button>
      <input
        type="range"
        min={0}
        max={Math.max(0, chunks.length - 1)}
        value={at}
        onChange={(e) => {
          const i = Number(e.target.value);
          setAt(i);
          if (playing) speak(i, voice, speed);
        }}
        aria-label="Place in the answer"
        aria-valuetext={`Sentence ${at + 1} of ${chunks.length}`}
        style={{ "--at": `${chunks.length > 1 ? (at / (chunks.length - 1)) * 100 : 0}%` } as React.CSSProperties}
        className="ask-range min-w-0 flex-1"
      />
      {voices.length > 1 ? (
        <select
          value={voice ?? ""}
          onChange={(e) => change(e.target.value, speed)}
          aria-label="Voice"
          className="h-8 max-w-[112px] cursor-pointer truncate rounded-lg bg-transparent px-1 text-[13px] font-medium text-kv-ink outline-none hover:bg-kv-ink/6 focus-visible:ring-2 focus-visible:ring-kv-ink [&>option]:bg-kv-card"
        >
          {voices.map((v) => (
            <option key={v.name} value={v.name}>
              {voiceLabel(v.name)}
            </option>
          ))}
        </select>
      ) : voice ? (
        <span className="max-w-[112px] truncate text-[13px] text-kv-mut">{voiceLabel(voice)}</span>
      ) : null}
      <button
        type="button"
        onClick={() => change(voice, SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)}
        aria-label={`Speed ${speed} times. Change`}
        className="h-8 w-11 shrink-0 rounded-lg text-[13px] font-medium tabular-nums text-kv-ink hover:bg-kv-ink/6 focus-visible:outline-2 focus-visible:outline-kv-ink"
      >
        {speed}x
      </button>
      <button type="button" onClick={onClose} aria-label="Stop reading" className="rounded-full p-1.5 text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

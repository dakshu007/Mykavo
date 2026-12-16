"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowUp, Check, ChevronDown, CornerDownLeft, Lock, Mic, Pencil, Square, X } from "lucide-react";
import { applySlashCommand, matchSlashCommands, type SlashCommand } from "@/lib/ask/ui-commands";
import { modelHint, planBadge } from "@/lib/ask/ui-models";
import { voiceErrorMessage, withTranscript } from "@/lib/ask/ui-voice";

/**
 * The Ask Kavo composer: one textarea that grows with the text, the model
 * picker, voice input where the browser supports it, and Send (Stop while
 * Kavo is answering). Typing "/" at the start opens the prompt library,
 * navigable with the arrow keys. Dictation only fills the box: it never sends.
 */

export interface ModelOption {
  id: string;
  name: string;
  blurb: string;
  /** The cheapest plan that unlocks it: "free", "starter" or "pro". */
  minPlan?: string;
}

export interface ModelInfo {
  all: ModelOption[];
  allowed: string[];
  default: string;
}

const MAX_CHARS = 4000;

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onEditLast,
  onCancelEdit,
  editing = false,
  busy,
  big = false,
  placeholder,
  textareaRef,
  models,
  model,
  onModel,
  site,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  /** Arrow Up in an empty composer brings the last question back. */
  onEditLast?: () => void;
  onCancelEdit?: () => void;
  editing?: boolean;
  busy: boolean;
  big?: boolean;
  placeholder: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  models: ModelInfo;
  model: string;
  onModel: (id: string) => void;
  /** The most recent site, filled into prompt templates. */
  site: string | null;
}) {
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const listId = useId();
  const matches = dismissed === value ? null : matchSlashCommands(value);
  const menuOpen = matches !== null && matches.length > 0;
  const current = menuOpen ? Math.min(active, matches.length - 1) : -1;

  // Grow with the text, up to a limit.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value, textareaRef]);

  function pick(command: SlashCommand) {
    onChange(applySlashCommand(command, site));
    setActive(0);
    const el = textareaRef.current;
    if (el) {
      el.focus();
      // Put the caret at the end once React has written the new value.
      window.requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (menuOpen && matches) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((current + 1) % matches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((current - 1 + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(matches[current]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissed(value);
        return;
      }
    }
    if (e.key === "Escape" && editing && onCancelEdit && !busy) {
      e.preventDefault();
      onCancelEdit();
      return;
    }
    if (e.key === "ArrowUp" && !value && onEditLast && !busy) {
      e.preventDefault();
      onEditLast();
      return;
    }
    if (e.key === "Escape" && voice.listening) {
      e.preventDefault();
      voice.stop();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  const nearLimit = value.length > MAX_CHARS - 500;
  const voice = useVoiceInput(value, onChange);
  const send = () => {
    voice.stop();
    if (!busy) onSend();
  };

  return (
    <div className={`${big ? "mt-8" : ""} relative`} data-tour="composer">
      {menuOpen && matches ? (
        <div
          className={`absolute inset-x-0 z-30 overflow-hidden ${big ? "top-full mt-2" : "bottom-full mb-2"} rounded-xl border border-[#151515] bg-white shadow-[3px_3px_0_#151515]`}
        >
          <p className="border-b border-[#151515]/10 px-3 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#6B6B60]">
            Prompt library
          </p>
          <ul
            id={listId}
            role="listbox"
            aria-label="Prompt library"
            className="max-h-[min(320px,45svh)] overflow-y-auto overscroll-contain p-1"
            data-lenis-prevent
          >
            {matches.map((c, i) => (
              <li
                key={c.id}
                id={`${listId}-${c.id}`}
                role="option"
                aria-selected={i === current}
                onMouseDown={(e) => {
                  // Keep focus in the textarea.
                  e.preventDefault();
                  pick(c);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 ${i === current ? "bg-[#FFF3B0]" : ""}`}
              >
                <span className="w-[92px] shrink-0 pt-px font-mono text-[12.5px] font-semibold text-[#151515] sm:w-[112px]">
                  /{c.id}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold leading-5">{c.label}</span>
                  <span className="block text-[12px] leading-4 text-[#6B6B60]">{c.description}</span>
                </span>
                {i === current ? <CornerDownLeft className="mt-1 hidden size-3.5 shrink-0 text-[#6B6B60] sm:block" aria-hidden /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {editing ? (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-[#151515]/15 bg-[#FFF8D6] px-3 py-1.5 text-[12.5px] text-[#3D3D36]">
          <Pencil className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">Editing your last question. Sending replaces it and its answer.</span>
          <button
            type="button"
            onClick={onCancelEdit}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold hover:bg-[#151515]/5"
          >
            <X className="size-3.5" aria-hidden /> Cancel
          </button>
        </div>
      ) : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className={`flex items-end gap-1 rounded-2xl border bg-white p-2 pl-3 shadow-[3px_3px_0_#151515] transition-shadow focus-within:shadow-[3px_3px_0_#FFD400,3px_3px_0_1px_#151515] sm:gap-1.5 sm:pl-4 ${
          voice.listening ? "border-[#D92D20] shadow-[3px_3px_0_#D92D20]" : "border-[#151515]"
        }`}
      >
        <label htmlFor="ask-kavo-input" className="sr-only">
          Ask Kavo. Type / for the prompt library.
        </label>
        <textarea
          id="ask-kavo-input"
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setActive(0);
            if (dismissed !== null && e.target.value !== dismissed) setDismissed(null);
          }}
          onKeyDown={onKeyDown}
          rows={1}
          maxLength={MAX_CHARS}
          placeholder={placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? listId : undefined}
          aria-activedescendant={menuOpen && matches ? `${listId}-${matches[current].id}` : undefined}
          className={`${big ? "py-3 text-[16px]" : "py-2 text-[16px] sm:text-[15px]"} max-h-[220px] min-w-0 flex-1 resize-none bg-transparent leading-6 outline-none placeholder:text-[#9C9E93]`}
        />
        {nearLimit ? (
          <span className="self-center font-mono text-[11px] text-[#9C9E93]" aria-live="polite">
            {value.length}/{MAX_CHARS}
          </span>
        ) : null}
        {voice.supported ? (
          <button
            type="button"
            onClick={voice.toggle}
            disabled={busy && !voice.listening}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? "Stop dictating" : "Dictate your question"}
            title={voice.listening ? "Stop dictating (Esc)" : "Dictate your question"}
            className={`relative inline-flex size-10 shrink-0 items-center justify-center rounded-xl transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] disabled:opacity-30 ${
              voice.listening ? "bg-[#D92D20] text-white" : "text-[#6B6B60] hover:bg-[#151515]/5 hover:text-[#151515]"
            }`}
          >
            {voice.listening ? <span aria-hidden className="ask-mic-ring absolute inset-0 rounded-xl" /> : null}
            <Mic className="relative size-4" aria-hidden />
          </button>
        ) : null}
        <ModelPicker models={models} model={model} onModel={onModel} />
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#151515] bg-white text-[#151515] transition hover:bg-[#FFF3B0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
            aria-label="Stop generating (Esc)"
            title="Stop generating (Esc)"
          >
            <Square className="size-3.5 fill-current" aria-hidden />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!value.trim()}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#151515] text-[#FFD400] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] disabled:opacity-30"
            aria-label="Send"
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
        )}
      </form>
      {voice.listening || voice.error ? (
        <p
          className={`mt-2 flex items-center gap-1.5 text-[12px] ${voice.error ? "text-[#B42318]" : "text-[#3D3D36]"}`}
          role="status"
          aria-live="polite"
        >
          {voice.listening ? (
            <>
              <span aria-hidden className="size-2 rounded-full bg-[#D92D20] motion-safe:animate-pulse" /> Listening. Speak your question, then
              press the mic or Esc to stop. Nothing is sent until you press Send.
            </>
          ) : (
            voice.error
          )}
        </p>
      ) : null}
    </div>
  );
}

/* ---------- Voice input (Web Speech API), where the browser has it ---------- */

interface SpeechAlternative {
  transcript: string;
}
interface SpeechResult {
  readonly length: number;
  [index: number]: SpeechAlternative;
}
interface SpeechResultList {
  readonly length: number;
  [index: number]: SpeechResult;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: { results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

function speechCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => {};

function useVoiceInput(value: string, onChange: (v: string) => void) {
  const supported = useSyncExternalStore(
    noSubscribe,
    () => speechCtor() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const toggle = useCallback(() => {
    if (rec.current) {
      rec.current.stop();
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = document.documentElement.lang || navigator.language || "en-US";
    r.continuous = true;
    r.interimResults = true;
    const base = latest.current.value;
    r.onresult = (e) => {
      let heard = "";
      for (let i = 0; i < e.results.length; i++) heard += `${e.results[i][0]?.transcript ?? ""} `;
      latest.current.onChange(withTranscript(base, heard, MAX_CHARS));
    };
    r.onerror = (e) => setError(voiceErrorMessage(e.error));
    r.onend = () => {
      rec.current = null;
      setListening(false);
    };
    try {
      r.start();
      rec.current = r;
      setError(null);
      setListening(true);
    } catch {
      setError("Voice input couldn't start. Type instead.");
    }
  }, []);

  // Never keep the microphone after the composer goes away.
  useEffect(() => () => rec.current?.abort(), []);

  return { supported, listening, error, toggle, stop };
}

/**
 * Haiku, Sonnet or Opus, each with a blurb and a speed and depth hint.
 * Models the plan doesn't include stay visible with the plan that unlocks
 * them and lead to pricing: the picker doubles as the upgrade prompt.
 * A menu of radio items: arrows move, Esc closes and returns focus.
 */
function ModelPicker({ models, model, onModel }: { models: ModelInfo; model: string; onModel: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const current = models.all.find((m) => m.id === model) ?? models.all.find((m) => m.id === models.default);
  const anyLocked = models.all.some((m) => !models.allowed.includes(m.id));

  useEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>("[data-item]");
    const selected = menu.current?.querySelector<HTMLElement>("[aria-checked=true]");
    (selected ?? items?.[0])?.focus();
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function onMenuKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[data-item]") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  const short = current?.name.replace(/\s+\d[\d.]*$/, "") ?? "Model";

  return (
    <div ref={box} className="relative shrink-0 self-end">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Model: ${current?.name ?? "default"}. Change model`}
        className="inline-flex h-10 items-center gap-1 rounded-xl px-2 text-[12.5px] font-semibold text-[#3D3D36] transition hover:bg-[#151515]/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515] sm:px-2.5"
      >
        <span className="sm:hidden">{short}</span>
        <span className="hidden sm:inline">{current?.name ?? "Model"}</span>
        <ChevronDown className={`size-3.5 opacity-60 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label="Choose a model"
          onKeyDown={onMenuKey}
          className="ask-pop absolute bottom-12 right-0 z-30 w-[288px] max-w-[calc(100vw-2rem)] rounded-xl border border-[#151515] bg-white p-1 shadow-[3px_3px_0_#151515]"
        >
          <p className="px-3 pb-1 pt-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#6B6B60]">Model</p>
          {models.all.map((m) => {
            const allowed = models.allowed.includes(m.id);
            const selected = m.id === model;
            const hint = modelHint(m.id);
            const badge = planBadge(m.minPlan) ?? "Pro";
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13.5px] font-semibold leading-5 text-[#151515]">
                    {m.name}
                    {hint ? <span className="text-[11px] font-medium text-[#6B6B60]">{hint.label}</span> : null}
                    {!allowed ? (
                      <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#151515]">
                        <Lock className="size-2.5" aria-hidden /> {badge}
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-[12px] leading-4 text-[#6B6B60]">
                    {m.blurb}
                    {!allowed ? `. On ${badge} and up.` : ""}
                  </span>
                  {hint ? <HintBars speed={hint.speed} depth={hint.depth} /> : null}
                </span>
                {allowed ? (
                  <span className={`mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border ${selected ? "border-[#151515] bg-[#151515] text-[#FFD400]" : "border-[#151515]/25"}`}>
                    {selected ? <Check className="size-2.5" strokeWidth={3} aria-hidden /> : null}
                  </span>
                ) : null}
              </>
            );
            return allowed ? (
              <button
                key={m.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-item
                tabIndex={-1}
                onClick={() => {
                  onModel(m.id);
                  setOpen(false);
                  button.current?.focus();
                }}
                className={`flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#151515] ${selected ? "bg-[#FFF3B0]" : "hover:bg-[#F3F1E6] focus:bg-[#F3F1E6]"}`}
              >
                {body}
              </button>
            ) : (
              <Link
                key={m.id}
                href="/pricing"
                prefetch={false}
                role="menuitem"
                data-item
                tabIndex={-1}
                aria-label={`${m.name}, ${m.blurb}. Needs the ${badge} plan. See plans`}
                className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-[#F3F1E6] focus:bg-[#F3F1E6] focus-visible:ring-2 focus-visible:ring-[#151515]"
              >
                {body}
              </Link>
            );
          })}
          {anyLocked ? (
            <p className="mx-1 mt-1 border-t border-[#151515]/10 px-2 pb-1 pt-2 text-[11.5px] text-[#6B6B60]">
              Deeper models come with paid plans.{" "}
              <Link href="/pricing" prefetch={false} tabIndex={-1} className="font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-2">
                Compare plans
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Two tiny three-step meters: speed and depth. */
function HintBars({ speed, depth }: { speed: number; depth: number }) {
  const meter = (n: number) => (
    <span className="inline-flex gap-0.5" aria-hidden>
      {[1, 2, 3].map((i) => (
        <span key={i} className={`h-1.5 w-2.5 rounded-sm ${i <= n ? "bg-[#151515]" : "bg-[#151515]/12"}`} />
      ))}
    </span>
  );
  return (
    <span className="mt-1.5 flex items-center gap-3 font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#9C9E93]">
      <span className="inline-flex items-center gap-1.5">Speed {meter(speed)}</span>
      <span className="inline-flex items-center gap-1.5">Depth {meter(depth)}</span>
      <span className="sr-only">
        Speed {speed} of 3, depth {depth} of 3
      </span>
    </span>
  );
}

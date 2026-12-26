"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, CornerDownLeft, Flame, Globe, ImagePlus, Mic, Pencil, Plug, Plus, RotateCcw, Snowflake, Sprout, Square, X, Zap } from "lucide-react";
import dynamic from "next/dynamic";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { Snowman } from "@/components/mascot/christmas";
import { PendingImages } from "@/components/ask/ask-images";
import { ActionsMenu } from "@/components/ask/ask-menu";
import { mainUrl } from "@/lib/ask/host";
import { applySlashCommand, matchSlashCommands, type SlashCommand } from "@/lib/ask/ui-commands";
import { STYLE_LABELS, type AnswerStyle } from "@/lib/ask/answer-style";
import { MAX_IMAGES, type SentImage } from "@/lib/ask/images";
import { ACCEPTED_IMAGES, imageFilesFrom } from "@/lib/ask/ui-images";
import { planBadge } from "@/lib/ask/ui-models";
import { voiceErrorMessage, withTranscript } from "@/lib/ask/ui-voice";

const StyleSlider = dynamic(() => import("@/components/ask/style-slider").then((m) => m.StyleSlider), {
  ssr: false,
  loading: () => <div className="h-[141px]" />,
});

/**
 * The Ask Kavo composer. The box holds only what you write, a plus menu, the
 * mic and Send (Stop while Kavo answers); what the question is about and which
 * model answers sit quietly on one line underneath. Typing "/" at the start
 * opens the playbooks, navigable with the arrow keys. A message sent while
 * Kavo is still answering waits its turn. Dictation only fills the box.
 * Pictures can be picked, pasted or dropped; they wait above the text.
 */

export interface ModelOption {
  id: string;
  name: string;
  blurb: string;
  /** The cheapest plan that unlocks it: "free" or "pro". */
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
  style,
  onStyle,
  site,
  sitePicker,
  onCommand,
  recentSites = [],
  onAuditAgain,
  onConnections,
  queued = null,
  onCancelQueued,
  onLatest,
  pictures,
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
  style: AnswerStyle;
  onStyle: (style: AnswerStyle) => void;
  /** The site this is about: shown under the box and filled into prompt templates. */
  site: string | null;
  /** Lets the person change it; without one the site is only named. */
  sitePicker?: React.ReactNode;
  /** A playbook that needs something set up first returns true, and nothing is written in the box. */
  onCommand?: (command: SlashCommand) => boolean;
  recentSites?: string[];
  onAuditAgain?: (site: string) => void;
  onConnections?: () => void;
  /** A message waiting for the current answer to finish. */
  queued?: string | null;
  onCancelQueued?: () => void;
  /** Jumps to the end of the conversation; given only while the reader is further up. */
  onLatest?: () => void;
  /** Attaching pictures; left out for visitors who are not signed in. */
  pictures?: {
    images: readonly SentImage[];
    /** One is being made ready. */
    preparing: boolean;
    /** A file is being dragged over the page. */
    dragging: boolean;
    error: string | null;
    onAdd: (files: File[]) => void;
    onRemove: (id: string) => void;
  };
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
    if (onCommand?.(command)) {
      onChange("");
      setActive(0);
      return;
    }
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

  const picker = useRef<HTMLInputElement>(null);
  const waiting = pictures?.images.length ?? 0;
  const full = waiting >= MAX_IMAGES;
  const written = value.trim() !== "" || waiting > 0;
  const canSend = written && !pictures?.preparing;
  const nearLimit = value.length > MAX_CHARS - 500;
  const voice = useVoiceInput(value, onChange);
  const send = () => {
    voice.stop();
    if (canSend) onSend();
  };
  const openPlaybooks = () => {
    onChange("/");
    setDismissed(null);
    textareaRef.current?.focus();
  };

  return (
    <div className="relative" data-tour="composer">
      {menuOpen && matches ? (
        <div className={`ask-pop ask-float absolute inset-x-0 z-30 overflow-hidden rounded-2xl ${big ? "top-full mt-2" : "bottom-full mb-2"}`}>
          <ul
            id={listId}
            role="listbox"
            aria-label="Playbooks"
            className="max-h-[min(340px,45svh)] overflow-y-auto overscroll-contain p-1.5"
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
                className={`flex cursor-pointer items-baseline gap-3 rounded-xl px-3 py-2 ${i === current ? "bg-kv-ink/6" : ""}`}
              >
                <span className="shrink-0 text-[14px] font-medium text-kv-ink">{c.label}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-kv-mut">{c.description}</span>
                {i === current ? <CornerDownLeft className="hidden size-3.5 shrink-0 self-center text-kv-faint sm:block" aria-hidden /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {queued ? (
        <div className="ask-pop mb-2 flex items-center gap-2 px-1 text-[13px] text-kv-mut">
          <span className="shrink-0 font-medium text-kv-ink">Next</span>
          <span className="min-w-0 flex-1 truncate">{queued}</span>
          <button type="button" onClick={onCancelQueued} className="rounded-md p-1 hover:bg-kv-ink/6 hover:text-kv-ink" aria-label="Don't send this next">
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      ) : null}
      {editing ? (
        <div className="ask-pop mb-2 flex items-center gap-2 px-1 text-[13px] text-kv-mut">
          <Pencil className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">Editing your last question. Sending replaces it and its answer.</span>
          <button type="button" onClick={onCancelEdit} className="rounded-md px-1.5 py-0.5 font-medium text-kv-ink hover:bg-kv-ink/6">
            Cancel
          </button>
        </div>
      ) : null}
      {!menuOpen || big ? <Company busy={busy} onLatest={onLatest} /> : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className={`ask-box rounded-[22px] border bg-kv-card ${voice.listening ? "!border-[#D92D20]" : ""} ${pictures?.dragging ? "!border-[#FFD400] outline-2 outline-offset-2 outline-[#FFD400]" : ""}`}
      >
        {pictures ? <PendingImages images={pictures.images} preparing={pictures.preparing} onRemove={pictures.onRemove} /> : null}
        <label htmlFor="ask-kavo-input" className="sr-only">
          Ask Kavo. Type / for playbooks.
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
          onPaste={(e) => {
            const files = imageFilesFrom(e.clipboardData);
            // Copied from a document, text comes with a picture of itself: the text is what was meant.
            if (!pictures || files.length === 0 || e.clipboardData.getData("text/plain")) return;
            e.preventDefault();
            pictures.onAdd(files);
          }}
          rows={1}
          maxLength={MAX_CHARS}
          placeholder={pictures?.dragging ? "Drop your picture here" : waiting > 0 ? "Ask about your picture" : placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? listId : undefined}
          aria-activedescendant={menuOpen && matches ? `${listId}-${matches[current].id}` : undefined}
          className={`${big ? "min-h-[76px]" : "min-h-[44px]"} block max-h-[220px] w-full resize-none bg-transparent px-[18px] pb-1 pt-4 text-[16px] leading-6 text-kv-ink outline-none placeholder:text-kv-faint`}
        />
        <div className="flex items-center gap-1 px-2.5 pb-2.5">
          <ActionsMenu
            label="Add to your message"
            icon={Plus}
            align="left"
            buttonClassName="!size-9 !rounded-full"
            actions={[
              // The list replaces what is in the box, so it is only offered while that is empty.
              ...(value.trim() ? [] : [{ label: "Playbooks", icon: Zap, hint: "/", onSelect: openPlaybooks }]),
              ...(onAuditAgain
                ? recentSites.slice(0, 3).map((s) => ({ label: `Audit ${s} again`, icon: RotateCcw, onSelect: () => onAuditAgain(s) }))
                : []),
              ...(onConnections
                ? [{ label: "Connect your tools", icon: Plug, onSelect: onConnections }]
                : [{ label: "What Kavo can do", icon: Plug, onSelect: () => window.location.assign(mainUrl("/ask-kavo")) }]),
            ]}
          />
          {pictures ? (
            <>
              <input
                ref={picker}
                type="file"
                accept={ACCEPTED_IMAGES}
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  // Cleared, so the same file can be picked again after it was removed.
                  e.target.value = "";
                  if (files.length > 0) pictures.onAdd(files);
                  textareaRef.current?.focus();
                }}
              />
              <button
                type="button"
                onClick={() => picker.current?.click()}
                disabled={full}
                aria-label="Add a picture"
                title={full ? `Up to ${MAX_IMAGES} pictures in one question` : "Add a picture, or paste one"}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-kv-mut transition-colors enabled:hover:bg-kv-ink/6 enabled:hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-30"
              >
                <ImagePlus className="size-[18px]" aria-hidden />
              </button>
            </>
          ) : null}
          <span className="flex-1" />
          {nearLimit ? (
            <span className="mr-1 text-[12px] tabular-nums text-kv-faint" aria-live="polite">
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
              className={`relative inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-30 ${
                voice.listening ? "bg-[#D92D20] text-white" : "text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink"
              }`}
            >
              {voice.listening ? <span aria-hidden className="ask-mic-ring absolute inset-0 rounded-full" /> : null}
              <Mic className="relative size-[18px]" aria-hidden />
            </button>
          ) : null}
          {busy && !written ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-kv-ink text-kv-bg transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
              aria-label="Stop generating (Esc)"
              title="Stop (Esc)"
            >
              <Square className="size-3 fill-current" aria-hidden />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#FFD400] text-[#151515] transition-[transform,background-color,color] duration-150 enabled:hover:scale-105 enabled:active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:bg-kv-ink/8 disabled:text-kv-faint motion-reduce:transition-none"
              aria-label={busy ? "Send when Kavo is done" : "Send"}
              title={busy ? "Send when Kavo is done" : undefined}
            >
              <ArrowUp className="size-[18px]" strokeWidth={2.4} aria-hidden />
            </button>
          )}
        </div>
      </form>
      <div className="mt-1.5 flex min-h-8 items-center gap-3 pl-[18px] pr-1.5 text-[13px] text-kv-mut">
        {voice.listening || voice.error || pictures?.error ? (
          <p className={`min-w-0 flex-1 ${voice.listening ? "truncate" : "text-kv-red"}`} role="status" aria-live="polite">
            {voice.listening ? "Listening. Nothing is sent until you press Send." : (voice.error ?? pictures?.error)}
          </p>
        ) : sitePicker ? (
          <div className="flex min-w-0 flex-1">{sitePicker}</div>
        ) : site ? (
          <p className="flex min-w-0 flex-1 items-center gap-1.5">
            <Globe className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{site}</span>
          </p>
        ) : (
          <span className="flex-1" />
        )}
        <ModelPicker models={models} model={model} onModel={onModel} style={style} onStyle={onStyle} />
      </div>
    </div>
  );
}

/**
 * Kavo's character keeps you company on the edge of the box: with a snowman
 * at Christmas, in a party hat at New Year. Tap it and it hops.
 */
function Company({ busy, onLatest }: { busy: boolean; onLatest?: () => void }) {
  const [season, setSeason] = useState<string | undefined>();
  const [hops, setHops] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setSeason(document.documentElement.dataset.season), 0);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="relative">
    {onLatest ? (
      <button
        type="button"
        onClick={onLatest}
        aria-label="Jump to the latest"
        title="Jump to the latest"
        className="ask-pop ask-float absolute bottom-1.5 left-1/2 z-10 -ml-4 inline-flex size-8 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
      >
        <ArrowDown className="size-4" aria-hidden />
      </button>
    ) : null}
    <div aria-hidden className="pointer-events-none flex h-[38px] items-end justify-end gap-0.5 pr-7">
      {season === "christmas" ? <Snowman scale={2} outlined className="-mb-[2px]" /> : null}
      <span key={hops} onClick={() => setHops((n) => n + 1)} className={`pointer-events-auto cursor-pointer ${hops ? "pal-hop" : ""}`}>
        <KavoPal scale={2} hat={season === "new-year" ? "party" : season === "christmas"} outlined busy={busy} className="-mb-[2px]" />
      </span>
    </div>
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
 * Which model answers, and how it writes. Models the plan doesn't include are
 * simply greyed out. The menu opens towards whichever side has room, so it is
 * never cut off. Arrows and Tab move, Esc closes and returns focus.
 */
const STYLE_ICONS = { simple: Sprout, balanced: Snowflake, technical: Flame } as const;

function ModelPicker({
  models,
  model,
  onModel,
  style,
  onStyle,
}: {
  models: ModelInfo;
  model: string;
  onModel: (id: string) => void;
  style: AnswerStyle;
  onStyle: (style: AnswerStyle) => void;
}) {
  const [place, setPlace] = useState<{ top?: number; bottom?: number; right: number; maxHeight: number } | null>(null);
  const open = place !== null;
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const current = models.all.find((m) => m.id === model) ?? models.all.find((m) => m.id === models.default);
  const StyleIcon = STYLE_ICONS[style];
  const anyLocked = models.all.some((m) => !models.allowed.includes(m.id));

  function openMenu() {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const above = r.top - 16;
    const below = window.innerHeight - r.bottom - 16;
    const right = Math.max(12, window.innerWidth - r.right);
    setPlace(
      below >= 420 || below > above
        ? { top: r.bottom + 6, right, maxHeight: below }
        : { bottom: window.innerHeight - r.top + 6, right, maxHeight: above },
    );
  }

  useEffect(() => {
    if (!open) return;
    const box = menu.current;
    (box?.querySelector<HTMLElement>("[data-model][aria-checked=true]") ?? box?.querySelector<HTMLElement>("[data-item]"))?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box?.contains(t) && !button.current?.contains(t)) setPlace(null);
    };
    const onMove = (e: Event) => {
      if (!(e.target instanceof Node && box?.contains(e.target))) setPlace(null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]);

  function onMenuKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>("[data-item]") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (step) {
      e.preventDefault();
      items[(at + step + items.length) % items.length]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setPlace(null);
      button.current?.focus();
    } else if (e.key === "Tab") {
      // The model, the slider and the link, round and round, until Esc.
      e.preventDefault();
      const stops = Array.from(menu.current?.querySelectorAll<HTMLElement>("[data-model][aria-checked=true], [role=slider], a[data-item]") ?? []);
      const on = stops.findIndex((el) => el === document.activeElement || (el.matches("[data-model]") && document.activeElement?.matches("[data-model]")));
      stops[(on + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    }
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => (open ? setPlace(null) : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            e.preventDefault();
            openMenu();
          }
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Model: ${current?.name ?? "default"}. Answers: ${STYLE_LABELS[style].name}. Change`}
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] transition-colors hover:bg-kv-ink/6 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink ${open ? "bg-kv-ink/6" : ""}`}
      >
        <span className="font-medium text-kv-ink">{current?.name ?? "Model"}</span>
        <span className="inline-flex items-center gap-1 text-kv-mut">
          <StyleIcon className="size-3.5" aria-hidden />
          <span className="max-[380px]:sr-only">{STYLE_LABELS[style].name}</span>
        </span>
        <ChevronDown className="size-3.5 text-kv-faint" aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          id={menuId}
          role="dialog"
          aria-label="Model and answer style"
          onKeyDown={onMenuKey}
          style={place}
          className="ask-pop ask-float fixed z-[60] w-[336px] max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl p-1.5"
          data-lenis-prevent
        >
          <div role="radiogroup" aria-label="Model" className="pt-0.5">
          {models.all.map((m) => {
            const allowed = models.allowed.includes(m.id);
            const selected = m.id === model;
            const plan = planBadge(m.minPlan) ?? "Pro";
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={allowed ? `${m.name}, ${m.blurb}` : `${m.name}, not on your plan. Comes with ${plan}`}
                title={allowed ? undefined : `Comes with ${plan}`}
                disabled={!allowed}
                data-item={allowed ? "" : undefined}
                data-model
                tabIndex={-1}
                // The mouse moves the same highlight the arrow keys do, so only one row is ever lit.
                onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                onClick={() => {
                  onModel(m.id);
                  setPlace(null);
                  button.current?.focus();
                }}
                className="mt-0.5 flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] outline-none enabled:focus:bg-kv-ink/6 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <span className="font-medium text-kv-ink">{m.name}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-kv-mut">{m.blurb}</span>
                {selected ? <Check className="size-4 shrink-0 text-kv-ink" aria-hidden /> : null}
              </button>
            );
          })}
          </div>
          <div className="mx-1.5 mb-1 mt-2.5">
            <StyleSlider style={style} onStyle={onStyle} />
          </div>
          {anyLocked ? (
            <a
              href={mainUrl("/pricing")}
              data-item
              tabIndex={-1}
              className="block rounded-xl px-3 py-2 text-[13px] text-kv-mut outline-none hover:text-kv-ink focus:bg-kv-ink/6 focus:text-kv-ink"
            >
              See what each plan includes
            </a>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

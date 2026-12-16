"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Check, ChevronDown, CornerDownLeft, Lock, Pencil, Square, X } from "lucide-react";
import { applySlashCommand, matchSlashCommands, type SlashCommand } from "@/lib/ask/ui-commands";

/**
 * The Ask Kavo composer: one textarea that grows with the text, the model
 * picker, and Send (Stop while Kavo is answering). Typing "/" at the start
 * opens the prompt library, navigable with the arrow keys.
 */

export interface ModelOption {
  id: string;
  name: string;
  blurb: string;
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
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!busy) onSend();
    }
  }

  const nearLimit = value.length > MAX_CHARS - 500;

  return (
    <div className={`${big ? "mt-8" : ""} relative`}>
      {menuOpen && matches ? (
        <div
          className={`absolute inset-x-0 z-30 overflow-hidden ${big ? "top-full mt-2" : "bottom-full mb-2"} rounded-xl border border-[#151515] bg-white shadow-[3px_3px_0_#151515]`}
        >
          <p className="border-b border-[#151515]/10 px-3 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#6B6B60]">
            Prompt library
          </p>
          <ul id={listId} role="listbox" aria-label="Prompt library" className="max-h-[min(320px,45svh)] overflow-y-auto p-1">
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
          if (!busy) onSend();
        }}
        className="flex items-end gap-1.5 rounded-2xl border border-[#151515] bg-white p-2 pl-3 shadow-[3px_3px_0_#151515] focus-within:shadow-[3px_3px_0_#FFD400,3px_3px_0_1px_#151515] sm:gap-2 sm:pl-4"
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
    </div>
  );
}

/**
 * Opus 5.5 or Sonnet 5.5. Models the plan doesn't include stay visible with
 * a lock and lead to pricing: the picker doubles as the upgrade prompt.
 */
function ModelPicker({ models, model, onModel }: { models: ModelInfo; model: string; onModel: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const current = models.all.find((m) => m.id === model) ?? models.all.find((m) => m.id === models.default);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={box} className="relative shrink-0 self-end">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model: ${current?.name ?? "default"}`}
        className="inline-flex h-10 items-center gap-1 rounded-xl px-2 text-[12.5px] font-semibold text-[#3D3D36] transition hover:bg-[#151515]/5 sm:px-2.5"
      >
        {current?.name ?? "Model"}
        <ChevronDown className="size-3.5 opacity-60" aria-hidden />
      </button>
      {open ? (
        <ul
          role="listbox"
          aria-label="Model"
          className="absolute bottom-12 right-0 z-30 w-60 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[#151515] bg-white p-1 shadow-[3px_3px_0_#151515]"
        >
          {models.all.map((m) => {
            const allowed = models.allowed.includes(m.id);
            const selected = m.id === model;
            return (
              <li key={m.id} role="option" aria-selected={selected} aria-disabled={!allowed}>
                {allowed ? (
                  <button
                    type="button"
                    onClick={() => {
                      onModel(m.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left ${selected ? "bg-[#FFF3B0]" : "hover:bg-[#F3F1E6]"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold">{m.name}</span>
                      <span className="block text-[12px] text-[#6B6B60]">{m.blurb}</span>
                    </span>
                    {selected ? <Check className="mt-0.5 size-4" aria-hidden /> : null}
                  </button>
                ) : (
                  <Link
                    href="/pricing"
                    prefetch={false}
                    className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left opacity-80 hover:bg-[#F3F1E6]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                        {m.name}
                        <span className="rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#151515]">
                          Pro
                        </span>
                      </span>
                      <span className="block text-[12px] text-[#6B6B60]">{m.blurb}. Upgrade to unlock.</span>
                    </span>
                    <Lock className="mt-0.5 size-3.5 text-[#9C9E93]" aria-hidden />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

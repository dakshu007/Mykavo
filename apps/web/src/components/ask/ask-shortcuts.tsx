"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { Keyboard, X } from "lucide-react";

/**
 * Keyboard shortcuts for Ask Kavo, and the small dialog that lists them
 * (opened with "?").
 */

const noop = () => () => {};

/** "⌘" on Apple devices, "Ctrl" elsewhere (and "Ctrl" on the server, to match the first render). */
export function useModKey(): string {
  return useSyncExternalStore(
    noop,
    () => (/Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}

/** True when a key press belongs to a field the person is typing in. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["button", "checkbox", "radio", "submit", "reset", "range", "color", "file"].includes(type);
  }
  return false;
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const mod = useModKey();
  const box = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      previous?.focus?.();
    };
  }, [onClose]);

  const rows: [string[], string][] = [
    [[mod, "K"], "New conversation"],
    [["/"], "Focus the message box"],
    [["/", "in the box"], "Open the playbooks"],
    [["S"], "Open the SEO Engineer"],
    [["G"], "Open your Google keywords"],
    [["F"], "Open your fix board"],
    [["P"], "Open or minimise your plan"],
    [["N"], "Day or night"],
    [["B"], "Hide or show the sidebar"],
    [["Enter"], "Send"],
    [["Shift", "Enter"], "New line"],
    [["Up"], "Edit your last question (empty box)"],
    [["Esc"], "Stop Kavo while it answers"],
    [["Esc"], "Stop dictating (mic on)"],
    [["?"], "Show these shortcuts"],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center" role="presentation" data-lenis-prevent>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-shortcuts-title"
        className="max-h-[88svh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-kv-ink/12 bg-kv-bg p-5 shadow-[var(--kv-lift)]"
        data-lenis-prevent
      >
        <div className="mb-3 flex items-center gap-2">
          <Keyboard className="size-4" aria-hidden />
          <h2 id="ask-shortcuts-title" className="text-[15px] font-semibold">
            Keyboard shortcuts
          </h2>
          <button
            ref={closeBtn}
            type="button"
            onClick={onClose}
            className="ml-auto rounded-md p-1 hover:bg-kv-ink/5 focus-visible:outline-2 focus-visible:outline-kv-ink"
            aria-label="Close shortcuts"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <dl className="divide-y divide-kv-ink/10">
          {rows.map(([keys, what]) => (
            <div key={what} className="flex items-center justify-between gap-3 py-2 text-[13.5px]">
              <dt className="text-kv-body">{what}</dt>
              <dd className="flex shrink-0 items-center gap-1">
                {keys.map((k) =>
                  k === "in the box" ? (
                    <span key={k} className="text-[11.5px] text-kv-faint">
                      {k}
                    </span>
                  ) : (
                    <kbd
                      key={k}
                      className="min-w-6 rounded-md border border-kv-ink/20 bg-kv-card px-1.5 py-0.5 text-center font-mono text-[11.5px] font-semibold"
                    >
                      {k}
                    </kbd>
                  ),
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

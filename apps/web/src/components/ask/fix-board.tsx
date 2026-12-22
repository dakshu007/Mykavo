"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ListChecks, MessageSquare, Radar, X } from "lucide-react";
import { helpWithFixPrompt, openFixCount, verifyFixesPrompt, type FixItem, type SiteFixes } from "@/lib/ask/ui-fixboard";

/**
 * The fix board: every open fix from every conversation, by site. Ticking
 * here ticks the list in the answer it came from. "Check them live" asks
 * Kavo to verify the ticked fixes on the real site.
 */

export function ProgressRing({ done, total, size = 28 }: { done: number; total: number; size?: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const share = total > 0 ? done / total : 0;
  const complete = total > 0 && done === total;
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" className="shrink-0" aria-hidden>
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--kv-ink)" strokeOpacity="0.14" strokeWidth="4.5" />
      {share > 0 ? <circle
        cx="18"
        cy="18"
        r={r}
        fill="none"
        stroke={complete ? "#12B76A" : "#FFD400"}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray={`${share * c} ${c}`}
        transform="rotate(-90 18 18)"
        className="transition-[stroke-dasharray] duration-500 motion-reduce:transition-none"
      /> : null}
      {complete ? <path d="M12 18.5l4 4 8-9" fill="none" stroke="#12B76A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </svg>
  );
}

export function FixBoard({
  board,
  busy,
  onToggle,
  onOpen,
  onAsk,
  onPrompt,
  onClose,
}: {
  board: SiteFixes[];
  busy: boolean;
  onToggle: (item: FixItem, ticked: boolean) => void;
  onOpen: (conversationId: string) => void;
  /** Starts a fresh conversation with this question. */
  onAsk: (question: string) => void;
  onPrompt: (prompt: string) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(board.filter((s) => s.done === s.items.length).map((s) => s.site ?? "")));
  const open = openFixCount(board);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const stops = Array.from(box.current.querySelectorAll<HTMLElement>("button:not(:disabled), input"));
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fix-board-title"
        className="ask-drawer flex h-full w-full max-w-[460px] flex-col border-l border-kv-ink bg-kv-bg text-kv-ink"
      >
        <header className="flex items-center gap-3 border-b border-kv-ink/10 px-5 py-4">
          <ListChecks className="size-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 id="fix-board-title" className="text-[17px] font-semibold leading-6">
              Fix board
            </h2>
            <p className="text-[12.5px] leading-4 text-kv-mut" aria-live="polite">
              {board.length === 0 ? "Nothing here yet" : open === 0 ? "All ticked off" : `${open} to do across ${board.length} ${board.length === 1 ? "site" : "sites"}`}
            </p>
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 hover:bg-kv-ink/6 focus-visible:outline-2 focus-visible:outline-kv-ink"
            aria-label="Close the fix board"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4" data-lenis-prevent>
          {board.length === 0 ? (
            <div className="rounded-xl border border-dashed border-kv-ink/25 px-5 py-8 text-center text-[13.5px] leading-6 text-kv-mut">
              <p className="font-semibold text-kv-ink">Your fixes will collect here.</p>
              <p>Ask Kavo to audit a site. Every fix list it writes shows up on this board, so nothing gets lost in an old chat.</p>
            </div>
          ) : null}
          {board.map((g) => {
            const id = g.site ?? "";
            const expanded = !closed.has(id);
            const complete = g.done === g.items.length;
            return (
              <section key={id} aria-label={g.site ?? "Other fixes"} className="overflow-hidden rounded-xl border border-kv-ink/15 bg-kv-card">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setClosed((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(id)) next.add(id);
                      return next;
                    })
                  }
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-kv-pale2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
                >
                  <ProgressRing done={g.done} total={g.items.length} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold leading-5">{g.site ?? "Other fixes"}</span>
                    <span className="block text-[12px] leading-4 text-kv-mut">
                      {g.done} of {g.items.length} done
                    </span>
                  </span>
                  <ChevronDown className={`size-4 shrink-0 text-kv-mut transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} aria-hidden />
                </button>
                {expanded ? (
                  <>
                    <ul className="divide-y divide-kv-ink/8 border-t border-kv-ink/10">
                      {g.items.map((item) => (
                        <li key={item.key} className="flex items-start gap-1 pr-2">
                          <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 py-2.5 pl-3.5 text-[13.5px] leading-5">
                            <input
                              type="checkbox"
                              checked={item.done}
                              onChange={(e) => onToggle(item, e.target.checked)}
                              className="mt-0.5 size-4 shrink-0 cursor-pointer accent-kv-ink"
                            />
                            <span className={`min-w-0 break-words ${item.done ? "text-kv-faint line-through" : ""}`}>{item.text}</span>
                          </label>
                          {!item.done ? (
                            <button
                              type="button"
                              onClick={() => onPrompt(helpWithFixPrompt(g, item))}
                              className="mt-1.5 shrink-0 rounded-md px-2 py-1 text-[12px] font-semibold text-kv-mut hover:bg-kv-pale hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
                              aria-label={`Get help with: ${item.text}`}
                            >
                              Help me
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => onOpen(item.conversationId)}
                            disabled={busy}
                            className="mt-1.5 shrink-0 rounded-md p-1.5 text-kv-faint hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink disabled:opacity-40"
                            aria-label="Open the conversation this fix came from"
                            title="Open the conversation"
                          >
                            <MessageSquare className="size-3.5" aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {g.site ? (
                      <div className="border-t border-kv-ink/10 bg-kv-side px-3.5 py-2.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onAsk(verifyFixesPrompt(g))}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-kv-solid px-3 py-1.5 text-[12.5px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-40"
                        >
                          {complete ? <Check className="size-3.5" aria-hidden /> : <Radar className="size-3.5" aria-hidden />}
                          {g.done > 0 ? `Check ${g.done === 1 ? "it" : "them"} on the live site` : "Check where these stand"}
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
            );
          })}
        </div>
        <p className="border-t border-kv-ink/10 px-5 py-3 text-[12px] leading-4 text-kv-mut">
          Collected from the conversations on this device. Checking on the live site uses AI credits.
        </p>
      </div>
    </div>
  );
}

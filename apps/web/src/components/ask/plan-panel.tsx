"use client";

import { useEffect, useRef } from "react";
import { ArrowUpRight, Check, PanelRightClose, Radar, Sparkles, X } from "lucide-react";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { ProgressRing } from "@/components/ask/fix-board";
import { planHelpPrompt, planParts, planVerifyPrompt, type Plan, type PlanItem } from "@/lib/ask/ui-plan";

/**
 * Kavo's fix list, kept in view beside the chat: the next step on top, the
 * rest below it, what is done folded away. On wide screens it is a column
 * that stays put and can be minimised to a small button in the header; on
 * smaller ones that button opens it over the chat.
 */

export function PlanButton({ plan, expanded, onClick, className = "" }: { plan: Plan; expanded: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      aria-label={`Your plan: ${plan.done} of ${plan.items.length} done`}
      title="Your plan (P)"
      className={`ask-pop h-9 shrink-0 items-center gap-2 rounded-full border border-kv-ink/12 bg-kv-card pl-1.5 pr-3 text-[13px] font-medium text-kv-ink transition-colors hover:border-kv-ink/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink ${className}`}
    >
      <ProgressRing done={plan.done} total={plan.items.length} size={24} />
      <span>
        <span className="max-sm:sr-only">Plan </span>
        <span className="tabular-nums text-kv-mut">{plan.done}/{plan.items.length}</span>
      </span>
    </button>
  );
}

interface PanelProps {
  plan: Plan;
  site: string | null;
  busy: boolean;
  onToggle: (item: PlanItem, done: boolean) => void;
  onAsk: (question: string) => void;
  onShow: () => void;
  onClose: () => void;
}

/** The column on wide screens. */
export function PlanColumn(props: PanelProps) {
  return (
    <aside aria-label="Your plan" className="ask-drawer hidden w-[320px] shrink-0 flex-col border-l border-kv-ink/8 xl:flex">
      <PlanBody {...props} minimise />
    </aside>
  );
}

/** The same plan over the chat, for screens without room for a column. */
export function PlanSheet(props: PanelProps) {
  const box = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  // Read through a ref, so a redraw behind the sheet never moves the focus.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[data-close]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const stops = Array.from(box.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, summary"));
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
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/35 sm:items-stretch xl:hidden" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="Your plan"
        className="ask-pop flex max-h-[82svh] w-full flex-col rounded-t-[24px] bg-kv-bg text-kv-ink sm:max-h-none sm:w-[360px] sm:rounded-none"
      >
        <PlanBody {...props} />
      </div>
    </div>
  );
}

function PlanBody({ plan, site, busy, onToggle, onAsk, onShow, onClose, minimise = false }: PanelProps & { minimise?: boolean }) {
  const { next, done, items } = plan;
  const later = items.filter((i) => !i.done && i !== next);
  const finished = items.filter((i) => i.done);
  const all = done === items.length;
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2.5 pl-4 pr-2.5">
        <ProgressRing done={done} total={items.length} size={26} />
        <div className="min-w-0 flex-1">
          <h2 className="font-sans text-[14.5px] font-semibold leading-5">Your plan</h2>
          <p className="truncate text-[12.5px] leading-4 text-kv-mut" aria-live="polite">
            {all ? "All done" : `${done} of ${items.length} done`}
            {site ? ` · ${site}` : ""}
          </p>
        </div>
        <button type="button" onClick={onClose} data-close className={iconBtn} aria-label={minimise ? "Minimise your plan" : "Close your plan"} title={minimise ? "Minimise (P)" : "Close"}>
          {minimise ? <PanelRightClose className="size-[18px]" aria-hidden /> : <X className="size-[18px]" aria-hidden />}
        </button>
      </header>
      <div className="ask-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4" data-lenis-prevent>
        {next ? (
          <section key={next.key} aria-label="Next step" className="ask-msg-in rounded-[20px] border border-kv-ink/10 bg-kv-card p-4">
            <p className="text-[12.5px] font-medium text-kv-mut">{done === 0 ? "Start here" : "Next"}</p>
            <StepText text={next.text} big />
            <div className="mt-3.5 flex items-center gap-2">
              <button type="button" disabled={busy} onClick={() => onAsk(planHelpPrompt(next))} className={solidBtn}>
                <Sparkles className="size-3.5" aria-hidden /> Do it with me
              </button>
              <button type="button" onClick={() => onToggle(next, true)} className={quietBtn}>
                <Check className="size-3.5" aria-hidden /> Done
              </button>
            </div>
          </section>
        ) : (
          <section aria-label="Plan finished" className="ask-msg-in rounded-[20px] bg-kv-green-bg p-4 text-kv-green">
            <span className="mb-3 block" aria-hidden>
              <KavoPal scale={3} hat="party" outlined />
            </span>
            <p className="text-[15px] font-semibold leading-6">Every step is done.</p>
            <p className="text-[13.5px] leading-5">Let Kavo look at the live site to be sure.</p>
          </section>
        )}
        {later.length > 0 ? (
          <>
            <h3 className="px-1 pb-1 pt-5 font-sans text-[12.5px] font-medium text-kv-mut">Then</h3>
            <ul>
              {later.map((i) => (
                <Row key={i.key} item={i} busy={busy} onToggle={onToggle} onAsk={onAsk} />
              ))}
            </ul>
          </>
        ) : null}
        {finished.length > 0 ? (
          <details className="group mt-4">
            <summary className="cursor-pointer rounded-md px-1 text-[12.5px] font-medium text-kv-mut hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink">
              Done ({finished.length})
            </summary>
            <ul className="mt-1">
              {finished.map((i) => (
                <Row key={i.key} item={i} busy={busy} onToggle={onToggle} onAsk={onAsk} />
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      <footer className="flex shrink-0 items-center gap-1 border-t border-kv-ink/8 px-3 py-2.5">
        {done > 0 ? (
          <button type="button" disabled={busy} onClick={() => onAsk(planVerifyPrompt(plan))} className={quietBtn}>
            <Radar className="size-3.5" aria-hidden /> Check {done === 1 ? "it" : "them"} live
          </button>
        ) : null}
        <button type="button" onClick={onShow} className={`${quietBtn} ml-auto`}>
          See the answer <ArrowUpRight className="size-3.5" aria-hidden />
        </button>
      </footer>
    </>
  );
}

function Row({ item, busy, onToggle, onAsk }: { item: PlanItem; busy: boolean; onToggle: PanelProps["onToggle"]; onAsk: PanelProps["onAsk"] }) {
  return (
    <li className="group/row flex items-start gap-1 rounded-xl transition-colors hover:bg-kv-ink/4">
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 py-2.5 pl-1.5">
        <input type="checkbox" checked={item.done} onChange={(e) => onToggle(item, e.target.checked)} className="ask-tick mt-0.5" />
        <span className={`min-w-0 flex-1 ${item.done ? "text-kv-faint line-through decoration-kv-faint/60" : ""}`}>
          <StepText text={item.text} />
        </span>
      </label>
      {!item.done ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => onAsk(planHelpPrompt(item))}
          aria-label={`Do it with me: ${item.text}`}
          title="Do it with me"
          className="mt-1.5 shrink-0 rounded-lg p-1.5 text-kv-faint transition hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-kv-ink disabled:opacity-30 xl:opacity-0 xl:group-hover/row:opacity-100"
        >
          <Sparkles className="size-4" aria-hidden />
        </button>
      ) : null}
    </li>
  );
}

function StepText({ text, big = false }: { text: string; big?: boolean }) {
  const { title, detail } = planParts(text);
  return (
    <span className="block break-words">
      <span className={`block ${big ? "mt-0.5 text-[16px] font-semibold leading-[22px] text-kv-ink" : "text-[13.5px] font-medium leading-5"}`}>{title}</span>
      {detail ? <span className={`block text-kv-mut ${big ? "mt-1 text-[13.5px] leading-5" : "line-clamp-2 text-[12.5px] leading-[18px]"}`}>{detail}</span> : null}
    </span>
  );
}

const iconBtn =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-kv-mut transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink";
const solidBtn =
  "inline-flex h-9 items-center gap-1.5 rounded-full bg-[#FFD400] px-3.5 text-[13px] font-semibold text-[#151515] transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-40";
const quietBtn =
  "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-kv-body transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink disabled:opacity-40";

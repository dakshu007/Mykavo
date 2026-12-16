"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Copy, FileDown, Loader2, Pencil, Radar, RotateCcw, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { AskMarkdown, type ChecklistBinding } from "@/components/ask/ask-markdown";
import { KavoLoader } from "@/components/ask/kavo-loader";
import { KavoMark } from "@/components/ask/kavo-mark";
import { ProposalCard } from "@/components/ask/proposal-card";
import type { ProposalView } from "@/lib/ask/proposals";
import type { AnswerFeedback } from "@/lib/ask/local-store";
import { monitorHref } from "@/lib/ask/ui-sites";

/**
 * One turn of the Ask Kavo thread. A question can be edited while it is the
 * latest one; an answer shows the checks Kavo ran (live while it works),
 * then a row of actions: copy, thumbs, a printable report, and retry.
 */

export interface AskErrorView {
  code: string;
  message: string;
}

export interface AssistantView {
  role: "assistant";
  text: string;
  checks: string[];
  proposals?: ProposalView[];
  status?: string;
  error?: AskErrorView | null;
  feedback?: AnswerFeedback;
  stopped?: boolean;
}

export function UserMessage({ text, onEdit }: { text: string; onEdit?: () => void }) {
  return (
    <div className="ask-msg-in group my-6 flex flex-col items-end">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-[#151515] px-4 py-2.5 text-[15px] leading-6 text-white">
        {text}
      </div>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-[#6B6B60] transition hover:bg-[#151515]/5 hover:text-[#151515] focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
          aria-label="Edit your last question"
        >
          <Pencil className="size-3" aria-hidden /> Edit
        </button>
      ) : null}
    </div>
  );
}

export function AssistantMessage({
  message: m,
  streaming,
  thinking,
  isLast,
  onAsk,
  onRetry,
  onFeedback,
  onReport,
  checklist,
  watchSite,
  onHideWatch,
}: {
  message: AssistantView;
  /** Text is arriving right now. */
  streaming: boolean;
  /** Kavo is working on this answer (the mark animates). */
  thinking: boolean;
  isLast: boolean;
  onAsk: (question: string) => void;
  onRetry?: () => void;
  onFeedback: (value: AnswerFeedback | undefined) => void;
  onReport: () => void;
  /** Ticks for task lists in this answer; omitted while it is still arriving. */
  checklist?: ChecklistBinding;
  /** The site this conversation is about, offered for monitoring under the latest answer. */
  watchSite?: string | null;
  onHideWatch?: () => void;
}) {
  const working = Boolean(m.status);
  const finished = !thinking && !working;
  return (
    <div className="ask-msg-in my-6 flex gap-3">
      {thinking ? <KavoLoader size={28} className="mt-1" /> : <KavoMark size={28} className="mt-1" />}
      <div className="min-w-0 flex-1">
        {/* Before the first words: the live timeline. Once text arrives: chips, and the step at the bottom. */}
        {working && !m.text ? <CheckTimeline checks={m.checks} status={m.status!} /> : <CheckChips checks={m.checks} />}
        {m.text ? <AskMarkdown text={m.text} streaming={streaming} checklist={finished ? checklist : undefined} /> : null}
        {m.proposals?.map((p) => (
          <ProposalCard key={p.id} initial={p} onAsk={onAsk} />
        ))}
        {working && m.text ? (
          <p className="mt-2 flex items-center gap-2 text-[13.5px] text-[#6B6B60]" aria-live="polite">
            <KavoLoader size={18} /> {m.status}...
          </p>
        ) : null}
        {m.stopped ? <p className="mt-2 text-[13px] italic text-[#6B6B60]">You stopped this answer.</p> : null}
        {m.error ? <ErrorCard error={m.error} /> : null}
        {finished && (m.text || m.stopped || m.error) ? (
          <ActionRow message={m} isLast={isLast} onRetry={onRetry} onFeedback={onFeedback} onReport={onReport} />
        ) : null}
        {isLast && finished && !m.error && !m.stopped && m.text ? <FollowUps onPick={onAsk} /> : null}
        {isLast && finished && !m.error && m.text && watchSite ? <WatchSite site={watchSite} onHide={onHideWatch} /> : null}
      </div>
    </div>
  );
}

/** Live: each check Kavo ran, ticked off, with the current step spinning. */
function CheckTimeline({ checks, status }: { checks: string[]; status: string }) {
  const statusIsCheck = checks.includes(status);
  return (
    <div className="mb-3 rounded-xl border border-[#151515]/10 bg-white px-3.5 py-2.5" aria-live="polite">
      <p className="mb-1.5 flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#6B6B60]">
        <KavoLoader size={20} />
        {checks.length > 0 ? "Kavo is checking..." : "Kavo is on it..."}
      </p>
      <ol className="space-y-1">
        {checks.map((c) => {
          const live = c === status;
          return (
            <li key={c} className="ask-step flex items-start gap-2 text-[13px] leading-5 text-[#3D3D36]">
              {live ? (
                <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-[#151515] motion-reduce:animate-none" aria-hidden />
              ) : (
                <Check className="mt-0.5 size-3.5 shrink-0 text-[#12B76A]" aria-hidden />
              )}
              <span className={`min-w-0 break-words ${live ? "font-medium text-[#151515]" : ""}`}>
                {c}
                {live ? "..." : ""}
                <span className="sr-only">{live ? " (in progress)" : " (done)"}</span>
              </span>
            </li>
          );
        })}
        {!statusIsCheck ? (
          <li className="ask-step flex items-start gap-2 text-[13px] font-medium leading-5 text-[#151515]">
            <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
            <span className="min-w-0 break-words">{status}...</span>
          </li>
        ) : null}
      </ol>
    </div>
  );
}

/** Settled: the checks as small chips, the evidence behind the answer. */
function CheckChips({ checks }: { checks: string[] }) {
  if (checks.length === 0) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Checks Kavo ran">
      {checks.map((c) => (
        <li
          key={c}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#151515]/10 bg-white px-2.5 py-0.5 text-[12px] text-[#6B6B60]"
        >
          <Check className="size-3 shrink-0 text-[#12B76A]" aria-hidden /> <span className="truncate">{c}</span>
        </li>
      ))}
    </ul>
  );
}

const actionBtn =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-[#6B6B60] transition hover:bg-[#151515]/5 hover:text-[#151515] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515]";

function ActionRow({
  message: m,
  isLast,
  onRetry,
  onFeedback,
  onReport,
}: {
  message: AssistantView;
  isLast: boolean;
  onRetry?: () => void;
  onFeedback: (value: AnswerFeedback | undefined) => void;
  onReport: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2">
      <div className="-ml-2 flex flex-wrap items-center gap-0.5" role="group" aria-label="Answer actions">
        {m.text ? (
          <button
            type="button"
            className={actionBtn}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(m.text);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              } catch {
                // clipboard blocked: the answer is selectable anyway
              }
            }}
          >
            {copied ? <Check className="size-3.5 text-[#12B76A]" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
            <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
          </button>
        ) : null}
        {m.text ? (
          <>
            <button
              type="button"
              className={`${actionBtn} ${m.feedback === "up" ? "bg-[#E6F6EC] text-[#0E7A45] hover:bg-[#E6F6EC] hover:text-[#0E7A45]" : ""}`}
              aria-pressed={m.feedback === "up"}
              aria-label="Good answer"
              title="Good answer"
              onClick={() => onFeedback(m.feedback === "up" ? undefined : "up")}
            >
              <ThumbsUp className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              className={`${actionBtn} ${m.feedback === "down" ? "bg-[#FFF1F0] text-[#B42318] hover:bg-[#FFF1F0] hover:text-[#B42318]" : ""}`}
              aria-pressed={m.feedback === "down"}
              aria-label="Not helpful"
              title="Not helpful"
              onClick={() => onFeedback(m.feedback === "down" ? undefined : "down")}
            >
              <ThumbsDown className="size-3.5" aria-hidden />
            </button>
            <button type="button" className={actionBtn} onClick={onReport} title="Print or save as PDF" data-tour="report">
              <FileDown className="size-3.5" aria-hidden /> Report
            </button>
          </>
        ) : null}
        {isLast && onRetry ? (
          <button type="button" className={actionBtn} onClick={onRetry} title="Ask the same question again">
            <RotateCcw className="size-3.5" aria-hidden /> Retry
          </button>
        ) : null}
      </div>
      {m.feedback === "down" && isLast ? (
        <p className="mt-1 text-[12px] text-[#6B6B60]">Thanks. Tell Kavo what was off in your next message and it will try again.</p>
      ) : null}
    </div>
  );
}

/** One-click next steps under Kavo's latest answer. */
const FOLLOW_UPS = [
  {
    label: "Check my fix",
    question: "I've applied the fixes. Check the page again now and tell me which issues are fixed and which still need work.",
  },
  {
    label: "Explain it for my client",
    question:
      "Rewrite your findings as a short, friendly note I can send to my client: no jargon, what was wrong, why it matters for their business, and what we're doing about it.",
  },
  {
    label: "What should I fix first?",
    question: "Give me a prioritised to-do list from this conversation: the single most important fix first, with how long each will take.",
  },
];

/** A quiet nudge to keep watching the site this conversation was about. */
function WatchSite({ site, onHide }: { site: string; onHide?: () => void }) {
  return (
    <aside
      aria-label={`Monitor ${site}`}
      className="ask-msg-in mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-dashed border-[#151515]/25 bg-white/70 px-3.5 py-3"
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#151515] bg-[#FFD400]">
        <Radar className="size-4" aria-hidden />
      </span>
      <p className="min-w-0 flex-1 basis-56 text-[13px] leading-5 text-[#3D3D36]">
        <span className="font-semibold text-[#151515]">Monitor {site} with MyKavo.</span> Get an alert when its tags, redirects, scripts or
        pages change.
      </p>
      <span className="flex items-center gap-1">
        <Link
          href={monitorHref(site)}
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#151515] px-3 py-1.5 text-[12.5px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
        >
          Start monitoring <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        {onHide ? (
          <button
            type="button"
            onClick={onHide}
            className="rounded-md p-1.5 text-[#9C9E93] hover:bg-[#151515]/5 hover:text-[#151515] focus-visible:outline-2 focus-visible:outline-[#151515]"
            aria-label={`Don't suggest monitoring ${site} again`}
            title="Don't suggest this again"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </span>
    </aside>
  );
}

function FollowUps({ onPick }: { onPick: (question: string) => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {FOLLOW_UPS.map((f) => (
        <button
          key={f.label}
          type="button"
          onClick={() => onPick(f.question)}
          className="rounded-full border border-[#151515]/15 bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#3D3D36] transition hover:border-[#151515]/40 hover:text-[#151515]"
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

export function ErrorCard({ error }: { error: AskErrorView }) {
  const upgrade = error.code === "quota" || error.code === "model_locked";
  return (
    <div
      className={`mt-3 rounded-xl border px-4 py-3 text-[14px] ${upgrade ? "border-[#151515] bg-[#FFF8D6]" : "border-[#F04438]/30 bg-[#FFF1F0] text-[#7A271A]"}`}
      role="alert"
    >
      <p>{error.message}</p>
      {upgrade ? (
        <Link
          href="/pricing"
          prefetch={false}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#151515] px-4 py-1.5 text-[13px] font-semibold text-[#FFD400]"
        >
          See plans
        </Link>
      ) : null}
    </div>
  );
}

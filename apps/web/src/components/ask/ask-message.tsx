"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  FileDown,
  Loader2,
  Pencil,
  Radar,
  RotateCcw,
  ShieldCheck,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  X,
} from "lucide-react";
import type { ChecklistBinding } from "@/components/ask/ask-markdown";
import { KavoLoader } from "@/components/ask/kavo-loader";
import { KavoMark } from "@/components/ask/kavo-mark";
import type { ProposalView } from "@/lib/ask/proposals";
import type { AnswerFeedback } from "@/lib/ask/local-store";
import type { CalloutKind } from "@/lib/ask/ui-callouts";
import { followUpsFor, readFindings, speechChunks } from "@/lib/ask/ui-findings";
import { monitorHref } from "@/lib/ask/ui-sites";

// Neither is needed until there is an answer to show, so the first screen
// does not carry them. ask-app starts loading the first one while the person
// types (preloadAnswer).
const AskMarkdown = dynamic(() => import("@/components/ask/ask-markdown").then((m) => m.AskMarkdown));
const ProposalCard = dynamic(() => import("@/components/ask/proposal-card").then((m) => m.ProposalCard));

export function preloadAnswer(): void {
  void import("@/components/ask/ask-markdown");
}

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
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-kv-solid px-4 py-2.5 text-[15px] leading-6 text-white">
        {text}
      </div>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium text-kv-mut transition hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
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
  const body = useRef<HTMLDivElement>(null);
  return (
    <div className="ask-msg-in my-6 flex gap-3">
      {thinking ? <KavoLoader size={28} className="mt-1" /> : <KavoMark size={28} className="mt-1" />}
      <div className="min-w-0 flex-1">
        {/* Before the first words: the live timeline. Once text arrives: chips, and the step at the bottom. */}
        {working && !m.text ? <CheckTimeline checks={m.checks} status={m.status!} /> : <Evidence checks={m.checks} />}
        {finished && m.text ? <FindingsStrip text={m.text} body={body} /> : null}
        {m.text ? (
          <div ref={body}>
            <AskMarkdown text={m.text} streaming={streaming} checklist={finished ? checklist : undefined} onVerify={isLast && finished ? onAsk : undefined} />
          </div>
        ) : null}
        {m.proposals?.map((p) => (
          <ProposalCard key={p.id} initial={p} onAsk={onAsk} />
        ))}
        {working && m.text ? (
          <p className="mt-2 flex items-center gap-2 text-[13.5px] text-kv-mut" aria-live="polite">
            <KavoLoader size={18} /> {m.status}...
          </p>
        ) : null}
        {m.stopped ? <p className="mt-2 text-[13px] italic text-kv-mut">You stopped this answer.</p> : null}
        {m.error ? <ErrorCard error={m.error} /> : null}
        {finished && (m.text || m.stopped || m.error) ? (
          <ActionRow message={m} isLast={isLast} onRetry={onRetry} onFeedback={onFeedback} onReport={onReport} />
        ) : null}
        {isLast && finished && !m.error && !m.stopped && m.text ? <FollowUps message={m} onPick={onAsk} /> : null}
        {isLast && finished && !m.error && m.text && watchSite ? <WatchSite site={watchSite} onHide={onHideWatch} /> : null}
      </div>
    </div>
  );
}

/** Live: each check Kavo ran, ticked off, with the current step spinning. */
function CheckTimeline({ checks, status }: { checks: string[]; status: string }) {
  const statusIsCheck = checks.includes(status);
  return (
    <div className="mb-3 rounded-xl border border-kv-ink/10 bg-kv-card px-3.5 py-2.5" aria-live="polite">
      <p className="mb-1.5 flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-kv-mut">
        <KavoLoader size={20} />
        {checks.length > 0 ? "Kavo is checking..." : "Kavo is on it..."}
      </p>
      <ol className="space-y-1">
        {checks.map((c) => {
          const live = c === status;
          return (
            <li key={c} className="ask-step flex items-start gap-2 text-[13px] leading-5 text-kv-body">
              {live ? (
                <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin text-kv-ink motion-reduce:animate-none" aria-hidden />
              ) : (
                <Check className="mt-0.5 size-3.5 shrink-0 text-[#12B76A]" aria-hidden />
              )}
              <span className={`min-w-0 break-words ${live ? "font-medium text-kv-ink" : ""}`}>
                {c}
                {live ? "..." : ""}
                <span className="sr-only">{live ? " (in progress)" : " (done)"}</span>
              </span>
            </li>
          );
        })}
        {!statusIsCheck ? (
          <li className="ask-step flex items-start gap-2 text-[13px] font-medium leading-5 text-kv-ink">
            <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
            <span className="min-w-0 break-words">{status}...</span>
          </li>
        ) : null}
      </ol>
    </div>
  );
}

/** Settled: what the answer is based on, folded into one line. */
function Evidence({ checks }: { checks: string[] }) {
  if (checks.length === 0) return null;
  return (
    <details className="group mb-3">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-kv-ink/12 bg-kv-card px-2.5 py-1 text-[12.5px] font-medium text-kv-mut transition hover:border-kv-ink/40 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink [&::-webkit-details-marker]:hidden">
        <ShieldCheck className="size-3.5 text-[#12B76A]" aria-hidden />
        Based on {checks.length} live {checks.length === 1 ? "check" : "checks"}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <ul className="mt-2 space-y-1 border-l-2 border-[#12B76A]/50 pl-3">
        {checks.map((c) => (
          <li key={c} className="break-words text-[13px] leading-5 text-kv-body">
            {c}
          </li>
        ))}
      </ul>
    </details>
  );
}

const FINDING: Record<CalloutKind, { one: string; many: string; style: string }> = {
  critical: { one: "critical", many: "critical", style: "bg-kv-red-bg text-kv-red hover:ring-kv-red" },
  warning: { one: "warning", many: "warnings", style: "bg-kv-amber-bg text-kv-amber hover:ring-kv-amber" },
  tip: { one: "tip", many: "tips", style: "bg-kv-blue-bg text-kv-blue hover:ring-kv-blue" },
  ok: { one: "looks good", many: "look good", style: "bg-kv-green-bg text-kv-green hover:ring-kv-green" },
};

/** The answer at a glance: how many findings of each kind. Pressing one walks through them. */
function FindingsStrip({ text, body }: { text: string; body: React.RefObject<HTMLDivElement | null> }) {
  const at = useRef<Partial<Record<CalloutKind, number>>>({});
  const { counts, total } = readFindings(text);
  if (total < 2) return null;
  const jump = (kind: CalloutKind) => {
    const found = body.current?.querySelectorAll<HTMLElement>(`[data-finding="${kind}"]`);
    if (!found?.length) return;
    const n = (at.current[kind] ?? -1) + 1;
    at.current[kind] = n;
    const el = found[n % found.length];
    el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el.classList.remove("ask-flash");
    void el.offsetWidth; // restart the highlight when the same one is pressed again
    el.classList.add("ask-flash");
  };
  return (
    <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Findings in this answer">
      {(Object.keys(FINDING) as CalloutKind[])
        .filter((k) => counts[k] > 0)
        .map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => jump(k)}
            className={`rounded-lg px-2.5 py-1 text-[12.5px] font-semibold ring-1 ring-transparent transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink ${FINDING[k].style}`}
          >
            {counts[k]} {counts[k] === 1 ? FINDING[k].one : FINDING[k].many}
          </button>
        ))}
    </div>
  );
}

/** Reads an answer aloud with the browser's own voices: free, private and offline. */
function ListenButton({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);
  const mine = useRef(false);

  // Leaving the answer stops the voice.
  useEffect(
    () => () => {
      if (mine.current) window.speechSynthesis?.cancel();
    },
    [],
  );

  return (
    <button
      type="button"
      className={actionBtn}
      aria-pressed={speaking}
      title={speaking ? "Stop reading" : "Read this answer aloud"}
      onClick={() => {
        const synth = window.speechSynthesis;
        if (!synth) return;
        synth.cancel();
        if (speaking) {
          mine.current = false;
          setSpeaking(false);
          return;
        }
        const chunks = speechChunks(text);
        const finish = () => {
          mine.current = false;
          setSpeaking(false);
        };
        chunks.forEach((chunk, i) => {
          const u = new SpeechSynthesisUtterance(chunk);
          u.lang = document.documentElement.lang || "en";
          u.onerror = finish;
          if (i === chunks.length - 1) u.onend = finish;
          synth.speak(u);
        });
        mine.current = chunks.length > 0;
        setSpeaking(chunks.length > 0);
      }}
    >
      {speaking ? <Square className="size-3 fill-current" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}
      {speaking ? "Stop" : "Listen"}
    </button>
  );
}

const actionBtn =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-kv-mut transition hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink";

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
              className={`${actionBtn} ${m.feedback === "up" ? "bg-kv-green-bg text-kv-green hover:bg-kv-green-bg hover:text-kv-green" : ""}`}
              aria-pressed={m.feedback === "up"}
              aria-label="Good answer"
              title="Good answer"
              onClick={() => onFeedback(m.feedback === "up" ? undefined : "up")}
            >
              <ThumbsUp className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              className={`${actionBtn} ${m.feedback === "down" ? "bg-kv-red-bg text-kv-red hover:bg-kv-red-bg hover:text-kv-red" : ""}`}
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
            <ListenButton text={m.text} />
          </>
        ) : null}
        {isLast && onRetry ? (
          <button type="button" className={actionBtn} onClick={onRetry} title="Ask the same question again">
            <RotateCcw className="size-3.5" aria-hidden /> Retry
          </button>
        ) : null}
      </div>
      {m.feedback === "down" && isLast ? (
        <p className="mt-1 text-[12px] text-kv-mut">Thanks. Tell Kavo what was off in your next message and it will try again.</p>
      ) : null}
    </div>
  );
}

/** A quiet nudge to keep watching the site this conversation was about. */
function WatchSite({ site, onHide }: { site: string; onHide?: () => void }) {
  return (
    <aside
      aria-label={`Monitor ${site}`}
      className="ask-msg-in mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-dashed border-kv-ink/25 bg-kv-card/70 px-3.5 py-3"
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-kv-ink bg-[#FFD400]">
        <Radar className="size-4" aria-hidden />
      </span>
      <p className="min-w-0 flex-1 basis-56 text-[13px] leading-5 text-kv-body">
        <span className="font-semibold text-kv-ink">Monitor {site} with MyKavo.</span> Get an alert when its tags, redirects, scripts or
        pages change.
      </p>
      <span className="flex items-center gap-1">
        <Link
          href={monitorHref(site)}
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-lg bg-kv-solid px-3 py-1.5 text-[12.5px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
        >
          Start monitoring <ArrowRight className="size-3.5" aria-hidden />
        </Link>
        {onHide ? (
          <button
            type="button"
            onClick={onHide}
            className="rounded-md p-1.5 text-kv-faint hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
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

/** One-click next steps, chosen from what this answer contains. */
function FollowUps({ message, onPick }: { message: AssistantView; onPick: (question: string) => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Ask next">
      {followUpsFor(message).map((f) => (
        <button
          key={f.label}
          type="button"
          onClick={() => onPick(f.question)}
          className="group inline-flex items-center gap-1.5 rounded-full border border-kv-ink/20 bg-kv-card px-3 py-1.5 text-[13px] font-medium transition hover:border-kv-ink hover:bg-kv-pale focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
        >
          {f.label}
          <ArrowRight className="size-3 text-kv-faint group-hover:text-kv-ink" aria-hidden />
        </button>
      ))}
    </div>
  );
}

export function ErrorCard({ error }: { error: AskErrorView }) {
  const upgrade = error.code === "quota" || error.code === "model_locked";
  return (
    <div
      className={`mt-3 rounded-xl border px-4 py-3 text-[14px] ${upgrade ? "border-kv-ink bg-kv-pale2" : "border-[#F04438]/30 bg-kv-red-bg text-kv-red"}`}
      role="alert"
    >
      <p>{error.message}</p>
      {upgrade ? (
        <Link
          href="/pricing"
          prefetch={false}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-kv-solid px-4 py-1.5 text-[13px] font-semibold text-[#FFD400]"
        >
          See plans
        </Link>
      ) : null}
    </div>
  );
}

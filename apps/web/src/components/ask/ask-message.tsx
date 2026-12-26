"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  FileDown,
  AlignLeft,
  Code,
  ListOrdered,
  Mail,
  MessageCircle,
  Pencil,
  Radar,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  WandSparkles,
  X,
} from "lucide-react";
import type { ChecklistBinding } from "@/components/ask/ask-markdown";
import { ActionsMenu } from "@/components/ask/ask-menu";
import { MessageImages } from "@/components/ask/ask-images";
import { KavoLoader } from "@/components/ask/kavo-loader";
import { PixelIcon } from "@/components/ask/pixel-icon";
import { useSmoothText } from "@/components/ask/use-smooth-text";
import { mainUrl } from "@/lib/ask/host";
import { creditsUsed } from "@/lib/ask/ui-credits";
import type { ImageRef, SentImage } from "@/lib/ask/images";
import type { ProposalView } from "@/lib/ask/proposals";
import type { AnswerFeedback } from "@/lib/ask/local-store";
import type { CalloutKind } from "@/lib/ask/ui-callouts";
import { followUpsFor, readFindings, REWRITES } from "@/lib/ask/ui-findings";
import { monitorHref } from "@/lib/ask/ui-sites";

// Neither is needed until there is an answer to show, so the first screen
// does not carry them. ask-app starts loading the first one while the person
// types (preloadAnswer).
const AskMarkdown = dynamic(() => import("@/components/ask/ask-markdown").then((m) => m.AskMarkdown));
const BlogPostCard = dynamic(() => import("@/components/ask/blog-post-card").then((m) => m.BlogPostCard));
const CustomerCheckCard = dynamic(() => import("@/components/ask/customer-check-card").then((m) => m.CustomerCheckCard));
const ListenPlayer = dynamic(() => import("@/components/ask/listen-player").then((m) => m.ListenPlayer), { ssr: false });
const ProposalCard = dynamic(() => import("@/components/ask/proposal-card").then((m) => m.ProposalCard));

export function preloadAnswer(): void {
  void import("@/components/ask/ask-markdown");
}

/**
 * One turn of the Ask Kavo thread. While Kavo works, a single line at the end
 * says what it is doing and for how long; the words above it flow in steadily
 * and nothing else moves. Once the answer is complete, its findings and
 * actions appear underneath, never above what is being read.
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
  /** What Kavo says it found so far, while it is still checking. Never saved. */
  note?: string;
  error?: AskErrorView | null;
  feedback?: AnswerFeedback;
  stopped?: boolean;
  /** AI credits this answer used. */
  credits?: number;
}

export function UserMessage({
  text,
  images,
  loadImages,
  onEdit,
}: {
  text: string;
  images?: readonly ImageRef[];
  /** Finds a question's pictures on this device. */
  loadImages: (refs: readonly ImageRef[]) => Promise<SentImage[]>;
  onEdit?: () => void;
}) {
  return (
    <div className="ask-msg-in group mb-6 mt-10 flex flex-col items-end first:mt-0">
      {images?.length ? <MessageImages refs={images} load={loadImages} /> : null}
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[20px] bg-kv-ink/6 px-4 py-2.5 text-[15px] leading-6 text-kv-ink">
        {text}
      </div>
      {onEdit ? (
        <button
          type="button"
          onClick={onEdit}
          className="mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-kv-mut transition hover:text-kv-ink focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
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
  thinking,
  isLast,
  onAsk,
  onRetry,
  onCarryOn,
  onFeedback,
  onReport,
  checklist,
  watchSite,
  onHideWatch,
  docked = false,
}: {
  message: AssistantView;
  /** Kavo is still working on this answer. */
  thinking: boolean;
  isLast: boolean;
  onAsk: (question: string) => void;
  onRetry?: () => void;
  /** Finish an answer that failed part way, from its saved checks. */
  onCarryOn?: () => void;
  onFeedback: (value: AnswerFeedback | undefined) => void;
  onReport: () => void;
  /** Ticks for task lists in this answer; omitted while it is still arriving. */
  checklist?: ChecklistBinding;
  /** The site this conversation is about, offered for monitoring under the latest answer. */
  watchSite?: string | null;
  onHideWatch?: () => void;
  /** Its fix list is open in the plan beside the chat. */
  docked?: boolean;
}) {
  const flow = useSmoothText(m.text, thinking);
  // Once a newer question follows, this answer is simply there in full.
  const shown = isLast ? flow.shown : m.text;
  const finished = !thinking && (flow.caughtUp || !isLast);
  const body = useRef<HTMLDivElement>(null);
  return (
    <div className="ask-msg-in mb-10">
      {m.checks.length > 0 ? <Checks checks={m.checks} live={thinking && !shown ? (m.status ?? "") : null} /> : null}
      {shown ? (
        <div ref={body}>
          <AskMarkdown
            text={shown}
            streaming={!finished}
            checklist={finished ? checklist : undefined}
            onVerify={isLast && finished ? onAsk : undefined}
            onHelp={isLast && finished ? onAsk : undefined}
            docked={docked && finished}
          />
        </div>
      ) : null}
      {finished
        ? m.proposals?.map((p) =>
            p.kind === "blog_post" ? (
              <BlogPostCard key={p.id} initial={p} />
            ) : p.kind === "customer_check" ? (
              <CustomerCheckCard key={p.id} initial={p} />
            ) : (
              <ProposalCard key={p.id} initial={p} onAsk={onAsk} />
            ),
          )
        : null}
      {!finished ? <Working status={thinking ? (m.status ?? "Writing the answer") : "Writing the answer"} note={thinking ? m.note : undefined} /> : null}
      {finished && m.stopped ? <p className="mt-2 text-[13px] text-kv-mut">You stopped this answer.</p> : null}
      {finished && m.error ? <ErrorCard error={m.error} onCarryOn={onCarryOn} /> : null}
      {finished && (m.text || m.stopped || m.error) ? (
        <div className="ask-msg-in">
          {m.text ? <FindingsStrip text={m.text} body={body} /> : null}
          <ActionRow message={m} isLast={isLast} onRetry={onRetry} onFeedback={onFeedback} onReport={onReport} onAsk={onAsk} />
          {isLast && !m.error && !m.stopped && m.text ? <FollowUps message={m} onPick={onAsk} /> : null}
          {isLast && !m.error && m.text && watchSite ? <WatchSite site={watchSite} onHide={onHideWatch} /> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The one thing that moves while Kavo works: what it is doing, for how long, and how to stop it. */
function Working({ status, note }: { status: string; note?: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const from = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="mt-3">
    {note ? (
      <p key={note} className="ask-step mb-2.5 break-words text-[15px] leading-6 text-kv-body">
        {note}
      </p>
    ) : null}
    <div className="flex items-center gap-2.5 text-[14px] leading-6">
      <KavoLoader size={24} />
      <span className="ask-shimmer min-w-0 truncate" role="status">
        {status}
      </span>
      <span className="shrink-0 text-[13px] tabular-nums text-kv-faint" aria-hidden>
        {seconds >= 3 ? (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`) : ""}
        <span className="hidden md:inline">{seconds >= 3 ? " · Esc to stop" : ""}</span>
      </span>
    </div>
    </div>
  );
}

/**
 * What the answer is based on. While nothing is written yet the checks list
 * themselves as they finish; after that they fold into one quiet line.
 */
function Checks({ checks, live }: { checks: string[]; live: string | null }) {
  const rows = (
    <ul className="space-y-1 border-l border-kv-ink/12 pl-3.5">
      {checks
        .filter((c) => c !== live)
        .map((c) => (
          <li key={c} className="ask-step break-words text-[13.5px] leading-6 text-kv-mut">
            {c}
          </li>
        ))}
    </ul>
  );
  if (live !== null) return checks.some((c) => c !== live) ? <div className="mb-1">{rows}</div> : null;
  return (
    <details className="group mb-3">
      <summary className="-ml-1 inline-flex cursor-pointer list-none items-center gap-1 rounded-md px-1 text-[13.5px] leading-6 text-kv-mut transition-colors hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink [&::-webkit-details-marker]:hidden">
        Ran {checks.length} live {checks.length === 1 ? "check" : "checks"}
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
      </summary>
      <div className="mt-1.5">{rows}</div>
    </details>
  );
}

const FINDING: Record<CalloutKind, { one: string; many: string }> = {
  critical: { one: "critical", many: "critical" },
  warning: { one: "to look at", many: "to look at" },
  tip: { one: "good to know", many: "good to know" },
  ok: { one: "looks good", many: "look good" },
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
    <div className="-ml-2 mb-1 mt-5 flex flex-wrap gap-x-1" role="group" aria-label="Findings in this answer">
      {(Object.keys(FINDING) as CalloutKind[])
        .filter((k) => counts[k] > 0)
        .map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => jump(k)}
            className="inline-flex h-8 items-center gap-2 rounded-lg px-2 text-[13px] text-kv-body transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            <PixelIcon kind={k} size={18} />
            {counts[k]} {counts[k] === 1 ? FINDING[k].one : FINDING[k].many}
          </button>
        ))}
    </div>
  );
}

const REWRITE_ICONS = [AlignLeft, MessageCircle, Code, ListOrdered, Mail];

const actionBtn =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-kv-mut transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink";

function ActionRow({
  message: m,
  isLast,
  onRetry,
  onFeedback,
  onReport,
  onAsk,
}: {
  message: AssistantView;
  isLast: boolean;
  onAsk: (question: string) => void;
  onRetry?: () => void;
  onFeedback: (value: AnswerFeedback | undefined) => void;
  onReport: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [listening, setListening] = useState(false);
  return (
    <div className="mt-3">
      <div className="-ml-2 flex flex-wrap items-center gap-0.5" role="group" aria-label="Answer actions">
        {m.text ? (
          <button
            type="button"
            className={actionBtn}
            aria-label={copied ? "Copied" : "Copy this answer"}
            title={copied ? "Copied" : "Copy"}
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
            {copied ? <Check className="size-4 text-[#12B76A]" aria-hidden /> : <Copy className="size-4" aria-hidden />}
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
              <ThumbsUp className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className={`${actionBtn} ${m.feedback === "down" ? "bg-kv-red-bg text-kv-red hover:bg-kv-red-bg hover:text-kv-red" : ""}`}
              aria-pressed={m.feedback === "down"}
              aria-label="Not helpful"
              title="Not helpful"
              onClick={() => onFeedback(m.feedback === "down" ? undefined : "down")}
            >
              <ThumbsDown className="size-4" aria-hidden />
            </button>
            <button type="button" className={actionBtn} onClick={onReport} aria-label="Report: print or save as PDF" title="Report (print or save as PDF)" data-tour="report">
              <FileDown className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className={`${actionBtn} ${listening ? "bg-kv-ink/6 text-kv-ink" : ""}`}
              aria-pressed={listening}
              aria-label={listening ? "Stop reading" : "Read this answer aloud"}
              title={listening ? "Stop reading" : "Read this answer aloud"}
              onClick={() => setListening((on) => !on && "speechSynthesis" in window)}
            >
              <Volume2 className="size-4" aria-hidden />
            </button>
            {isLast && !m.error ? (
              <ActionsMenu
                label="Change this answer"
                icon={WandSparkles}
                align="left"
                buttonClassName="!size-8"
                actions={REWRITES.map((r, i) => ({ label: r.label, icon: REWRITE_ICONS[i]!, onSelect: () => onAsk(r.question) }))}
              />
            ) : null}
          </>
        ) : null}
        {isLast && onRetry ? (
          <button type="button" className={actionBtn} onClick={onRetry} aria-label="Try again" title="Try again">
            <RotateCcw className="size-4" aria-hidden />
          </button>
        ) : null}
        {m.credits ? (
          <span className="whitespace-nowrap px-1.5 text-[12.5px] tabular-nums text-kv-mut" title="AI credits this answer used">
            {creditsUsed(m.credits)}
          </span>
        ) : null}
        {isLast ? <span className="basis-full pl-2 pt-1 text-[12px] sm:ml-auto sm:basis-auto sm:pl-3 sm:pt-0 sm:text-right leading-4 text-kv-faint">Kavo can make mistakes. Check before you apply.</span> : null}
      </div>
      {listening ? <ListenPlayer text={m.text} onClose={() => setListening(false)} /> : null}
      {m.feedback === "down" && isLast ? (
        <p className="mt-1 text-[12px] text-kv-mut">Thanks. Tell Kavo what was off in your next message and it will try again.</p>
      ) : null}
    </div>
  );
}

/** A quiet nudge to keep watching the site this conversation was about. */
function WatchSite({ site, onHide }: { site: string; onHide?: () => void }) {
  return (
    <aside aria-label={`Monitor ${site}`} className="mt-4 flex items-center gap-2 text-[13.5px] leading-6 text-kv-mut">
      <Radar className="size-4 shrink-0" aria-hidden />
      <a
        href={mainUrl(monitorHref(site))}
        className="min-w-0 truncate rounded-md hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
      >
        <span className="font-medium text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-4">Monitor {site}</span> and hear when it changes
      </a>
      {onHide ? (
        <button
          type="button"
          onClick={onHide}
          className="shrink-0 rounded-md p-1 text-kv-faint hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
          aria-label={`Don't suggest monitoring ${site} again`}
          title="Don't suggest this again"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
    </aside>
  );
}

/** One-click next steps, chosen from what this answer contains. */
function FollowUps({ message, onPick }: { message: AssistantView; onPick: (question: string) => void }) {
  return (
    <div className="mt-5 divide-y divide-kv-ink/8 border-y border-kv-ink/8" role="group" aria-label="Ask next">
      {followUpsFor(message).map((f) => (
        <button
          key={f.label}
          type="button"
          onClick={() => onPick(f.question)}
          className="group flex w-full items-center gap-3 py-2.5 text-left text-[14.5px] text-kv-body transition-colors hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
        >
          <span className="min-w-0 flex-1">{f.label}</span>
          <ArrowRight className="size-4 shrink-0 text-kv-faint transition-transform group-hover:translate-x-0.5 group-hover:text-kv-ink motion-reduce:transition-none" aria-hidden />
        </button>
      ))}
    </div>
  );
}

export function ErrorCard({ error, onCarryOn }: { error: AskErrorView; onCarryOn?: () => void }) {
  const upgrade = error.code === "quota" || error.code === "model_locked";
  return (
    <div
      className={`mt-3 rounded-2xl px-4 py-3 text-[14px] leading-6 ${upgrade ? "bg-kv-pale2" : "bg-kv-red-bg text-kv-red"}`}
      role="alert"
    >
      <p>{error.message}</p>
      {upgrade ? (
        <a
          href={mainUrl("/pricing")}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-kv-solid px-4 py-1.5 text-[13px] font-semibold text-[#FFD400]"
        >
          See plans
        </a>
      ) : null}
      {onCarryOn && error.code === "failed" ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={onCarryOn}
            className="rounded-full bg-kv-solid px-4 py-1.5 text-[13px] font-semibold text-[#FFD400] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
          >
            Carry on
          </button>
          <span className="text-[13px] text-kv-mut">Uses credits only for what is left to do</span>
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, Check, CircleHelp, ExternalLink, Eye, Loader2, Lock, RotateCw, X } from "lucide-react";
import { KavoLoader } from "@/components/ask/kavo-loader";
import { mainUrl } from "@/lib/ask/host";
import type { CustomerCheckView } from "@/lib/ask/customer-check-view";
import type { ProposalView } from "@/lib/ask/proposals";

/**
 * "Check what customers see": the result of opening a page the way a new
 * visitor does. Three outcomes with their own word, icon and colour, so none
 * relies on colour alone: pass, fail, and could not check, which is neither.
 */

type Verdict = NonNullable<CustomerCheckView["overall"]>;
type Action = "check" | "watch";

const POLL_MS = 2_000;

const VERDICT: Record<Verdict, { word: string; icon: typeof Check; tone: string }> = {
  pass: { word: "Pass", icon: Check, tone: "bg-kv-green-bg text-kv-green" },
  fail: { word: "Fail", icon: X, tone: "bg-kv-red-bg text-kv-red" },
  unknown: { word: "Could not check", icon: CircleHelp, tone: "bg-kv-amber-bg text-kv-amber" },
};

function headline(results: NonNullable<CustomerCheckView["results"]>, overall: Verdict): { title: string; note: string } {
  const count = (v: Verdict) => results.filter((r) => r.verdict === v).length;
  const one = results.length === 1;
  const unsure = count("unknown");
  if (overall === "pass") return { title: "Customers see the right thing", note: one ? "The check passed." : results.length === 2 ? "Both checks passed." : `All ${results.length} checks passed.` };
  if (overall === "fail") {
    const rest = unsure ? ` ${unsure} could not be checked.` : "";
    return { title: "Something is wrong on this page", note: `${one ? "The check failed." : `${count("fail")} of ${results.length} checks failed.`}${rest}` };
  }
  return { title: "Could not check", note: unsure === results.length ? "This is not a pass or a fail." : `${unsure} of ${results.length} could not be checked. The rest passed.` };
}

export function CustomerCheckCard({ initial }: { initial: ProposalView }) {
  const [view, setView] = useState(initial);
  const [working, setWorking] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [noShot, setNoShot] = useState<number | null>(null);
  const heading = useId();
  const confirm = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/ask/proposals/${encodeURIComponent(initial.id)}`, { cache: "no-store" });
      if (res.ok) setView(((await res.json()) as { proposal: ProposalView }).proposal);
    } catch {
      // offline: keep what we have
    }
  }, [initial.id]);

  // A restored card may be old: read where it stands once.
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  // The server ends a run that takes too long, so this always stops.
  const running = view.status === "checking";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, refresh]);

  useEffect(() => {
    if (asking) confirm.current?.focus();
  }, [asking]);

  async function act(action: Action) {
    setWorking(action);
    setError(null);
    try {
      const res = await fetch(`/api/ask/proposals/${encodeURIComponent(view.id)}/${action}`, { method: "POST" });
      const data = (await res.json()) as { proposal?: ProposalView; error?: string };
      if (res.ok && data.proposal) {
        setView(data.proposal);
        setAsking(false);
      } else {
        setError(data.error ?? "That didn't work. Please try again.");
        void refresh();
      }
    } catch {
      setError("Connection lost. Please try again.");
    } finally {
      setWorking(null);
    }
  }

  const c = view.check;
  if (!c) return null;
  const results = c.results;
  const overall = c.overall;
  const page = c.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const top = results && overall ? headline(results, overall) : null;
  const TopIcon = overall ? VERDICT[overall].icon : null;
  const locked = view.status === "locked";
  const canWatch = results !== null && c.watch.labels.length > 0 && !c.watch.saved;

  return (
    <section aria-labelledby={heading} className="my-4 overflow-hidden rounded-2xl border border-kv-ink/12 bg-kv-card shadow-[var(--kv-lift)]">
      <div className="flex items-start gap-3 px-4 pb-3.5 pt-3.5">
        <span
          aria-hidden
          className={`mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg ${overall ? VERDICT[overall].tone : "bg-kv-solid text-[#FFD400]"}`}
        >
          {TopIcon ? <TopIcon className="size-[18px]" strokeWidth={2.5} /> : locked ? <Lock className="size-4" /> : <Eye className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-[12.5px] leading-5 text-kv-mut">What customers see on {page}</p>
          {/* Read out when a run finishes. */}
          <div role="status">
            <h2 id={heading} className="text-[16px] font-semibold leading-6">
              {top ? top.title : locked ? "Part of Pro and Agency" : "Looking at the page"}
            </h2>
            <p className="text-[13.5px] leading-6 text-kv-body">
              {top ? top.note : locked ? "Kavo opens your page like a new visitor and checks the price, text and buttons." : "This usually takes 10 to 30 seconds."}
            </p>
          </div>
        </div>
      </div>

      {results ? (
        <ul className="border-t border-kv-ink/10">
          {results.map((r, i) => {
            const v = VERDICT[r.verdict];
            return (
              <li key={i} className="border-b border-kv-ink/8 px-4 py-3 last:border-b-0">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                  <p className="min-w-0 flex-1 basis-52 break-words text-[14px] font-semibold leading-6">{r.label}</p>
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold leading-5 ${v.tone}`}>
                    <v.icon className="size-3.5" strokeWidth={2.5} aria-hidden /> {v.word}
                  </span>
                </div>
                <dl className="mt-1.5 grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 text-[13px] leading-5">
                  <dt className="text-kv-mut">Expected</dt>
                  <dd className="min-w-0 break-words text-kv-body">{r.expected}</dd>
                  <dt className="text-kv-mut">{r.verdict === "unknown" ? "Why" : "Page shows"}</dt>
                  <dd className="min-w-0 break-words text-kv-text">{r.actual}</dd>
                </dl>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="space-y-2 border-t border-kv-ink/10 px-4 py-3">
          {c.labels.map((label, i) => (
            <li key={i} className="flex items-start gap-2 text-[13.5px] leading-6 text-kv-body">
              {running ? (
                <Loader2 className="mt-1 size-4 shrink-0 animate-spin text-kv-mut motion-reduce:animate-none" aria-hidden />
              ) : (
                <Lock className="mt-1 size-3.5 shrink-0 text-kv-mut" aria-hidden />
              )}
              <span className="min-w-0 break-words">{label}</span>
            </li>
          ))}
        </ul>
      )}

      {results && c.screenshot && noShot !== c.run ? (
        <div className="border-t border-kv-ink/10 px-4 py-3">
          <a
            href={`/api/ask/proposals/${encodeURIComponent(view.id)}/screenshot?run=${c.run}`}
            target="_blank"
            rel="noopener"
            className="group block overflow-hidden rounded-xl border border-kv-ink/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
          >
            {/* Served behind sign-in, so not through the image optimizer. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/ask/proposals/${encodeURIComponent(view.id)}/screenshot?run=${c.run}`}
              alt={`The top of ${page} as a new visitor saw it`}
              loading="lazy"
              className="block h-48 w-full bg-white object-cover object-top sm:h-72"
              onError={() => setNoShot(c.run)}
            />
            <span className="flex items-center justify-between gap-2 border-t border-kv-ink/12 bg-kv-side px-3 py-2 text-[12.5px] font-semibold text-kv-body group-hover:text-kv-ink">
              Open the full screenshot <ExternalLink className="size-3.5 shrink-0" aria-label="(opens in a new tab)" />
            </span>
          </a>
          <p className="mt-1.5 text-[12.5px] leading-5 text-kv-mut">
            {c.finalUrl ? `Forwarded to ${c.finalUrl}. ` : ""}
            {c.checkedAt ? `Taken ${new Date(c.checkedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}, on a desktop screen. ` : ""}Kept for about two days.
          </p>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mx-4 mb-3 mt-3 rounded-lg bg-kv-red-bg px-3 py-2 text-[13px] leading-5 text-kv-red">
          {error}
        </p>
      ) : null}

      {asking && canWatch ? (
        <div ref={confirm} tabIndex={-1} role="group" aria-label="Keep watching this" className="border-t border-kv-ink/10 bg-kv-pale2 px-4 py-3 outline-none">
          <p className="text-[14px] font-semibold leading-6">Watch {c.watch.labels.length === 1 ? "this" : "these"} on every scheduled scan?</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13.5px] leading-6 text-kv-body">
            {c.watch.labels.map((label, i) => (
              <li key={i} className="break-words">
                {label}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[13px] leading-5 text-kv-mut">
            You get your normal MyKavo alert when one changes or disappears.
            {c.watch.newPage ? " This also adds the page to the ones MyKavo monitors." : ""}
            {c.watch.notWatchable.length > 0 ? ` Not included, because it can't be watched: ${c.watch.notWatchable.join(", ")}.` : ""}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button type="button" disabled={working !== null} onClick={() => void act("watch")} className={solid}>
              {working === "watch" ? <Spinner /> : <Check className="size-3.5" aria-hidden />} Yes, keep watching
            </button>
            <button type="button" disabled={working !== null} onClick={() => setAsking(false)} className={plain}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-kv-ink/10 px-4 py-3">
        {!c.unlocked ? (
          <a href={mainUrl("/dashboard/billing")} className={solid}>
            Upgrade to use this <ArrowRight className="size-3.5" aria-hidden />
          </a>
        ) : running ? (
          <span className="flex items-center gap-2 text-[13px] text-kv-mut">
            <KavoLoader size={20} /> You can keep chatting. The result will appear here.
          </span>
        ) : (
          <>
            {canWatch && !asking ? (
              <button type="button" disabled={working !== null} onClick={() => setAsking(true)} className={solid}>
                <Eye className="size-3.5" aria-hidden /> Keep watching this
              </button>
            ) : null}
            <button type="button" disabled={working !== null} onClick={() => void act("check")} className={locked ? solid : outline}>
              {working === "check" ? <Spinner /> : <RotateCw className="size-3.5" aria-hidden />} {locked ? "Check now" : "Check again"}
            </button>
            <span className="text-[12.5px] leading-5 text-kv-mut">
              {c.credits ? `Used ${c.credits} AI credits. Checking again uses ${c.price}.` : results ? `No credits used for this check. Checking again uses ${c.price} when it gets an answer.` : `Uses ${c.price} AI credits.`}
            </span>
          </>
        )}
      </div>

      {c.watch.saved ? (
        <p role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-kv-ink/10 px-4 py-2.5 text-[13px] leading-5 text-kv-green">
          <Eye className="size-4 shrink-0" aria-hidden />
          <span className="font-semibold">
            MyKavo is watching {c.watch.saved.count === 1 ? "this" : `${c.watch.saved.count} things`} on every scheduled scan.
          </span>
          <a href={mainUrl(`/dashboard/websites/${encodeURIComponent(c.websiteId)}/pages/${encodeURIComponent(c.watch.saved.pageId)}`)} className="font-semibold text-kv-ink underline underline-offset-2">
            Manage
          </a>
        </p>
      ) : null}
    </section>
  );
}

function Spinner() {
  return <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />;
}

const base = "inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-50";
const solid = `${base} bg-kv-solid text-[#FFD400]`;
const outline = `${base} border border-kv-ink/25 text-kv-ink hover:border-kv-ink/50`;
const plain = `${base} text-kv-mut hover:text-kv-ink`;

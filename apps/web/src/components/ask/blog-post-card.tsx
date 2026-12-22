"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Check, Loader2, PenLine, X } from "lucide-react";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { mainUrl } from "@/lib/ask/host";
import type { ProposalView } from "@/lib/ask/proposals";

/**
 * A blog post Kavo planned. Approving it starts MyKavo's blog writer; the
 * card follows the writing and then opens the draft for editing. Nothing is
 * published, and nothing counts against the month until it is approved.
 */

const POLL_MS = 5_000;
/** Polling stops after this long; "Check again" takes over. */
const POLL_LIMIT_MS = 20 * 60_000;

export function BlogPostCard({ initial }: { initial: ProposalView }) {
  const [view, setView] = useState(initial);
  const [working, setWorking] = useState<"apply" | "dismiss" | null>(null);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [stale, setStale] = useState(false);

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

  const post = view.post;
  const writing = view.status === "applying" || (view.status === "applied" && !post?.postId);
  useEffect(() => {
    if (!writing || stale) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > POLL_LIMIT_MS) setStale(true);
      else void refresh();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [writing, stale, refresh]);

  async function act(action: "apply" | "dismiss") {
    setWorking(action);
    setError(null);
    try {
      const res = await fetch(`/api/ask/proposals/${encodeURIComponent(view.id)}/${action}`, { method: "POST" });
      const data = (await res.json()) as { proposal?: ProposalView; error?: string; code?: string };
      if (res.ok && data.proposal) {
        setStale(false);
        setView(data.proposal);
      } else {
        setError({ message: data.error ?? "That didn't work. Please try again.", code: data.code });
        void refresh();
      }
    } catch {
      setError({ message: "Connection lost. Please try again." });
    } finally {
      setWorking(null);
    }
  }

  if (!post) return null;
  const site = mainUrl(`/dashboard/keywords/${encodeURIComponent(post.websiteId)}`);
  const needsSetup = view.status === "pending" && (post.needsSetup || error?.code === "setup");
  const none = view.status === "pending" && post.left === 0;
  const progress = Math.min(100, Math.max(4, post.progress ?? 4));

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-kv-ink/12 bg-kv-card shadow-[var(--kv-lift)]">
      <div className="flex items-start gap-3 px-4 pb-3 pt-3.5">
        <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-kv-solid text-[#FFD400]">
          <PenLine className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] leading-5 text-kv-mut">Blog post for {view.target}</p>
          <p className="break-words text-[16px] font-semibold leading-6">{post.keyword}</p>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-6 text-kv-body">{view.summary}</p>
        </div>
      </div>

      {writing ? (
        <div className="border-t border-kv-ink/10 px-4 py-3">
          <div className="relative h-9" aria-hidden>
            <span className="absolute inset-x-0 bottom-0 h-1.5 rounded-full bg-kv-ink/10" />
            <span className="absolute bottom-0 left-0 h-1.5 rounded-full bg-[#FFD400] transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${progress}%` }} />
            <span className="absolute bottom-[5px] -translate-x-full transition-[left] duration-700 motion-reduce:transition-none" style={{ left: `max(28px, ${progress}%)` }}>
              <KavoPal scale={2} outlined busy />
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-3 text-[13px] text-kv-mut">
            <p role="status">{post.step ?? "Getting started"}. You can leave this page; the draft will be in Keywords.</p>
            {stale ? (
              <button type="button" onClick={() => setStale(false)} className="shrink-0 font-semibold text-kv-ink underline underline-offset-2">
                Check again
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {error || (view.status === "pending" && view.error) ? (
        <p role="alert" className="mx-4 mb-3 rounded-lg bg-kv-red-bg px-3 py-2 text-[13px] leading-5 text-kv-red">
          {error?.message ?? view.error}
        </p>
      ) : null}

      {!writing ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-kv-ink/10 px-4 py-3">
          {view.status === "pending" ? (
            <>
              {needsSetup ? (
                <a href={site} target="_blank" rel="noopener" className={solid}>
                  Confirm your business details <ArrowRight className="size-3.5" aria-hidden />
                </a>
              ) : none ? (
                <a href={mainUrl("/dashboard/billing")} className={solid}>
                  See plans with more posts <ArrowRight className="size-3.5" aria-hidden />
                </a>
              ) : (
                <button type="button" disabled={working !== null} onClick={() => void act("apply")} className={solid}>
                  {working === "apply" ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
                  Write this post
                </button>
              )}
              {needsSetup ? (
                <button type="button" onClick={() => void refresh().then(() => setError(null))} className={plain}>
                  I&apos;ve done it
                </button>
              ) : null}
              <button type="button" disabled={working !== null} onClick={() => void act("dismiss")} className={plain}>
                <X className="size-3.5" aria-hidden /> Dismiss
              </button>
              <span className="text-[12.5px] leading-5 text-kv-mut">
                {needsSetup
                  ? "Once, before your first post, so it sounds like your business."
                  : none
                    ? "You've used this month's AI posts."
                    : typeof post.left === "number"
                      ? `Uses 1 of your ${post.left} AI ${post.left === 1 ? "post" : "posts"} left this month. You get a draft to edit.`
                      : "You get a draft to edit. Nothing is published."}
              </span>
            </>
          ) : post.postId ? (
            <>
              <a href={`${site}/posts/${encodeURIComponent(post.postId)}`} className={solid}>
                Open the draft <ArrowRight className="size-3.5" aria-hidden />
              </a>
              <span className="text-[12.5px] leading-5 text-kv-mut">Edit it there, then copy it or send it to WordPress as a draft.</span>
            </>
          ) : (
            <span className="text-[13px] text-kv-mut">{view.status === "dismissed" ? "Dismissed. Nothing was written." : "This post is no longer available."}</span>
          )}
        </div>
      ) : null}
    </div>
  );
}

const solid =
  "inline-flex items-center gap-1.5 rounded-full bg-kv-solid px-4 py-2 text-[13px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-50";
const plain =
  "inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-kv-mut hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink disabled:opacity-50";

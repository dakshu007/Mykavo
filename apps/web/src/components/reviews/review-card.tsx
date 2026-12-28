"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Loader2, Star, X } from "lucide-react";
import { REVIEW_CREDITS, REVIEW_TEXT_MAX, STAR_LABELS, type ReviewSource, type ReviewStars } from "@mykavo/shared/reviews";
import { track } from "@/lib/analytics";

/**
 * The review question: stars, then one text box and a tick box. Only the
 * stars show at first, so it stays small until someone wants to answer.
 *
 * The wording is neutral on purpose, and the reward line says it is the same
 * for every rating. See docs/REVIEWS.md before changing any of it.
 */

const STARS: ReviewStars[] = [1, 2, 3, 4, 5];

/** Ask Kavo has its own colours (and a night look); the dashboard uses the site's. */
const LOOKS = {
  ask: {
    card: "rounded-2xl border border-kv-ink/12 bg-kv-card p-4 sm:p-5",
    ink: "text-kv-ink",
    quiet: "text-kv-mut",
    error: "text-kv-red",
    ring: "outline-kv-ink",
    off: "text-kv-ink/30",
    field: "border-kv-ink/20 bg-kv-bg text-kv-ink placeholder:text-kv-faint focus:border-kv-ink",
    ghost: "text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink",
    tick: "accent-kv-ink",
  },
  dashboard: {
    card: "rounded-card bg-card p-5 shadow-card sm:p-6",
    ink: "text-ink",
    quiet: "text-ink-secondary",
    error: "text-critical-strong",
    ring: "outline-accent",
    off: "text-ink/30",
    field: "border-line bg-card text-ink placeholder:text-ink-faint focus:border-accent",
    ghost: "text-ink-secondary hover:bg-ink/5 hover:text-ink",
    tick: "accent-ink",
  },
} as const;

export function ReviewCard({
  source,
  monthly,
  onSent,
  onClosed,
  className = "",
}: {
  source: ReviewSource;
  /** Paid plans get credits by the month, and these are for this month too. */
  monthly: boolean;
  onSent?: (credits: number) => void;
  /** Given where the question came up by itself: adds "Not now". */
  onClosed?: () => void;
  className?: string;
}) {
  const look = LOOKS[source === "ask" ? "ask" : "dashboard"];
  const id = useId();
  const [rating, setRating] = useState<ReviewStars | null>(null);
  const [hover, setHover] = useState<ReviewStars | null>(null);
  const [state, setState] = useState<"open" | "sending" | "sent" | "closed">("open");
  const [credits, setCredits] = useState(0);
  const [error, setError] = useState("");
  const thanks = useRef<HTMLHeadingElement>(null);
  const card = useRef<HTMLElement>(null);
  const shown = hover ?? rating;
  const thisMonth = monthly ? ", to use this month" : "";

  // Under a long answer it would open out of sight.
  useEffect(() => {
    if (source === "ask") card.current?.scrollIntoView({ block: "nearest" });
  }, [source]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state !== "open" || rating === null) return;
    const data = new FormData(event.currentTarget);
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rating, text: String(data.get("text") ?? ""), canPublish: data.get("canPublish") === "on", source }),
      });
      const body = (await res.json()) as { error?: string; credits?: number };
      if (!res.ok) {
        setError(body.error ?? "Could not send your review. Please try again.");
        setState("open");
        return;
      }
      track("review_sent", { source, rating });
      setCredits(body.credits ?? 0);
      setState("sent");
      onSent?.(body.credits ?? 0);
      window.requestAnimationFrame(() => thanks.current?.focus());
    } catch {
      setError("Could not reach MyKavo. Check your connection and try again.");
      setState("open");
    }
  }

  function close() {
    setState("closed");
    // Best effort: if it is lost, the question may come back once more.
    void fetch("/api/reviews/close", { method: "POST" }).catch(() => undefined);
    onClosed?.();
  }

  if (state === "closed") return null;

  if (state === "sent") {
    return (
      <section aria-labelledby={`${id}-title`} className={`${look.card} ${className}`}>
        <h2 id={`${id}-title`} ref={thanks} tabIndex={-1} className={`flex items-center gap-2 font-sans text-[15px] font-semibold outline-none ${look.ink}`}>
          <Check className="size-4 shrink-0" aria-hidden />
          Thank you
        </h2>
        <p className={`mt-1 text-[13.5px] leading-6 ${look.quiet}`}>
          {credits > 0
            ? `We read every review. ${credits} extra Ask Kavo credits are in your workspace now${thisMonth}.`
            : "We read every review. Your workspace already got its credits for an earlier one."}
        </p>
      </section>
    );
  }

  return (
    <section ref={card} aria-labelledby={`${id}-title`} className={`relative ${look.card} ${className}`}>
      <form onSubmit={submit}>
        <fieldset disabled={state === "sending"}>
          <legend id={`${id}-title`} className={`pr-9 font-sans text-[15px] font-semibold ${look.ink}`}>
            How is MyKavo working for you?
          </legend>
          <p id={`${id}-reward`} className={`mt-1 text-[13.5px] leading-6 ${look.quiet}`}>
            You get {REVIEW_CREDITS} Ask Kavo credits for a review{thisMonth}. One star or five, it is the same.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <div role="radiogroup" aria-label="Your rating" aria-describedby={`${id}-reward`} className="-ml-1.5 flex" onPointerLeave={() => setHover(null)}>
              {STARS.map((n) => (
                <label
                  key={n}
                  onPointerEnter={(e) => {
                    if (e.pointerType === "mouse") setHover(n);
                  }}
                  className={`grid size-10 cursor-pointer place-items-center rounded-lg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-[-2px] ${look.ring}`}
                >
                  <input
                    type="radio"
                    name="rating"
                    value={n}
                    required
                    checked={rating === n}
                    onChange={() => {
                      setRating(n);
                      // Arrow keys move the choice while the mouse may still rest on another star.
                      setHover(null);
                    }}
                    className="sr-only"
                  />
                  <span className="sr-only">
                    {n} star{n === 1 ? "" : "s"}: {STAR_LABELS[n]}
                  </span>
                  <Star
                    aria-hidden
                    strokeWidth={1.6}
                    className={`size-7 transition-colors motion-reduce:transition-none ${shown !== null && n <= shown ? `fill-[#FFD400] ${look.ink}` : look.off}`}
                  />
                </label>
              ))}
            </div>
            <span aria-hidden className={`text-[13.5px] ${look.quiet}`}>
              {shown !== null ? STAR_LABELS[shown] : ""}
            </span>
          </div>

          {rating !== null ? (
            <>
              <label htmlFor={`${id}-text`} className={`mt-4 block text-[13.5px] font-medium ${look.ink}`}>
                What should we do better? <span className={`font-normal ${look.quiet}`}>(optional)</span>
              </label>
              <textarea
                id={`${id}-text`}
                name="text"
                rows={3}
                maxLength={REVIEW_TEXT_MAX}
                className={`mt-1.5 block w-full max-w-2xl resize-y rounded-xl border px-3.5 py-2.5 text-[15px] leading-6 outline-none ${look.field}`}
              />
              <label className={`mt-3 flex items-start gap-2.5 text-[13.5px] leading-5 ${look.ink}`}>
                <input type="checkbox" name="canPublish" aria-describedby={`${id}-public`} className={`mt-0.5 size-4 shrink-0 ${look.tick}`} />
                <span>
                  You can show this on your website, with my first name
                  <span id={`${id}-public`} className={`block text-[12.5px] ${look.quiet}`}>
                    We then also say that you got free credits for it.
                  </span>
                </span>
              </label>
              {error ? (
                <p role="alert" className={`mt-3 text-[13.5px] font-medium ${look.error}`}>
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-[#FFD400] px-5 text-[14px] font-semibold text-[#151515] transition-colors hover:bg-[#FFE04D] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
              >
                {state === "sending" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {state === "sending" ? "Sending..." : "Send review"}
              </button>
            </>
          ) : null}
          {onClosed ? (
            <button
              type="button"
              onClick={close}
              aria-label="Not now"
              title="Not now"
              className={`absolute right-2.5 top-2.5 grid size-9 place-items-center rounded-full transition-colors focus-visible:outline-2 ${look.ring} ${look.ghost}`}
            >
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </fieldset>
      </form>
    </section>
  );
}

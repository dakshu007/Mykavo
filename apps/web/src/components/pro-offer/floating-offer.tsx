"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Loader2, X } from "lucide-react";
import { spotsLabel } from "@mykavo/shared/pilot";
import { KavoPal, type KavoHat } from "@/components/mascot/kavo-pal";
import { track } from "@/lib/analytics";
import { CONSENT_EVENT, readConsent } from "@/lib/consent";
import { OFFER_APPLIED_KEY, OFFER_HASH, OFFER_MESSAGE_MS, OFFER_SPOKE_KEY, offerAllowedOn } from "@/lib/pro-offer";

/**
 * Kavo, floating in the corner with the free Pro offer.
 *
 * It speaks up once per visit, closes its message by itself after 12 seconds
 * (not while someone is pointing at it or has focus inside), and speaks again
 * whenever it is pressed. "Apply now" opens a short form; the admin approves
 * by hand. The number of spots is the real one from /api/pro-offer, and at
 * zero nothing renders at all.
 *
 * Costs the page nothing: it is fetched and drawn after load, shifts no
 * layout, and waits for the cookie banner, which sits in the same place on a
 * phone.
 */

interface Offer {
  left: number;
  days: number;
}

let pending: Promise<Offer | null> | null = null;
function loadOffer(): Promise<Offer | null> {
  pending ??= fetch("/api/pro-offer")
    .then((r) => (r.ok ? (r.json() as Promise<Offer>) : null))
    .catch(() => null);
  return pending;
}

function stored(area: "local" | "session", key: string): boolean {
  try {
    return (area === "local" ? window.localStorage : window.sessionStorage).getItem(key) === "1";
  } catch {
    return false;
  }
}
function store(area: "local" | "session", key: string): void {
  try {
    (area === "local" ? window.localStorage : window.sessionStorage).setItem(key, "1");
  } catch {
    // Storage blocked: remembered for this page only.
  }
}

/** The public pages: everywhere offerAllowedOn says so. */
export function SiteProOffer() {
  const pathname = usePathname() ?? "/";
  const [host, setHost] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setHost(window.location.hostname), 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (host === null || !offerAllowedOn(pathname, host)) return null;
  return <FloatingProOffer />;
}

export function FloatingProOffer({ person }: { person?: { name: string; email: string } }) {
  const pathname = usePathname() ?? "/";
  const [offer, setOffer] = useState<Offer | null>(null);
  const [talking, setTalking] = useState(false);
  const [held, setHeld] = useState(false);
  const [hat, setHat] = useState<KavoHat>(false);
  const messageId = useId();

  const [formOpen, setFormOpen] = useState(false);

  const openForm = useCallback(() => {
    setTalking(false);
    setFormOpen(true);
  }, []);

  // Fetched once the page has loaded, and never in a browser that applied.
  useEffect(() => {
    if (stored("local", OFFER_APPLIED_KEY)) return;
    let alive = true;
    const start = () => {
      void loadOffer().then((o) => {
        if (!alive || !o || o.left <= 0) return;
        const season = document.documentElement.getAttribute("data-season");
        setHat(season === "christmas" ? true : season === "new-year" ? "party" : false);
        setOffer(o);
      });
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      alive = false;
      window.removeEventListener("load", start);
    };
  }, []);

  // Speak up by itself once per visit, after the cookie question is answered.
  useEffect(() => {
    if (!offer) return;
    let timer: number | undefined;
    if (window.location.hash === OFFER_HASH) {
      timer = window.setTimeout(openForm, 0);
      return () => window.clearTimeout(timer);
    }
    if (stored("session", OFFER_SPOKE_KEY)) return;
    const speak = () => {
      timer = window.setTimeout(() => {
        store("session", OFFER_SPOKE_KEY);
        setTalking(true);
      }, 3500);
    };
    const waiting = !person && readConsent() === null;
    if (waiting) window.addEventListener(CONSENT_EVENT, speak, { once: true });
    else speak();
    return () => {
      window.removeEventListener(CONSENT_EVENT, speak);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [offer, openForm, person]);

  // The message closes by itself, unless someone is on it.
  useEffect(() => {
    if (!talking || held) return;
    const timer = window.setTimeout(() => setTalking(false), OFFER_MESSAGE_MS);
    return () => window.clearTimeout(timer);
  }, [talking, held]);

  if (!offer) return null;

  return (
    <>
      <div
        className="pro-offer pointer-events-none fixed bottom-5 right-5 z-[45] flex flex-col items-end gap-3 text-[#151515] max-sm:bottom-24 max-sm:right-3 print:hidden"
        onKeyDown={(e) => {
          if (e.key === "Escape") setTalking(false);
        }}
      >
        {talking ? (
          <div
            id={messageId}
            role="status"
            onPointerEnter={() => setHeld(true)}
            onPointerLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
            className="pro-offer-message pointer-events-auto relative w-[264px] rounded-2xl rounded-br-md border-2 border-[#151515] bg-white p-4 shadow-[4px_4px_0_#151515]"
          >
            <button
              type="button"
              onClick={() => {
                setTalking(false);
                setHeld(false);
              }}
              aria-label="Close message"
              className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-full text-[#6B6B60] transition-colors hover:bg-[#F3F1E6] hover:text-[#151515] focus-visible:outline-2 focus-visible:outline-[#151515]"
            >
              <X className="size-4" aria-hidden />
            </button>
            <p className="inline-flex rounded-full bg-[#FFD400] px-2.5 py-1 text-[12px] font-bold leading-none">
              {spotsLabel(offer.left)}
            </p>
            <p className="mt-2.5 text-balance text-[15px] font-semibold leading-[1.35]">Get MyKavo Pro free for {offer.days} days</p>
            <p className="mt-1 text-[13px] leading-5 text-[#55564C]">No card. Apply, and we reply by email.</p>
            <button
              type="button"
              onClick={() => {
                track("pilot_offer_opened", { page: pathname });
                setHeld(false);
                openForm();
              }}
              className="mt-3 inline-flex h-10 w-full items-center justify-center rounded-full bg-[#151515] text-[14px] font-semibold text-[#FFD400] transition-colors hover:bg-[#2C2C2A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
            >
              Apply now
            </button>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => setTalking((t) => !t)}
          aria-expanded={talking}
          aria-controls={talking ? messageId : undefined}
          aria-label={`Free Pro offer, ${spotsLabel(offer.left)}`}
          className="pointer-events-auto relative rounded-xl p-1.5 transition-transform hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
        >
          <KavoPal scale={4} hat={hat} outlined />
          {!talking ? (
            <span
              aria-hidden
              className="absolute -right-0.5 top-1 grid h-[22px] min-w-[22px] place-items-center rounded-full border-2 border-white bg-[#151515] px-1 text-[11px] font-bold leading-none text-[#FFD400]"
            >
              {offer.left}
            </span>
          ) : null}
        </button>
      </div>
      {/* Only in the page while it is open, so search engines never read the
          form as part of every page. */}
      {formOpen ? (
        <ApplyDialog
          offer={offer}
          person={person}
          page={pathname}
          onClose={(sent) => {
            setFormOpen(false);
            if (!sent) return;
            store("local", OFFER_APPLIED_KEY);
            setOffer(null);
          }}
        />
      ) : null}
    </>
  );
}

const field =
  "h-11 w-full rounded-xl border border-black/20 bg-white px-3.5 text-[15px] text-[#151515] outline-none placeholder:text-[#77786D] focus:border-[#151515] focus:ring-2 focus:ring-[#FFD400] read-only:bg-[#F3F1E6]";

function ApplyDialog({
  offer,
  person,
  page,
  onClose,
}: {
  offer: Offer;
  person?: { name: string; email: string };
  page: string;
  onClose: (sent: boolean) => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "sending") return;
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "");
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/pro-offer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: value("name"),
          email: value("email"),
          website: value("website"),
          note: value("note"),
          source: page.slice(0, 120),
          company_website_url: value("company_website_url"),
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Something went wrong. Please try again.");
        setState("idle");
        return;
      }
      track("pilot_applied", { page });
      setState("sent");
    } catch {
      setError("Could not reach MyKavo. Check your connection and try again.");
      setState("idle");
    }
  }

  const close = () => ref.current?.close();

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      data-lenis-prevent
      onClose={() => onClose(state === "sent")}
      onClick={(e) => {
        // The backdrop belongs to the dialog element itself.
        if (e.target === e.currentTarget && state !== "sending") close();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border-2 border-[#151515] bg-white p-0 text-[#151515] shadow-[8px_8px_0_#151515] backdrop:bg-[#151515]/55"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <KavoPal scale={3.5} outlined className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-title`} className="text-balance text-[19px] font-semibold leading-tight">
              {state === "sent" ? "Application sent" : `MyKavo Pro, free for ${offer.days} days`}
            </h2>
            <p className="mt-1.5 text-[14px] leading-[1.45] text-[#55564C]">
              {state === "sent"
                ? "We read every application ourselves and reply by email. If you're picked, Pro is switched on for this address."
                : `${spotsLabel(offer.left)}. No card, and nothing to cancel.`}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="-mr-2 -mt-2 grid size-9 shrink-0 place-items-center rounded-full text-[#6B6B60] transition-colors hover:bg-[#F3F1E6] hover:text-[#151515]"
          >
            <X className="size-4.5" aria-hidden />
          </button>
        </div>

        {state === "sent" ? (
          <button
            type="button"
            onClick={close}
            className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#151515] text-[15px] font-semibold text-[#FFD400]"
          >
            <Check className="size-4" aria-hidden /> Done
          </button>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label htmlFor={`${id}-name`} className="mb-1.5 block text-[13.5px] font-medium">
                Your name
              </label>
              <input id={`${id}-name`} name="name" required maxLength={80} autoComplete="name" defaultValue={person?.name} className={field} />
            </div>
            <div>
              <label htmlFor={`${id}-email`} className="mb-1.5 block text-[13.5px] font-medium">
                Email
              </label>
              <input
                id={`${id}-email`}
                name="email"
                type="email"
                required
                maxLength={200}
                autoComplete="email"
                defaultValue={person?.email}
                readOnly={Boolean(person)}
                aria-describedby={person ? undefined : `${id}-email-hint`}
                className={field}
              />
              {person ? null : (
                <p id={`${id}-email-hint`} className="mt-1.5 text-[12.5px] leading-5 text-[#55564C]">
                  Have a MyKavo account? Use the same email.
                </p>
              )}
            </div>
            <div>
              <label htmlFor={`${id}-website`} className="mb-1.5 block text-[13.5px] font-medium">
                Your website
              </label>
              <input
                id={`${id}-website`}
                name="website"
                required
                maxLength={300}
                inputMode="url"
                autoCapitalize="none"
                autoComplete="url"
                placeholder="example.com"
                className={field}
              />
            </div>
            <div>
              <label htmlFor={`${id}-note`} className="mb-1.5 block text-[13.5px] font-medium">
                What would you like MyKavo to help with? <span className="font-normal text-[#55564C]">(optional)</span>
              </label>
              <textarea id={`${id}-note`} name="note" rows={2} maxLength={500} className={`${field} h-auto resize-y py-2.5 leading-6`} />
            </div>
            {/* Honeypot: off screen, for bots only. */}
            <div className="absolute left-[-9999px] size-px overflow-hidden" aria-hidden>
              <label htmlFor={`${id}-cwu`}>Company website</label>
              <input id={`${id}-cwu`} name="company_website_url" tabIndex={-1} autoComplete="off" />
            </div>
            {error ? (
              <p role="alert" className="text-[13.5px] font-medium text-[#B42318]">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={state === "sending"}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border-2 border-[#151515] bg-[#FFD400] text-[15px] font-semibold transition-colors hover:bg-[#FFE04D] disabled:opacity-60"
            >
              {state === "sending" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              {state === "sending" ? "Sending..." : "Send my application"}
            </button>
            <p className="text-center text-[12.5px] leading-5 text-[#55564C]">
              We only use this to decide and reply.{" "}
              <a href="/privacy" className="underline underline-offset-2">
                Privacy
              </a>
            </p>
          </form>
        )}
      </div>
    </dialog>
  );
}

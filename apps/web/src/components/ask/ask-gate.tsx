"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { KavoLoader } from "@/components/ask/kavo-loader";
import { signInFromMain } from "@/lib/ask/handoff-client";
import { withoutHints } from "@/lib/ask/host";

const TRIED = "ask-signin-tried";
const RETRY_AFTER_MS = 5 * 60_000;

function recentlyTried(): boolean {
  try {
    return Date.now() - Number(window.sessionStorage.getItem(TRIED) ?? 0) < RETRY_AFTER_MS;
  } catch {
    // Without storage there is no way to stop a reload loop: never try.
    return true;
  }
}

function markTried(): void {
  try {
    window.sessionStorage.setItem(TRIED, String(Date.now()));
  } catch {
    // recentlyTried() already says no
  }
}

/** Arriving from mykavo.app signed in: carry the sign-in over, then open the app. */
export function AskHandoff() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    markTried();
    // Without the hints either way, so a failure shows the signed-out screen instead of trying forever.
    void signInFromMain().then(() => window.location.replace(withoutHints(window.location.href)));
  }, []);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-kv-bg text-kv-ink">
      <KavoLoader size={64} />
      <p className="text-[15px] font-medium" role="status">
        Opening your workspace
      </p>
    </main>
  );
}

/**
 * On ask.mykavo.app itself: tidies the address, and when nobody is signed in
 * here, checks once whether they are on mykavo.app (someone who typed the
 * address or used a bookmark). Visitors just keep the page they have.
 */
export function AskAddress({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const clean = withoutHints(window.location.href);
    if (clean !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, "", clean);
    }
    if (signedIn || recentlyTried()) return;
    markTried();
    void signInFromMain().then((ok) => {
      // Never throw away a question being typed; sending it finds the sign-in too.
      const typing = [...document.querySelectorAll("textarea")].some((t) => t.value.trim() !== "");
      if (ok && !typing) window.location.reload();
    });
  }, [signedIn]);
  return children;
}

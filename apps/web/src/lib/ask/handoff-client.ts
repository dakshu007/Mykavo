"use client";

import { MAIN_ORIGIN } from "./host";
import { moveHistoryHere } from "./history-move";
import { CONSENT_COOKIE, CONSENT_MAX_AGE, consentFromCookies, parseConsent } from "@/lib/consent";

/**
 * Signs this browser in on ask.mykavo.app with the session it already has on
 * mykavo.app. mykavo.app answers with a single-use token (one minute, only
 * readable by this origin); our own server swaps it for a session cookie.
 * False when the person is not signed in there, or anything goes wrong.
 */
export async function signInFromMain(): Promise<boolean> {
  try {
    const asked = await fetch(`${MAIN_ORIGIN}/api/ask/handoff`, { method: "POST", credentials: "include", cache: "no-store" });
    if (asked.status !== 200) return false;
    const given = (await asked.json()) as { token?: string; workspaceId?: string | null; consent?: string | null };
    if (!given.token) return false;
    const done = await fetch("/api/ask/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: given.token, ...(given.workspaceId ? { workspaceId: given.workspaceId } : {}) }),
    });
    if (!done.ok) return false;
    // The cookie choice they already made on mykavo.app: don't ask twice.
    const consent = parseConsent(given.consent);
    if (consent && !consentFromCookies(document.cookie)) {
      document.cookie = `${CONSENT_COOKIE}=${consent}; path=/; max-age=${CONSENT_MAX_AGE}; samesite=lax; secure`;
    }
    await moveHistoryHere();
    return true;
  } catch {
    return false;
  }
}

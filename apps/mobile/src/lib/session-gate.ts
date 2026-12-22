/**
 * What the tabs show while the session is being checked.
 *
 * The session is asked for over the network on every cold start, so "no
 * session" has two very different meanings: the server said nobody is signed
 * in, or nobody could be asked (no internet, the server is down). Only the
 * first sends you to sign in. In the second, a phone that still holds a
 * session cookie opens the app on its saved screens; if that session turns
 * out to be over, the first answered request is a 401 and signs it out.
 */

export type SessionGate = "loading" | "app" | "login";

export function sessionGate(input: {
  hasSession: boolean;
  isPending: boolean;
  /** The failed check: its HTTP status, 0 when nothing answered. Null when the check did not fail. */
  failedStatus: number | null;
  /** The phone still holds an unexpired session cookie. */
  hasCookie: boolean;
  /** The app is already open: a re-check in the background must not close it. */
  isOpen: boolean;
}): SessionGate {
  if (input.hasSession) return "app";
  if (input.isPending) return input.isOpen && input.hasCookie ? "app" : "loading";
  const unanswered = input.failedStatus !== null && input.failedStatus !== 401 && input.failedStatus !== 403;
  return unanswered && input.hasCookie ? "app" : "login";
}

/** Whether a cookie header carries a session (not only a two-factor or trusted-device cookie). */
export function carriesSession(cookie: string | null | undefined): boolean {
  return /(?:^|;\s*)[^=;]*session_token=[^;]+/.test(cookie ?? "");
}

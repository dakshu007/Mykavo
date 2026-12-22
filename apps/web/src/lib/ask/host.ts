/**
 * Ask Kavo's own address. ask.mykavo.app serves the app itself; every other
 * page, and sign-in, stays on mykavo.app. The two hosts are the same
 * deployment, but a browser keeps their cookies and storage apart, so the
 * sign-in is carried over by a one-time token (see handoff-client.ts).
 *
 * Imported by next.config.ts: keep it free of "@/" imports and server code.
 */

export const ASK_HOST = "ask.mykavo.app";
export const ASK_ORIGIN = `https://${ASK_HOST}`;
export const MAIN_HOST = "mykavo.app";
export const MAIN_ORIGIN = `https://${MAIN_HOST}`;

/** Set by mykavo.app/ask when the person looks signed in there: carry it over before showing the app. */
export const SIGNED_IN_PARAM = "in";
/** The workspace they were in, so both addresses show the same one. Only a hint: membership is checked. */
export const WORKSPACE_PARAM = "w";

/** Set by the box on /ask-kavo: the person pressed Enter there, so a guest goes straight to sign up. */
export const ASK_NOW_PARAM = "go";

/** Where a guest who asked from the landing page signs up, with the question waiting on the other side; null otherwise. */
export function guestSignup(params: Record<string, string | string[] | undefined>, signedIn: boolean): string | null {
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 4000) : "";
  if (signedIn || !q || params[ASK_NOW_PARAM] !== "1") return null;
  return `/signup?next=${encodeURIComponent(`/ask?q=${encodeURIComponent(q)}`)}`;
}

function bareHost(host: string | null | undefined): string {
  return (host ?? "").trim().toLowerCase().replace(/:\d+$/, "");
}

export function isAskHost(host: string | null | undefined): boolean {
  return bareHost(host) === ASK_HOST;
}

/** Only the public address moves; previews and local development serve /ask in place. */
export function isMainHost(host: string | null | undefined): boolean {
  const h = bareHost(host);
  return h === MAIN_HOST || h === `www.${MAIN_HOST}`;
}

/** Where mykavo.app/ask sends someone: the same question or conversation, on Ask Kavo's address. */
export function askAddress(
  params: Record<string, string | string[] | undefined>,
  viewer: { signedIn: boolean; workspaceId?: string | null },
): string {
  const url = new URL("/", ASK_ORIGIN);
  for (const [key, value] of Object.entries(params)) {
    if (key === SIGNED_IN_PARAM || key === WORKSPACE_PARAM || key === ASK_NOW_PARAM) continue;
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) url.searchParams.append(key, v);
  }
  if (viewer.signedIn) {
    url.searchParams.set(SIGNED_IN_PARAM, "1");
    if (viewer.workspaceId) url.searchParams.set(WORKSPACE_PARAM, viewer.workspaceId);
  }
  return url.toString();
}

/** The same address without the carry-over hints. */
export function withoutHints(href: string): string {
  const url = new URL(href);
  url.searchParams.delete(SIGNED_IN_PARAM);
  url.searchParams.delete(WORKSPACE_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * A page of the main site, from inside Ask Kavo. Absolute in production,
 * because Ask Kavo runs on its own address there; relative in development.
 */
export function mainUrl(path: string): string {
  return process.env.NODE_ENV === "production" ? `${MAIN_ORIGIN}${path}` : path;
}

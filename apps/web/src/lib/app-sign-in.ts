/**
 * Google sign-in from the phone app goes through /expo-authorization-proxy,
 * which plants the sign-in cookie in the browser and forwards to the address
 * in its query. Left open, that is a mykavo.app link that forwards anywhere,
 * and a way to sign somebody in to an account that is not theirs. These rules
 * keep it to what the app really does.
 */

const APP_SCHEME = "mykavo:";

/** The state of a real Google sign-in address, or null for anything else. */
export function googleSignInState(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.origin !== "https://accounts.google.com" || url.username || url.password) return null;
  const states = url.searchParams.getAll("state");
  return states.length === 1 && states[0] ? states[0] : null;
}

/** Whether a stored sign-in was started by the app, so it ends in the app and not in this browser. */
export function endsInApp(storedState: string | null | undefined): boolean {
  try {
    const callback = (JSON.parse(storedState ?? "") as { callbackURL?: unknown }).callbackURL;
    return typeof callback === "string" && callback.toLowerCase().startsWith(`${APP_SCHEME}//`);
  } catch {
    return false;
  }
}

/**
 * The app gets its session inside the address it is sent back to; the browser
 * it borrowed must not be signed in as well.
 */
export function withoutBrowserSession(response: Response): Response {
  if (!response.headers.get("location")?.toLowerCase().startsWith(APP_SCHEME)) return response;
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

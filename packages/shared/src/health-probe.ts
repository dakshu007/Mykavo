/**
 * The uptime probe, kept cheap for the website being watched.
 *
 * A GET whose body nobody reads is not free for the site: by the time the
 * status line arrives and the connection is closed, its server has already
 * sent much of the page (measured on mykavo.app: about 108 KB per check, a
 * sixth of all its traffic). Every five minutes that adds up on the owner's
 * hosting bill. HEAD returns the same status with no page.
 *
 * HEAD is only ever trusted for good news. A server may refuse it or answer
 * it wrongly, so anything but a healthy answer is confirmed with the normal
 * GET before a website is called down. And once an hour the GET runs anyway,
 * which catches a page that breaks while HEAD still looks fine.
 */

import { isHttpUp } from "./health";
import { safeFetch, UnsafeUrlError, type SafeFetchResult } from "./ssrf";

export interface UptimeProbe {
  up: boolean;
  httpStatus: number | null;
  responseTimeMs: number | null;
  errorCode: string | null;
}

export const UPTIME_TIMEOUT_MS = 10_000;
/** Sweeps run every 5 minutes; the first one of each hour asks for the page itself. */
const FULL_CHECK_MINUTES = 5;

const USER_AGENT = "Mozilla/5.0 (compatible; MyKavoBot/0.1; +https://mykavo.app/bot) site health check";

type Fetcher = (url: string, method: "GET" | "HEAD") => Promise<Pick<SafeFetchResult, "status" | "responseTimeMs">>;

const request: Fetcher = (url, method) =>
  safeFetch(url, { method, timeoutMs: UPTIME_TIMEOUT_MS, userAgent: USER_AGENT, readBody: () => false });

export function isFullCheck(now: Date): boolean {
  return now.getUTCMinutes() < FULL_CHECK_MINUTES;
}

/** One availability check. Every redirect hop is re-vetted by safeFetch (spec §11). */
export async function probeUptime(url: string, now: Date = new Date(), fetcher: Fetcher = request): Promise<UptimeProbe> {
  if (!isFullCheck(now)) {
    try {
      const head = await fetcher(url, "HEAD");
      // Stricter than "up": 403 and 405 are often a server refusing HEAD.
      if (head.status < 400) {
        return { up: true, httpStatus: head.status, responseTimeMs: head.responseTimeMs, errorCode: null };
      }
    } catch {
      // Not an answer about the website yet: the GET below decides.
    }
  }
  try {
    const res = await fetcher(url, "GET");
    const up = isHttpUp(res.status);
    return {
      up,
      httpStatus: res.status,
      responseTimeMs: res.responseTimeMs,
      errorCode: up ? null : `HTTP_${res.status}`,
    };
  } catch (err) {
    const code = err instanceof UnsafeUrlError ? err.code : null;
    return {
      up: false,
      httpStatus: null,
      responseTimeMs: null,
      errorCode:
        code === "TIMEOUT"
          ? "TIMEOUT"
          : code === "BLOCKED_IP" || code === "BLOCKED_HOST" || code === "SCHEME_NOT_ALLOWED" || code === "CREDENTIALS_IN_URL"
            ? "BLOCKED_ADDRESS"
            : "NETWORK_ERROR",
    };
  }
}

/**
 * Remembers one sweep's answers by address, so a website watched from two
 * workspaces is asked once, not twice.
 */
export function oncePerAddress<T>(check: (url: string) => Promise<T>): (url: string) => Promise<T> {
  const asked = new Map<string, Promise<T>>();
  return (url) => {
    let answer = asked.get(url);
    if (!answer) {
      answer = check(url);
      asked.set(url, answer);
    }
    return answer;
  };
}

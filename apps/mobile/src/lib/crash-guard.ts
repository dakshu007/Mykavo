/**
 * Crash guard: makes startup crashes visible and unrepeatable.
 *
 * Two mechanisms, both backed by SYNCHRONOUS SecureStore writes (async
 * storage cannot be trusted to flush before a dying process exits):
 *
 * 1. Last-crash record - a global JS error handler persists the message and
 *    stack of any fatal error before the OS kills the app.
 * 2. Boot sentinel - "pending" is written when the UI starts mounting and
 *    cleared once the app has been alive for a few seconds (or is sent to
 *    the background, i.e. a normal exit). If a launch finds the sentinel
 *    still pending, the PREVIOUS launch died before stabilizing.
 *
 * When either signal fires, the root layout renders a safe-mode screen that
 * shows the recorded error (screenshot it and report it) and offers a full
 * reset - so a crash loop can never lock the user out of the app.
 */

import { currentScreen, trail } from "./screen-trail";
import { safeSecureStorage } from "./secure-storage";

const CRASH_KEY = "mykavo-last-crash";
const SENTINEL_KEY = "mykavo-boot-state";
/**
 * Foreground marker: set while the app is open and in front, cleared when it
 * goes to the background. Android always sends the app to the background
 * before a normal close (including swiping it away), so a launch that finds
 * the marker still set knows the previous process died while the person was
 * using it: a native crash the JS error handler never saw. It carries the
 * recent trail, so the report says what led up to it.
 */
const SESSION_KEY = "mykavo-foreground";

/** Keep well under native secure-store value limits. */
const MAX_CRASH_LENGTH = 1600;

export interface CrashRecord {
  message: string;
  stack: string;
  at: string;
  /** The screen the app was on, when known. */
  screen?: string;
}

interface ErrorUtilsLike {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

/** Install the global fatal-error recorder. Safe to call more than once. */
export function installCrashGuard(): void {
  const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (!errorUtils?.setGlobalHandler) return;
  const previous = errorUtils.getGlobalHandler?.();
  errorUtils.setGlobalHandler((error, isFatal) => {
    try {
      if (isFatal) recordCrash(error);
    } catch {
      // Recording must never interfere with the original handler.
    }
    previous?.(error, isFatal);
  });
}

export function recordCrash(error: unknown): void {
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
  const stack = error instanceof Error && error.stack ? error.stack : "";
  const record: CrashRecord = {
    message: message.slice(0, 300),
    stack: stack.slice(0, MAX_CRASH_LENGTH - 400),
    at: new Date().toISOString(),
    screen: currentScreen() || undefined,
  };
  safeSecureStorage.setItem(CRASH_KEY, JSON.stringify(record).slice(0, MAX_CRASH_LENGTH));
}

export function readLastCrash(): CrashRecord | null {
  const raw = safeSecureStorage.getItem(CRASH_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CrashRecord>;
    if (typeof parsed.message !== "string") return null;
    return {
      message: parsed.message,
      stack: typeof parsed.stack === "string" ? parsed.stack : "",
      at: typeof parsed.at === "string" ? parsed.at : "",
      ...(typeof parsed.screen === "string" && parsed.screen ? { screen: parsed.screen } : {}),
    };
  } catch {
    return null;
  }
}

export function clearLastCrash(): void {
  safeSecureStorage.setItem(CRASH_KEY, "");
}

/** True when the previous launch died before reaching a stable state. */
export function wasLastBootInterrupted(): boolean {
  return safeSecureStorage.getItem(SENTINEL_KEY) === "pending";
}

export function markBootPending(): void {
  safeSecureStorage.setItem(SENTINEL_KEY, "pending");
}

/** Call when the app has proven stable OR is exiting normally. */
export function markBootStable(): void {
  safeSecureStorage.setItem(SENTINEL_KEY, "");
}

export interface ForegroundDeath {
  trail: string[];
  screen: string;
  at: string;
}

/** Mark the app as open and in front, with the current trail. */
export function markForeground(): void {
  try {
    const value = JSON.stringify({ fg: 1, screen: currentScreen(), trail: trail().slice(-12), at: new Date().toISOString() });
    safeSecureStorage.setItem(SESSION_KEY, value.slice(0, MAX_CRASH_LENGTH));
  } catch {
    // Best effort.
  }
}

/** The app went to the background normally: no crash. */
export function markBackground(): void {
  try {
    safeSecureStorage.setItem(SESSION_KEY, "");
  } catch {
    // Best effort.
  }
}

/** The previous process died while open and in front, or null. */
export function readForegroundDeath(): ForegroundDeath | null {
  const raw = safeSecureStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { fg?: unknown; screen?: unknown; trail?: unknown; at?: unknown };
    if (parsed.fg !== 1) return null;
    return {
      screen: typeof parsed.screen === "string" ? parsed.screen : "",
      trail: Array.isArray(parsed.trail) ? parsed.trail.filter((t): t is string => typeof t === "string") : [],
      at: typeof parsed.at === "string" ? parsed.at : "",
    };
  } catch {
    return null;
  }
}

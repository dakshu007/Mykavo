/**
 * Small per-device preferences for Ask Kavo: whether the welcome tour was
 * seen, and the sites whose "Monitor with MyKavo" prompt was dismissed.
 * Every access is guarded; without storage the defaults simply apply.
 */

import { isAnswerStyle, type AnswerStyle } from "@/lib/ask/answer-style";

const TOUR_KEY = "mykavo-ask-tour";
const TOUR_VERSION = "1";
const WATCH_PREFIX = "mykavo-ask-watch-hidden:";
const MAX_HIDDEN = 30;
const STYLE_KEY = "mykavo-ask-style";
const SIDEBAR_KEY = "mykavo-ask-sidebar";

export function loadSidebarHidden(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === "hidden";
  } catch {
    return false;
  }
}

export function saveSidebarHidden(hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(SIDEBAR_KEY, "hidden");
    else window.localStorage.removeItem(SIDEBAR_KEY);
  } catch {
    // kept for this visit only
  }
}

export function loadAnswerStyle(): AnswerStyle {
  try {
    const saved = window.localStorage.getItem(STYLE_KEY);
    return isAnswerStyle(saved) ? saved : "balanced";
  } catch {
    return "balanced";
  }
}

export function saveAnswerStyle(style: AnswerStyle): void {
  try {
    window.localStorage.setItem(STYLE_KEY, style);
  } catch {
    // kept for this visit only
  }
}

export function tourSeen(): boolean {
  try {
    return window.localStorage.getItem(TOUR_KEY) === TOUR_VERSION;
  } catch {
    // no storage: never nag on every visit
    return true;
  }
}

export function markTourSeen(): void {
  try {
    window.localStorage.setItem(TOUR_KEY, TOUR_VERSION);
  } catch {
    // nothing to do
  }
}

/** Sites the person said not to suggest monitoring for. */
export function parseHiddenSites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string" && s.length < 254).slice(0, MAX_HIDDEN) : [];
  } catch {
    return [];
  }
}

export function loadHiddenWatch(storageKey: string): string[] {
  try {
    return parseHiddenSites(window.localStorage.getItem(`${WATCH_PREFIX}${storageKey}`));
  } catch {
    return [];
  }
}

export function hideWatch(storageKey: string, site: string): string[] {
  const next = [site, ...loadHiddenWatch(storageKey).filter((s) => s !== site)].slice(0, MAX_HIDDEN);
  try {
    window.localStorage.setItem(`${WATCH_PREFIX}${storageKey}`, JSON.stringify(next));
  } catch {
    // kept for this visit only
  }
  return next;
}

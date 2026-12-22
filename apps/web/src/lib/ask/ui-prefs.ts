/**
 * Small per-device preferences for Ask Kavo: whether the welcome tour was
 * seen, and the sites whose "Monitor with MyKavo" prompt was dismissed.
 * Every access is guarded; without storage the defaults simply apply.
 */

import { isAnswerStyle, type AnswerStyle } from "@/lib/ask/answer-style";
import { SPEEDS } from "@/lib/ask/ui-voices";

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

const PLAN_KEY = "mykavo-ask-plan";
const WIDTH_KEY = "mykavo-ask-sidebar-width";
const LISTEN_KEY = "mykavo-ask-listen";

/** The sidebar's width in pixels: how narrow and wide it can be dragged. */
export const SIDEBAR_WIDTH = { min: 220, max: 420, start: 264 } as const;

export function clampSidebarWidth(width: number): number {
  return Number.isFinite(width) ? Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width))) : SIDEBAR_WIDTH.start;
}

export function loadSidebarWidth(): number {
  try {
    const saved = window.localStorage.getItem(WIDTH_KEY);
    return saved ? clampSidebarWidth(Number(saved)) : SIDEBAR_WIDTH.start;
  } catch {
    return SIDEBAR_WIDTH.start;
  }
}

export function saveSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(WIDTH_KEY, String(clampSidebarWidth(width)));
  } catch {
    // kept for this visit only
  }
}

/** Whether the plan beside the chat is minimised. */
export function loadPlanHidden(): boolean {
  try {
    return window.localStorage.getItem(PLAN_KEY) === "hidden";
  } catch {
    return false;
  }
}

export function savePlanHidden(hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(PLAN_KEY, "hidden");
    else window.localStorage.removeItem(PLAN_KEY);
  } catch {
    // kept for this visit only
  }
}

export interface ListenPrefs {
  voice: string | null;
  speed: number;
}

export function parseListenPrefs(raw: string | null): ListenPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as { voice?: unknown; speed?: unknown } | null;
    return {
      voice: typeof v?.voice === "string" ? v.voice.slice(0, 200) : null,
      speed: typeof v?.speed === "number" && SPEEDS.includes(v.speed) ? v.speed : 1,
    };
  } catch {
    return { voice: null, speed: 1 };
  }
}

export function loadListenPrefs(): ListenPrefs {
  try {
    return parseListenPrefs(window.localStorage.getItem(LISTEN_KEY));
  } catch {
    return { voice: null, speed: 1 };
  }
}

export function saveListenPrefs(prefs: ListenPrefs): void {
  try {
    window.localStorage.setItem(LISTEN_KEY, JSON.stringify(prefs));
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

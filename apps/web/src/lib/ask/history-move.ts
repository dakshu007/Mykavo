/**
 * Moves what Ask Kavo saved in this browser (chats, fix board, look) from
 * mykavo.app to ask.mykavo.app. Browsers keep the two addresses' storage
 * apart, so a hidden frame of mykavo.app reads it and posts it to
 * ask.mykavo.app only. It never leaves the device.
 */

import { ASK_ORIGIN, MAIN_ORIGIN } from "./host";

export const HISTORY_PREFIX = "mykavo-ask";
export const HISTORY_MESSAGE = "mykavo-ask-history";
export const HISTORY_FRAME_PATH = "/api/ask/history";
const CONVERSATIONS_PREFIX = "mykavo-ask:";
const MAX_CONVERSATIONS = 50;

/** The frame's whole script. Posts to Ask Kavo's origin and nowhere else. */
export const HISTORY_FRAME_SCRIPT = `(function(){var items={};try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k.indexOf(${JSON.stringify(HISTORY_PREFIX)})===0)items[k]=localStorage.getItem(k)}}catch(e){}parent.postMessage({type:${JSON.stringify(HISTORY_MESSAGE)},items:items},${JSON.stringify(ASK_ORIGIN)})})()`;

interface Saved {
  id: string;
  updatedAt: number;
}

function parseList(raw: string | null): Saved[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is Saved => Boolean(c) && typeof c === "object" && typeof (c as Saved).id === "string" && typeof (c as Saved).updatedAt === "number",
    );
  } catch {
    return [];
  }
}

/** Both lists as one, newest first; for a chat in both, the newer copy. */
export function mergeSavedChats(here: string | null, there: string): string {
  const byId = new Map<string, Saved>();
  for (const c of [...parseList(here), ...parseList(there)]) {
    const seen = byId.get(c.id);
    if (!seen || c.updatedAt > seen.updatedAt) byId.set(c.id, c);
  }
  return JSON.stringify([...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CONVERSATIONS));
}

/** Writes the moved items here. Anything already saved on this address wins, except chats, which are merged. */
export function storeMoved(items: unknown, storage: Pick<Storage, "getItem" | "setItem">): number {
  if (!items || typeof items !== "object") return 0;
  let moved = 0;
  for (const [key, value] of Object.entries(items)) {
    if (!key.startsWith(HISTORY_PREFIX) || typeof value !== "string") continue;
    const here = storage.getItem(key);
    const chats = key.startsWith(CONVERSATIONS_PREFIX);
    if (here !== null && !chats) continue;
    try {
      storage.setItem(key, chats ? mergeSavedChats(here, value) : value);
      moved += 1;
    } catch {
      // storage full: keep what fitted
    }
  }
  return moved;
}

/** Runs the move once per device. Never throws, and never holds the page up for long. */
export function moveHistoryHere(timeoutMs = 2_500): Promise<void> {
  const DONE = "ask-history-moved";
  return new Promise((resolve) => {
    try {
      if (window.localStorage.getItem(DONE)) return resolve();
    } catch {
      return resolve();
    }
    const frame = document.createElement("iframe");
    const finish = () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      frame.remove();
      resolve();
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== MAIN_ORIGIN || e.source !== frame.contentWindow) return;
      const data = e.data as { type?: unknown; items?: unknown } | null;
      if (data?.type !== HISTORY_MESSAGE) return;
      try {
        storeMoved(data.items, window.localStorage);
        window.localStorage.setItem(DONE, "1");
      } catch {
        // storage blocked: nothing to keep it in
      }
      finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    window.addEventListener("message", onMessage);
    frame.hidden = true;
    frame.title = "Moving your saved conversations";
    frame.src = `${MAIN_ORIGIN}${HISTORY_FRAME_PATH}`;
    document.body.appendChild(frame);
  });
}

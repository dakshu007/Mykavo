/**
 * Ask Kavo conversations, kept in the person's own browser (localStorage).
 * The server only holds a 24-hour working copy to finish long answers, so
 * this is the real history: the sidebar, reopening a chat, and the context
 * sent back to resume a chat whose server copy has expired.
 *
 * Keyed per signed-in person (storageKey from /api/ask/conversations), so
 * two people sharing a computer never see each other's chats. Every access
 * is wrapped: storage can be full, blocked or wiped, and the chat must keep
 * working without it.
 */

import type { ImageRef } from "@/lib/ask/images";
import type { ProposalView } from "@/lib/ask/proposals";

export type AnswerFeedback = "up" | "down";

export type LocalMessage =
  /** Pictures are only named here; they are kept in ui-images.ts. */
  | { role: "user"; text: string; images?: ImageRef[] }
  | {
      role: "assistant";
      text: string;
      checks: string[];
      proposals?: ProposalView[];
      /** The person's thumbs up or down. The server keeps it too, without the text (api/ask/feedback). */
      feedback?: AnswerFeedback;
      /** True when the person stopped the answer before it finished. */
      stopped?: boolean;
      /** AI credits the answer used. */
      credits?: number;
    };

export interface LocalConversation {
  id: string;
  title: string;
  model: string | null;
  updatedAt: number;
  messages: LocalMessage[];
  /** Kept at the top of the sidebar. Optional: older saves have none. */
  pinned?: boolean;
  /** The website picked under the box while it was going on. */
  site?: string;
  /** True once the person renamed it, so later saves keep their title. */
  renamed?: boolean;
}

const PREFIX = "mykavo-ask:";
const MAX_CONVERSATIONS = 50;
const MAX_MESSAGES = 200;

function keyFor(storageKey: string): string {
  return `${PREFIX}${storageKey}`;
}

function isConversation(v: unknown): v is LocalConversation {
  if (!v || typeof v !== "object") return false;
  const c = v as Partial<LocalConversation>;
  return typeof c.id === "string" && typeof c.title === "string" && Array.isArray(c.messages);
}

/** Newest first. Empty when storage is unavailable or holds something unexpected. */
export function loadConversations(storageKey: string): LocalConversation[] {
  try {
    const raw = window.localStorage.getItem(keyFor(storageKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isConversation).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function write(storageKey: string, list: LocalConversation[]): void {
  let items = list.slice(0, MAX_CONVERSATIONS);
  // When storage is full, drop the oldest chats until it fits.
  while (items.length > 0) {
    try {
      window.localStorage.setItem(keyFor(storageKey), JSON.stringify(items));
      return;
    } catch {
      items = items.slice(0, -1);
    }
  }
}

/**
 * Insert or update one conversation. `replaces` drops an older id it
 * supersedes. A pin or a name the person gave it carries over, so saving a
 * new answer never undoes them.
 */
export function saveConversation(storageKey: string, conversation: LocalConversation, replaces?: string | null): void {
  const all = loadConversations(storageKey);
  const previous = all.find((c) => c.id === conversation.id) ?? (replaces ? all.find((c) => c.id === replaces) : undefined);
  const others = all.filter((c) => c.id !== conversation.id && c.id !== replaces);
  const trimmed: LocalConversation = { ...conversation, messages: conversation.messages.slice(-MAX_MESSAGES) };
  if (previous?.pinned && trimmed.pinned === undefined) trimmed.pinned = true;
  if (previous?.renamed && !trimmed.renamed) {
    trimmed.title = previous.title;
    trimmed.renamed = true;
  }
  write(storageKey, [trimmed, ...others]);
}

/** Change one saved conversation in place, without moving it in the list. */
function update(storageKey: string, id: string, fn: (c: LocalConversation) => LocalConversation): void {
  const all = loadConversations(storageKey);
  if (!all.some((c) => c.id === id)) return;
  write(
    storageKey,
    all.map((c) => (c.id === id ? fn(c) : c)),
  );
}

export function setPinned(storageKey: string, id: string, pinned: boolean): void {
  update(storageKey, id, (c) => ({ ...c, pinned }));
}

/** A blank name puts the automatic title back on the next save. */
export function renameConversation(storageKey: string, id: string, title: string): void {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 120);
  update(storageKey, id, (c) => (clean ? { ...c, title: clean, renamed: true } : { ...c, renamed: false }));
}

/** Replace the messages of a saved conversation, keeping its place and time. */
export function replaceMessages(storageKey: string, id: string, messages: LocalMessage[]): void {
  update(storageKey, id, (c) => ({ ...c, messages: messages.slice(-MAX_MESSAGES) }));
}

export function removeConversation(storageKey: string, id: string): void {
  write(
    storageKey,
    loadConversations(storageKey).filter((c) => c.id !== id),
  );
}

export function findConversation(storageKey: string, id: string): LocalConversation | null {
  return loadConversations(storageKey).find((c) => c.id === id) ?? null;
}

/** The ids of every picture a saved conversation still shows. */
export function namedImages(conversations: readonly LocalConversation[]): Set<string> {
  return new Set(conversations.flatMap((c) => c.messages.flatMap((m) => (m.role === "user" ? (m.images ?? []).map((i) => i.id) : []))));
}

/* Recent sites: the domains this person asked about, newest first. */

const SITES_PREFIX = "mykavo-ask-sites:";
const MAX_SITES = 8;

export function loadRecentSites(storageKey: string): string[] {
  try {
    const raw = window.localStorage.getItem(`${SITES_PREFIX}${storageKey}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is string => typeof s === "string" && s.length > 0 && s.length < 254).slice(0, MAX_SITES);
  } catch {
    return [];
  }
}

export function saveRecentSites(storageKey: string, sites: readonly string[]): void {
  try {
    window.localStorage.setItem(`${SITES_PREFIX}${storageKey}`, JSON.stringify(sites.slice(0, MAX_SITES)));
  } catch {
    // storage full or blocked: recent sites are a convenience
  }
}

/* The website picked under the box: where a new conversation starts. */

const PICKED_PREFIX = "mykavo-ask-site:";

export function loadPickedSite(storageKey: string): string | null {
  try {
    const host = window.localStorage.getItem(`${PICKED_PREFIX}${storageKey}`);
    return host && host.length < 254 ? host : null;
  } catch {
    return null;
  }
}

export function savePickedSite(storageKey: string, host: string): void {
  try {
    window.localStorage.setItem(`${PICKED_PREFIX}${storageKey}`, host);
  } catch {
    // storage full or blocked: the pick still holds until the page closes
  }
}

/* An unsent question, so a reload or a closed tab does not lose it. */

const DRAFT_PREFIX = "mykavo-ask-draft:";

export function loadDraft(storageKey: string): string {
  try {
    return window.localStorage.getItem(`${DRAFT_PREFIX}${storageKey}`)?.slice(0, 4000) ?? "";
  } catch {
    return "";
  }
}

export function saveDraft(storageKey: string, text: string): void {
  try {
    const key = `${DRAFT_PREFIX}${storageKey}`;
    if (text.trim()) window.localStorage.setItem(key, text.slice(0, 4000));
    else window.localStorage.removeItem(key);
  } catch {
    // storage blocked: the draft just is not kept
  }
}

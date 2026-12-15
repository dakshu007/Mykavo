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

import type { ProposalView } from "@/lib/ask/proposals";

export type LocalMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; checks: string[]; proposals?: ProposalView[] };

export interface LocalConversation {
  id: string;
  title: string;
  model: string | null;
  updatedAt: number;
  messages: LocalMessage[];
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

/** Insert or update one conversation. `replaces` drops an older id it supersedes. */
export function saveConversation(storageKey: string, conversation: LocalConversation, replaces?: string | null): void {
  const others = loadConversations(storageKey).filter((c) => c.id !== conversation.id && c.id !== replaces);
  const trimmed = { ...conversation, messages: conversation.messages.slice(-MAX_MESSAGES) };
  write(storageKey, [trimmed, ...others]);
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

/**
 * Ask Kavo sidebar logic: searching saved conversations and grouping them
 * by when they were last used. Pure, so it is easy to test.
 */

import type { LocalConversation } from "@/lib/ask/local-store";

export type ConversationGroupLabel = "Pinned" | "Today" | "Yesterday" | "Previous 7 days" | "Older";

export interface ConversationGroup<T> {
  label: ConversationGroupLabel;
  items: T[];
}

interface Groupable {
  updatedAt: number;
  pinned?: boolean;
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Pinned first, then by day, in the person's local time. Empty groups are left out. */
export function groupConversations<T extends Groupable>(items: readonly T[], now: number = Date.now()): ConversationGroup<T>[] {
  const today = startOfDay(now);
  const yesterday = startOfDay(today - 12 * 3600_000);
  // Seven days counting today: the six days before it.
  const weekAgo = startOfDay(today - 5.5 * 24 * 3600_000);
  const order: ConversationGroupLabel[] = ["Pinned", "Today", "Yesterday", "Previous 7 days", "Older"];
  const buckets = new Map<ConversationGroupLabel, T[]>(order.map((l) => [l, []]));
  const sorted = [...items].sort((a, b) => b.updatedAt - a.updatedAt);
  for (const item of sorted) {
    let label: ConversationGroupLabel;
    if (item.pinned) label = "Pinned";
    else if (item.updatedAt >= today) label = "Today";
    else if (item.updatedAt >= yesterday) label = "Yesterday";
    else if (item.updatedAt >= weekAgo) label = "Previous 7 days";
    else label = "Older";
    buckets.get(label)!.push(item);
  }
  return order.map((label) => ({ label, items: buckets.get(label)! })).filter((g) => g.items.length > 0);
}

export interface SearchHit {
  conversation: LocalConversation;
  /** A short piece of a message around the match, when the title did not match. */
  snippet: string | null;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Markdown reduced to readable words: no fences, table pipes, heading marks or emphasis. */
export function plainText(markdown: string): string {
  return collapse(
    markdown
      .replace(/```[\w+#-]*\n?/g, " ")
      .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, " ")
      .replace(/\|/g, " ")
      .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
      .replace(/(\*\*|__|\*|`)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"),
  );
}

/** A window of text around the first match, with "..." where it was cut. */
export function snippetAround(text: string, query: string, radius = 40): string | null {
  const flat = plainText(text);
  const at = flat.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return null;
  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + query.length + radius);
  return `${start > 0 ? "..." : ""}${flat.slice(start, end).trim()}${end < flat.length ? "..." : ""}`;
}

/** Conversations whose title or messages contain the query (case-insensitive). */
export function searchConversations(list: readonly LocalConversation[], query: string): SearchHit[] {
  const q = collapse(query);
  if (!q) return list.map((conversation) => ({ conversation, snippet: null }));
  const lower = q.toLowerCase();
  const hits: SearchHit[] = [];
  for (const conversation of list) {
    if (conversation.title.toLowerCase().includes(lower)) {
      hits.push({ conversation, snippet: null });
      continue;
    }
    for (const m of conversation.messages) {
      const snippet = snippetAround(m.text, q);
      if (snippet) {
        hits.push({ conversation, snippet });
        break;
      }
    }
  }
  return hits;
}

/**
 * The fix board: every item of every fix list Kavo has written for this
 * person, gathered from the conversations on their device and grouped by
 * site. Ticks are shared with the lists inside the answers (ui-checklist),
 * so ticking in one place ticks in both. Pure: no storage here.
 */

import type { LocalConversation } from "@/lib/ask/local-store";
import { checklistKey, isTicked, ticksFor, type ChecklistState } from "@/lib/ask/ui-checklist";
import { withoutCode } from "@/lib/ask/ui-findings";
import { siteFor } from "@/lib/ask/ui-thread";

export interface FixItem {
  key: string;
  text: string;
  done: boolean;
  conversationId: string;
  answerIndex: number;
}

export interface SiteFixes {
  /** The site's domain, or null for lists about no site in particular. */
  site: string | null;
  items: FixItem[];
  done: number;
  updatedAt: number;
}

const TASK = /^\s*[-*+]\s+\[([ xX])\]\s+(\S.*)$/gm;

/** Inline markdown reduced to the words it renders as, so keys match the rendered list. */
export function plainInline(md: string): string {
  return md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(?<![\w*])\*(?!\s)(.+?)\*(?!\w)/g, "$1")
    .replace(/`+([^`]+)`+/g, "$1")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+.!|>-])/g, "$1")
    .trim();
}

export function fixItemsIn(text: string): { key: string; text: string; fromAnswer: boolean }[] {
  return [...withoutCode(text).matchAll(TASK)].map((m) => {
    const plain = plainInline(m[2]);
    return { key: checklistKey(plain), text: plain, fromAnswer: m[1] !== " " };
  });
}

/**
 * Newest list first for each site. An item repeated by a later audit of the
 * same site appears once, in its latest form.
 */
export function buildFixBoard(conversations: readonly LocalConversation[], checks: ChecklistState): SiteFixes[] {
  const bySite = new Map<string, SiteFixes & { seen: Set<string> }>();
  for (const c of [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const ticks = ticksFor(checks, c.id);
    for (let i = c.messages.length - 1; i >= 0; i--) {
      const m = c.messages[i];
      if (m.role !== "assistant") continue;
      const found = fixItemsIn(m.text);
      if (found.length === 0) continue;
      const site = siteFor(c.messages, i);
      let group = bySite.get(site ?? "");
      if (!group) bySite.set(site ?? "", (group = { site, items: [], done: 0, updatedAt: c.updatedAt, seen: new Set() }));
      for (const item of found) {
        if (group.seen.has(item.key)) continue;
        group.seen.add(item.key);
        const done = isTicked(ticks[i], item.key, item.fromAnswer);
        if (done) group.done += 1;
        group.items.push({ key: item.key, text: item.text, done, conversationId: c.id, answerIndex: i });
      }
    }
  }
  return [...bySite.values()]
    .map(({ site, items, done, updatedAt }) => ({ site, items, done, updatedAt }))
    .sort((a, b) => Number(a.done === a.items.length) - Number(b.done === b.items.length) || b.updatedAt - a.updatedAt);
}

export function openFixCount(board: readonly SiteFixes[]): number {
  return board.reduce((n, s) => n + s.items.length - s.done, 0);
}

/** The question that has Kavo re-check the fixes the person says are done. */
export function verifyFixesPrompt(group: SiteFixes): string {
  const done = group.items.filter((i) => i.done).slice(0, 12);
  const list = (done.length > 0 ? done : group.items.slice(0, 12)).map((i) => `- ${i.text}`).join("\n");
  const where = group.site ? ` on ${group.site}` : "";
  return `${done.length > 0 ? "I've made these fixes" : "Check where these fixes stand"}${where}. Check the live site now and tell me, for each one, whether it is really fixed:\n${list}`.slice(0, 3900);
}

export function helpWithFixPrompt(group: SiteFixes, item: FixItem): string {
  return `Help me with this fix${group.site ? ` on ${group.site}` : ""}, step by step, with the exact code or setting to use: ${item.text}`.slice(0, 3900);
}

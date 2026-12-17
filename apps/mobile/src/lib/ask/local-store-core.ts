/**
 * Ask Kavo conversations kept on the phone - the pure rules, so they can be
 * unit-tested without a device. The web keeps the same history in the
 * browser (apps/web/src/lib/ask/local-store.ts); the server only holds a
 * 24-hour working copy to finish long answers.
 *
 * Storage shape (AsyncStorage, see ./local-store.ts):
 *   mykavo-ask:<storageKey>:index      the list: id, title, model, time, pin
 *   mykavo-ask:<storageKey>:c:<id>     one conversation's messages
 * Split, rather than one entry like the browser, because Android's
 * AsyncStorage refuses a single value much past 2MB, and fifty long audits
 * would pass that. Keyed by the server's per-person storageKey, so two
 * people signing in on one phone never see each other's chats.
 */

import type { LocalConversationMeta, LocalMessage, ProposalView } from "./types";

export const MAX_CONVERSATIONS = 50;
export const MAX_MESSAGES = 200;
/** Per-conversation ceiling, comfortably under Android's per-value limit. */
export const MAX_CONVERSATION_BYTES = 1_200_000;
export const MAX_DRAFT_CHARS = 4_000;

const PREFIX = "mykavo-ask:";

export const storeKeys = {
  index: (storageKey: string) => `${PREFIX}${storageKey}:index`,
  conversation: (storageKey: string, id: string) => `${PREFIX}${storageKey}:c:${id}`,
  checks: (storageKey: string) => `mykavo-ask-checks:${storageKey}`,
  draft: (storageKey: string) => `mykavo-ask-draft:${storageKey}`,
  model: (storageKey: string) => `mykavo-ask-model:${storageKey}`,
};

function isMeta(v: unknown): v is LocalConversationMeta {
  if (!v || typeof v !== "object") return false;
  const c = v as Partial<LocalConversationMeta>;
  return (
    typeof c.id === "string" &&
    c.id.length > 0 &&
    typeof c.title === "string" &&
    typeof c.updatedAt === "number" &&
    (c.model === null || c.model === undefined || typeof c.model === "string")
  );
}

/** Pinned first, then newest first. */
export function sortIndex(list: readonly LocalConversationMeta[]): LocalConversationMeta[] {
  return [...list].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
}

/** Read the stored index; empty for anything missing or malformed. */
export function parseIndex(raw: string | null): LocalConversationMeta[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: LocalConversationMeta[] = [];
    for (const item of parsed) {
      if (!isMeta(item) || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({ ...item, model: item.model ?? null });
    }
    return sortIndex(out);
  } catch {
    return [];
  }
}

function isProposal(v: unknown): v is ProposalView {
  if (!v || typeof v !== "object") return false;
  const p = v as Partial<ProposalView>;
  return typeof p.id === "string" && typeof p.title === "string" && typeof p.status === "string";
}

/** Read one conversation's stored messages, dropping anything malformed. */
export function parseMessages(raw: string | null): LocalMessage[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: LocalMessage[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const m = item as Record<string, unknown>;
      if (typeof m.text !== "string") continue;
      if (m.role === "user") {
        out.push({ role: "user", text: m.text });
      } else if (m.role === "assistant") {
        const checks = Array.isArray(m.checks) ? m.checks.filter((c): c is string => typeof c === "string") : [];
        const proposals = Array.isArray(m.proposals) ? m.proposals.filter(isProposal) : [];
        out.push({
          role: "assistant",
          text: m.text,
          checks,
          ...(proposals.length ? { proposals } : {}),
          ...(m.feedback === "up" || m.feedback === "down" ? { feedback: m.feedback } : {}),
          ...(m.stopped === true ? { stopped: true } : {}),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * The messages to store: the newest MAX_MESSAGES, then the oldest dropped
 * until the conversation fits its byte ceiling. Never empty if it had a
 * message - the newest one is always kept (cut short if it alone is huge).
 */
export function capMessages(messages: readonly LocalMessage[]): LocalMessage[] {
  let list = messages.slice(-MAX_MESSAGES);
  while (list.length > 1 && JSON.stringify(list).length > MAX_CONVERSATION_BYTES) {
    list = list.slice(Math.max(1, Math.floor(list.length / 8)));
  }
  if (list.length === 1 && JSON.stringify(list).length > MAX_CONVERSATION_BYTES) {
    const only = list[0];
    list = [{ ...only, text: only.text.slice(-Math.floor(MAX_CONVERSATION_BYTES / 2)) }];
  }
  return list;
}

/**
 * Insert or update one conversation in the index. `replaces` drops an older
 * id it supersedes (a chat whose expired server copy was restored under a
 * new id). A pin, or a name the person gave it, carries over. Returns the
 * new index and the ids that fell out of it, whose messages should go too.
 */
export function upsertIndex(
  index: readonly LocalConversationMeta[],
  entry: LocalConversationMeta,
  replaces?: string | null,
): { index: LocalConversationMeta[]; dropped: string[] } {
  const previous = index.find((c) => c.id === entry.id) ?? (replaces ? index.find((c) => c.id === replaces) : undefined);
  const others = index.filter((c) => c.id !== entry.id && c.id !== replaces);
  const next: LocalConversationMeta = { ...entry };
  if (previous?.pinned && next.pinned === undefined) next.pinned = true;
  if (previous?.renamed && !next.renamed) {
    next.title = previous.title;
    next.renamed = true;
  }
  const all = sortIndex([next, ...others]);
  // Pinned chats are never the ones dropped for space.
  const unpinnedOverflow = all.filter((c) => !c.pinned).slice(Math.max(0, MAX_CONVERSATIONS - all.filter((c) => c.pinned).length));
  const droppedIds = new Set(unpinnedOverflow.map((c) => c.id));
  const dropped = [...droppedIds];
  if (replaces && replaces !== entry.id && index.some((c) => c.id === replaces)) dropped.push(replaces);
  return { index: all.filter((c) => !droppedIds.has(c.id)), dropped };
}

export function setPinnedIn(index: readonly LocalConversationMeta[], id: string, pinned: boolean): LocalConversationMeta[] {
  return sortIndex(index.map((c) => (c.id === id ? { ...c, pinned } : c)));
}

/** A blank name puts the automatic title back on the next save. */
export function renameIn(index: readonly LocalConversationMeta[], id: string, title: string): LocalConversationMeta[] {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 120);
  return index.map((c) => (c.id === id ? (clean ? { ...c, title: clean, renamed: true } : { ...c, renamed: false }) : c));
}

export function removeFrom(index: readonly LocalConversationMeta[], id: string): LocalConversationMeta[] {
  return index.filter((c) => c.id !== id);
}

/** A draft worth keeping: trimmed to the composer's limit, empty when blank. */
export function cleanDraft(text: string): string {
  return text.trim() ? text.slice(0, MAX_DRAFT_CHARS) : "";
}

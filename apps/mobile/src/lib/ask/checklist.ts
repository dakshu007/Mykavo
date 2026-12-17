/**
 * The fix checklist: task lists in Kavo's answers (`- [ ] item`) become
 * boxes the person can tick. Ticks are kept on this device only, per
 * conversation and answer, keyed by the item's text so they survive a
 * restart. A port of apps/web/src/lib/ask/ui-checklist.ts; storage lives in
 * ./local-store.ts so this file stays pure and testable.
 */

/** Ticks for one answer: item key to ticked. Only items the person touched are stored. */
export type AnswerTicks = Record<string, boolean>;

interface ConversationTicks {
  /** Last change, for pruning the oldest. */
  t: number;
  /** Answer index in the thread to its ticks. */
  m: Record<string, AnswerTicks>;
}

export type ChecklistState = Record<string, ConversationTicks>;

export const MAX_CHECKLIST_CONVERSATIONS = 60;
export const MAX_CHECKLIST_ITEMS = 100;

/** A stable key for an item: its text, whitespace collapsed, lowercased, capped. */
export function checklistKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 160);
}

/** Read a stored state, dropping anything malformed. */
export function parseChecklistState(raw: string | null): ChecklistState {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: ChecklistState = {};
    for (const [conv, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const v = value as { t?: unknown; m?: unknown };
      if (typeof v.t !== "number" || !v.m || typeof v.m !== "object") continue;
      const m: Record<string, AnswerTicks> = {};
      for (const [msg, ticks] of Object.entries(v.m as Record<string, unknown>)) {
        if (!ticks || typeof ticks !== "object") continue;
        const clean: AnswerTicks = {};
        for (const [k, ticked] of Object.entries(ticks as Record<string, unknown>)) {
          if (typeof ticked === "boolean") clean[k] = ticked;
        }
        m[msg] = clean;
      }
      out[conv] = { t: v.t, m };
    }
    return out;
  } catch {
    return {};
  }
}

/** All ticks stored for a conversation, by answer index. */
export function ticksFor(state: ChecklistState, conversationId: string): Record<number, AnswerTicks> {
  const conv = state[conversationId];
  if (!conv) return {};
  const out: Record<number, AnswerTicks> = {};
  for (const [k, v] of Object.entries(conv.m)) {
    const i = Number(k);
    if (Number.isInteger(i) && i >= 0) out[i] = v;
  }
  return out;
}

/** A new state with one item ticked or unticked; keeps at most the newest conversations. */
export function withTick(
  state: ChecklistState,
  conversationId: string,
  answerIndex: number,
  key: string,
  ticked: boolean,
  now = Date.now(),
): ChecklistState {
  const conv = state[conversationId] ?? { t: now, m: {} };
  const answer = { ...(conv.m[String(answerIndex)] ?? {}), [key]: ticked };
  const keys = Object.keys(answer);
  // A runaway list never grows storage without bound: keep the latest items.
  const capped: AnswerTicks =
    keys.length > MAX_CHECKLIST_ITEMS
      ? Object.fromEntries(keys.slice(-MAX_CHECKLIST_ITEMS).map((k) => [k, answer[k]]))
      : answer;
  const next: ChecklistState = {
    ...state,
    [conversationId]: { t: now, m: { ...conv.m, [String(answerIndex)]: capped } },
  };
  const ids = Object.keys(next);
  if (ids.length <= MAX_CHECKLIST_CONVERSATIONS) return next;
  const keep = ids.sort((a, b) => next[b].t - next[a].t).slice(0, MAX_CHECKLIST_CONVERSATIONS);
  return Object.fromEntries(keep.map((id) => [id, next[id]]));
}

/** Forget a deleted conversation's ticks. */
export function withoutConversation(state: ChecklistState, conversationId: string): ChecklistState {
  if (!(conversationId in state)) return state;
  const next = { ...state };
  delete next[conversationId];
  return next;
}

/** Whether an item is ticked: the person's choice if they made one, else what the answer said ([x]). */
export function isTicked(ticks: AnswerTicks | undefined, key: string, fromAnswer: boolean): boolean {
  const own = ticks?.[key];
  return typeof own === "boolean" ? own : fromAnswer;
}

/** "2 of 5" for a list. */
export function checklistProgress(
  items: readonly { key: string; fromAnswer: boolean }[],
  ticks: AnswerTicks | undefined,
): { done: number; total: number } {
  return { done: items.filter((i) => isTicked(ticks, i.key, i.fromAnswer)).length, total: items.length };
}

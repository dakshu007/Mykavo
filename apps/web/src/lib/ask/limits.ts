/**
 * Ask Kavo's limits and prices: pure, so they can be tested without a
 * database or the API.
 *
 * Two independent guards keep the AI credit safe:
 *  - per workspace, a number of questions by plan (free: a lifetime taste;
 *    paid: a daily allowance), counted from the questions people typed;
 *  - across everyone, a hard dollar cap per UTC day, summed from the
 *    ai_usage ledger, so no single day can drain the credit.
 */

export const ASK_FEATURE = "ask_kavo";

export const DEFAULT_ASK_MODEL = "claude-opus-5-5";

/** USD per day across every user when ASK_KAVO_DAILY_BUDGET_USD is unset. */
export const DEFAULT_DAILY_BUDGET_USD = 12;

/** Most tool rounds in one answer before Kavo is asked to wrap up. */
export const MAX_TOOL_ROUNDS = 8;

/** Longest question a person may type, in characters. */
export const MAX_QUESTION_CHARS = 4_000;

export type AskQuota =
  | { kind: "lifetime"; questions: number }
  | { kind: "daily"; questions: number };

/**
 * Questions per plan. Free gets a taste (the first audit plus follow-ups),
 * once; paid plans get a daily allowance.
 */
export function askQuotaFor(planId: string): AskQuota {
  switch (planId) {
    case "agency":
      return { kind: "daily", questions: 60 };
    case "pro":
      return { kind: "daily", questions: 30 };
    case "starter":
      return { kind: "daily", questions: 15 };
    default:
      return { kind: "lifetime", questions: 6 };
  }
}

/** Start of the UTC day, the window daily quotas and the budget count in. */
export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** The daily cap in micro-USD; a bad or negative value falls back to the default. */
export function dailyBudgetMicroUsd(raw: string | undefined): number {
  const usd = raw === undefined || raw.trim() === "" ? DEFAULT_DAILY_BUDGET_USD : Number(raw);
  if (!Number.isFinite(usd) || usd < 0) return DEFAULT_DAILY_BUDGET_USD * 1_000_000;
  return Math.floor(usd * 1_000_000);
}

interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
}

/** USD per million tokens, which is exactly micro-USD per token. */
const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export interface AskUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens?: number | null;
  cacheReadTokens?: number | null;
}

/**
 * One response's cost in micro-USD, rounded up so the budget never
 * undercounts. Cache writes cost 1.25x input. A model not in the table (a
 * fallback, a new id) is priced as Opus, the dearest, never as free.
 */
export function askCostMicroUsd(model: string, usage: AskUsage): number {
  const price = PRICES[model] ?? PRICES[DEFAULT_ASK_MODEL]!;
  return Math.ceil(
    usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      (usage.cacheCreationTokens ?? 0) * price.input * 1.25 +
      (usage.cacheReadTokens ?? 0) * price.cacheRead,
  );
}

/** A sidebar title from the first question: one line, at most 60 characters. */
export function conversationTitle(question: string): string {
  const line = question.replace(/\s+/g, " ").trim();
  if (line.length <= 60) return line || "New conversation";
  return `${line.slice(0, 57).trimEnd()}...`;
}

/** The first http(s) URL or bare domain in a question, for the conversation's site. */
export function findSiteUrl(question: string): string | null {
  const full = /\bhttps?:\/\/[^\s<>"')]+/i.exec(question);
  if (full) return full[0].replace(/[.,;:!?]+$/, "");
  const bare = /\b((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(\/[^\s<>"')]*)?/i.exec(question);
  if (!bare) return null;
  return `https://${bare[0].replace(/[.,;:!?]+$/, "")}`;
}

/**
 * Ask Kavo's limits and prices: pure, so they can be tested without a
 * database or the API.
 *
 * Independent guards keep the AI credit safe:
 *  - per workspace, AI credits by plan (free: once; paid: every month),
 *    counted from what its answers really cost in the ai_usage ledger, so an
 *    answer stopped early only uses what ran up to then;
 *  - across everyone, hard dollar caps per UTC day and per UTC month, plus a
 *    small daily pool of its own for free workspaces (so a crowd of throwaway
 *    accounts can never use up what paying customers need).
 * Every call is held against these before it starts (lib/ask/spend.ts).
 */

import { CUSTOMER_CHECK_FEATURE } from "@mykavo/shared/customer-check";
import { REVIEW_REWARD_FEATURE } from "@mykavo/shared/reviews";

export const ASK_FEATURE = "ask_kavo";

/**
 * Everything that changes a workspace's AI credits: the answers, checks of
 * what customers see (a flat price, set with the feature's other limits in
 * packages/shared/src/customer-check.ts), and the reward for a review (a
 * negative amount, so it adds credits). Only answers are model spend.
 */
export const CREDIT_FEATURES: string[] = [ASK_FEATURE, CUSTOMER_CHECK_FEATURE, REVIEW_REWARD_FEATURE];

/** Ledger rows that are real money paid for AI: not the flat credit price of a check, and not credits given away. */
export const AI_SPEND = { feature: { notIn: [CUSTOMER_CHECK_FEATURE, REVIEW_REWARD_FEATURE] } };

/**
 * The models Ask Kavo offers, fastest first, under Kavo's own names: Swift is
 * Claude Haiku, Pro is Claude Sonnet and Max is Claude Opus. Each plan unlocks
 * a set: Free has Swift; Pro and Agency add the other two. Starter is off sale
 * but keeps what it had, in case a stored plan ever names it.
 * `minPlan` is the cheapest plan that unlocks the model (shown on locked
 * models in the picker).
 */
export const ASK_MODELS = [
  { id: "claude-haiku-5-5", name: "Kavo Swift", blurb: "Quick answers, fewest credits", minPlan: "free" },
  { id: "claude-sonnet-5-6", name: "Kavo Pro", blurb: "Fast and sharp, every day", minPlan: "pro" },
  { id: "claude-opus-5-6", name: "Kavo Max", blurb: "Deepest thinking, most credits", minPlan: "pro" },
] as const;

export type AskModelId = (typeof ASK_MODELS)[number]["id"];

/** The model priced when one is unknown (the dearest), and Pro/Agency's default. */
export const DEFAULT_ASK_MODEL: AskModelId = "claude-opus-5-6";

/**
 * Each model's older version. Conversations and apps that still name the old
 * one get the new one (currentModelId), and an account that cannot use the
 * new one yet falls back to the old one instead of failing.
 */
const OLDER_VERSION: Partial<Record<AskModelId, string>> = {
  "claude-sonnet-5-6": "claude-sonnet-5-5",
  "claude-opus-5-6": "claude-opus-5-5",
};

export function olderVersionOf(model: string): string | null {
  return OLDER_VERSION[model as AskModelId] ?? null;
}

/** The current id for a model named by an older conversation or app. */
export function currentModelId(model: string): string {
  return Object.entries(OLDER_VERSION).find(([, old]) => old === model)?.[0] ?? model;
}

/** Models with no server-side refusal fallback (the request must not ask for one). */
export const NO_FALLBACK_MODELS: ReadonlySet<string> = new Set(["claude-haiku-5-5"]);

/** Plans that may pick between more than one model. */
export function canChooseModel(planId: string): boolean {
  return allowedModels(planId).length > 1;
}

/** The models a plan may use, in picker order. */
export function allowedModels(planId: string): AskModelId[] {
  switch (planId) {
    case "pro":
    case "agency":
      return ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"];
    case "starter":
      return ["claude-haiku-5-5", "claude-sonnet-5-6"];
    default:
      return ["claude-haiku-5-5"];
  }
}

/** A plan's starting model: its best one. Max for Pro and Agency, Pro for Starter, Swift for Free. */
export function defaultModelFor(planId: string): AskModelId {
  const allowed = allowedModels(planId);
  return allowed[allowed.length - 1]!;
}

/**
 * The model to run: the requested one when the plan allows it, else the
 * plan's default. Re-checked on every request, so a downgraded plan stops
 * getting a model at once, even in an old conversation that picked it.
 */
export function resolveAskModel(planId: string, requested: string | null | undefined): AskModelId {
  const allowed = allowedModels(planId);
  const wanted = requested ? currentModelId(requested) : null;
  return allowed.find((m) => m === wanted) ?? defaultModelFor(planId);
}

/** USD per day across every user when ASK_KAVO_DAILY_BUDGET_USD is unset. */
export const DEFAULT_DAILY_BUDGET_USD = 12;

/** USD per UTC month across every user when ASK_KAVO_MONTHLY_BUDGET_USD is unset. Raise it as paying customers grow. */
export const DEFAULT_MONTHLY_BUDGET_USD = 60;

/** USD per day that all free workspaces share when ASK_KAVO_FREE_DAILY_BUDGET_USD is unset: a few hundred quick answers. */
export const DEFAULT_FREE_DAILY_BUDGET_USD = 1.5;

/** Model calls one workspace may have running at once. */
export function maxRunning(planId: string): number {
  return planId === "free" ? 2 : 6;
}

/** Credits an answer that has already started may go past the allowance to finish. */
export function overdraftCredits(planId: string): number {
  return planId === "free" ? 5 : 50;
}

/** Most times one answer is carried on in a new request after being cut mid-sentence. */
export const MAX_CARRY_ONS = 8;

/** Most tool rounds in one answer before Kavo is asked to wrap up. */
export const MAX_TOOL_ROUNDS = 8;

/** Longest question a person may type, in characters. */
export const MAX_QUESTION_CHARS = 4_000;

/** One AI credit is one US cent of model cost, so an answer costs what it really used. */
export const CREDIT_MICRO_USD = 10_000;

/** Free gets its credits once; paid plans get them every calendar month (UTC). */
export type AskQuota = { kind: "lifetime" | "monthly"; credits: number };

/** AI credits per plan, shared by everyone in the workspace. */
export function askQuotaFor(planId: string): AskQuota {
  switch (planId) {
    case "agency":
      return { kind: "monthly", credits: 3_000 };
    case "pro":
      return { kind: "monthly", credits: 800 };
    case "starter":
      return { kind: "monthly", credits: 400 };
    default:
      return { kind: "lifetime", credits: 20 };
  }
}

/** A cost in credits, to a hundredth. */
export function toCredits(microUsd: number): number {
  return Math.round((microUsd / CREDIT_MICRO_USD) * 100) / 100;
}

/** What is left of an allowance, to a tenth and never below zero. */
export function creditsLeft(quota: AskQuota, spentMicroUsd: number): number {
  return Math.max(0, Math.floor((quota.credits - spentMicroUsd / CREDIT_MICRO_USD) * 10) / 10);
}

/** "800 AI credits a month", for plan cards and pages. */
export function creditsLine(planId: string): string {
  const q = askQuotaFor(planId);
  return `${q.credits.toLocaleString("en-US")} AI credits ${q.kind === "lifetime" ? "to start" : "a month"}`;
}

/** Start of the UTC month, when monthly credits start again. */
export function startOfUtcMonth(now: Date, monthsAhead = 0): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsAhead, 1));
}

/** Plans that can use fixes and hosting actions (Beta). */
export function canUseFixes(planId: string): boolean {
  return planId === "pro" || planId === "agency";
}

/**
 * A conversation lives through deploys, plan changes and model switches, and
 * each can change the system prompt or the tools. Thinking blocks are tied to
 * the exact prompt that produced them, so replaying them after such a change
 * is a 400. "drop_block" makes the API leave those blocks out and answer
 * anyway: Kavo keeps every message and check, and only re-thinks.
 */
export const THINKING = { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } } as const;

/** Models that send short progress notes between checks when asked to. */
export function sendsNotes(model: string): boolean {
  return !NO_FALLBACK_MODELS.has(model);
}

/** Beta headers for a model: always the setting above; a refusal fallback and progress notes where the model has them. */
export function askBetas(model: string, notes = false): string[] {
  return [
    "thinking-binding-controls-2026-08-01",
    ...(NO_FALLBACK_MODELS.has(model) ? [] : ["server-side-fallback-2026-07-01"]),
    ...(notes ? ["thinking-display-updates-2026-08-18"] : []),
  ];
}

/** Start of the UTC day, the window the budget counts in. */
export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** A dollar setting in micro-USD; a missing, bad or negative value falls back to the default, never to "no cap". */
function budgetMicroUsd(raw: string | undefined, fallbackUsd: number): number {
  const usd = raw === undefined || raw.trim() === "" ? fallbackUsd : Number(raw);
  return Math.floor((Number.isFinite(usd) && usd >= 0 ? usd : fallbackUsd) * 1_000_000);
}

export function dailyBudgetMicroUsd(raw: string | undefined): number {
  return budgetMicroUsd(raw, DEFAULT_DAILY_BUDGET_USD);
}

export function monthlyBudgetMicroUsd(raw: string | undefined): number {
  return budgetMicroUsd(raw, DEFAULT_MONTHLY_BUDGET_USD);
}

export function freeDailyBudgetMicroUsd(raw: string | undefined): number {
  return budgetMicroUsd(raw, DEFAULT_FREE_DAILY_BUDGET_USD);
}

/** Why a model call may not start. */
export type SpendStop = "daily" | "monthly" | "free_daily" | "credits" | "running";

/** All amounts in micro-USD. */
export interface SpendState {
  plan: string;
  /** A round of an answer already under way, rather than a new question. */
  answering: boolean;
  spentToday: number;
  spentThisMonth: number;
  freeSpentToday: number;
  workspaceSpent: number;
  /** This workspace's model calls running now. */
  running: number;
  dailyBudget: number;
  monthlyBudget: number;
  freeDailyBudget: number;
}

/** The first limit that is used up, or null when the call may start. */
export function spendStop(s: SpendState): SpendStop | null {
  if (s.spentThisMonth >= s.monthlyBudget) return "monthly";
  if (s.spentToday >= s.dailyBudget) return "daily";
  if (s.plan === "free" && s.freeSpentToday >= s.freeDailyBudget) return "free_daily";
  const credits = askQuotaFor(s.plan).credits + (s.answering ? overdraftCredits(s.plan) : 0);
  if (s.workspaceSpent >= credits * CREDIT_MICRO_USD) return "credits";
  if (s.running >= maxRunning(s.plan)) return "running";
  return null;
}

interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
}

/** USD per million tokens, which is exactly micro-USD per token. */
const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

const HAIKU_LONG_PROMPT_TOKENS = 100_000;
const HAIKU_LONG_PROMPT_PRICE: ModelPrice = { input: 0.5, output: 2.5, cacheRead: 0.05 };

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
  let price = PRICES[model] ?? PRICES[DEFAULT_ASK_MODEL]!;
  // Haiku 5.5 has a second rate card for prompts over 100K tokens.
  const promptTokens = usage.inputTokens + (usage.cacheCreationTokens ?? 0) + (usage.cacheReadTokens ?? 0);
  if (model === "claude-haiku-5-5" && promptTokens > HAIKU_LONG_PROMPT_TOKENS) price = HAIKU_LONG_PROMPT_PRICE;
  return Math.ceil(
    usage.inputTokens * price.input +
      usage.outputTokens * price.output +
      (usage.cacheCreationTokens ?? 0) * price.input * 1.25 +
      (usage.cacheReadTokens ?? 0) * price.cacheRead,
  );
}

const CHARS_PER_TOKEN = 3.5;
/** Output held for a round before it starts; most use less. */
const HELD_OUTPUT_TOKENS = 3_000;
/** What the models write in a second, thinking included. */
const OUTPUT_TOKENS_PER_SECOND = 60;
const TOKENS_PER_IMAGE = 1_600;

/** What a round is likely to use, held before it starts: `fixedChars` is the prompt and tools, which are normally cached. */
export function estimateRound(chars: { fixedChars: number; historyChars: number; images: number }): AskUsage {
  return {
    inputTokens: 0,
    cacheReadTokens: Math.ceil(chars.fixedChars / CHARS_PER_TOKEN),
    cacheCreationTokens: Math.ceil(chars.historyChars / CHARS_PER_TOKEN) + chars.images * TOKENS_PER_IMAGE,
    outputTokens: HELD_OUTPUT_TOKENS,
  };
}

/**
 * Output tokens of a round that was cut off. The API only reports them at the
 * end, so a cut round would look nearly free although everything written (and
 * thought) up to then is billed.
 */
export function cutOutputTokens(reported: number, writtenChars: number, runMs: number): number {
  return Math.max(reported, Math.ceil(writtenChars / CHARS_PER_TOKEN), Math.ceil((Math.max(0, runMs) / 1000) * OUTPUT_TOKENS_PER_SECOND));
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

/** How long the server keeps its working copy of a conversation. */
export const SERVER_COPY_TTL_MS = 24 * 60 * 60 * 1000;

/** Most of an earlier conversation, from the browser, sent back to resume it. */
export const MAX_HISTORY_CHARS = 30_000;
export const MAX_HISTORY_MESSAGES = 40;

export interface HistoryItem {
  role: "user" | "assistant";
  text: string;
}

/** Marks the restored transcript so it is never shown as the person's question. */
export const EARLIER_OPEN = "<earlier_conversation>";
export const EARLIER_CLOSE = "</earlier_conversation>";

/**
 * The earlier part of a conversation the browser kept, as one text block for
 * the model: newest messages kept when it is too long, capped in size so a
 * tampered history can never run up the bill. Null when there is nothing.
 */
export function earlierTranscript(history: HistoryItem[] | undefined): string | null {
  if (!history || history.length === 0) return null;
  const lines: string[] = [];
  let used = 0;
  for (const item of history.slice(-MAX_HISTORY_MESSAGES).reverse()) {
    const text = item.text.trim();
    if (!text) continue;
    const line = `${item.role === "user" ? "User" : "Kavo"}: ${text}`;
    if (used + line.length > MAX_HISTORY_CHARS) break;
    lines.unshift(line);
    used += line.length;
  }
  if (lines.length === 0) return null;
  return `${EARLIER_OPEN}\nThe earlier part of this conversation, restored from the user's browser:\n\n${lines.join("\n\n")}\n${EARLIER_CLOSE}`;
}

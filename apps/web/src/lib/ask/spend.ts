import { prisma, type Prisma } from "@mykavo/database";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import {
  ASK_FEATURE,
  CREDIT_FEATURES,
  askCostMicroUsd,
  dailyBudgetMicroUsd,
  freeDailyBudgetMicroUsd,
  monthlyBudgetMicroUsd,
  spendStop,
  askQuotaFor,
  startOfUtcDay,
  startOfUtcMonth,
  type AskUsage,
  type SpendStop,
} from "@/lib/ask/limits";

/**
 * Ask Kavo's money guard. Every model call is paid for before it is made:
 * holdSpend books an estimate in the ai_usage ledger under one database lock,
 * and settleSpend replaces it with the real cost afterwards. So any number of
 * requests at once see each other's cost, and a call whose request dies half
 * way stays counted at its estimate instead of vanishing.
 */

/** A hold this old belongs to a request the host has already stopped. */
const RUNNING_WINDOW_MS = 35_000;

type Db = Pick<Prisma.TransactionClient, "aiUsage">;

/** Why this workspace may not use the model right now, or null. `answering`: a started answer may finish a little past its credits. */
export async function readSpendStop(
  db: Db,
  workspaceId: string,
  plan: string,
  answering: boolean,
  now: Date = new Date(),
): Promise<SpendStop | null> {
  const sum = async (where: Prisma.AiUsageWhereInput): Promise<number> =>
    (await db.aiUsage.aggregate({ where, _sum: { costMicroUsd: true } }))._sum.costMicroUsd ?? 0;
  const day = startOfUtcDay(now);
  const month = startOfUtcMonth(now);
  const free = plan === "free";
  const quota = askQuotaFor(plan);
  const spentToday = await sum({ feature: ASK_FEATURE, createdAt: { gte: day } });
  const spentThisMonth = await sum({ feature: ASK_FEATURE, createdAt: { gte: month } });
  const freeSpentToday = free ? await sum({ feature: ASK_FEATURE, plan: "free", createdAt: { gte: day } }) : 0;
  const workspaceSpent = await sum({
    workspaceId,
    feature: { in: CREDIT_FEATURES },
    ...(quota.kind === "monthly" ? { createdAt: { gte: month } } : {}),
  });
  const running = answering
    ? await db.aiUsage.count({
        where: { workspaceId, feature: ASK_FEATURE, outcome: "running", createdAt: { gte: new Date(now.getTime() - RUNNING_WINDOW_MS) } },
      })
    : 0;
  return spendStop({
    plan,
    answering,
    spentToday,
    spentThisMonth,
    freeSpentToday,
    workspaceSpent,
    running,
    dailyBudget: dailyBudgetMicroUsd(env.ASK_KAVO_DAILY_BUDGET_USD),
    monthlyBudget: monthlyBudgetMicroUsd(env.ASK_KAVO_MONTHLY_BUDGET_USD),
    freeDailyBudget: freeDailyBudgetMicroUsd(env.ASK_KAVO_FREE_DAILY_BUDGET_USD),
  });
}

/** Book the estimated cost of a call that is about to start, or say why it may not. */
export async function holdSpend(params: {
  workspaceId: string;
  plan: string;
  model: string;
  estimate: AskUsage;
}): Promise<{ ok: true; id: string } | { ok: false; stop: SpendStop }> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ask-kavo-spend')::int8)`;
    const stop = await readSpendStop(tx, params.workspaceId, params.plan, true);
    if (stop) return { ok: false as const, stop };
    const row = await tx.aiUsage.create({
      data: {
        feature: ASK_FEATURE,
        outcome: "running",
        workspaceId: params.workspaceId,
        plan: params.plan,
        ...ledgerFields(params.model, params.estimate),
      },
      select: { id: true },
    });
    return { ok: true as const, id: row.id };
  });
}

/** Replace a hold with what the call really used. Returns its cost. */
export async function settleSpend(id: string, model: string, usage: AskUsage, outcome: "ok" | "unusable"): Promise<number> {
  const fields = ledgerFields(model, usage);
  try {
    await prisma.aiUsage.updateMany({ where: { id }, data: { ...fields, outcome } });
  } catch (err) {
    // The hold stays, so the call is still counted; never fail the answer for it.
    logger.error("ask: could not settle usage", { error: err instanceof Error ? err.message : String(err) });
  }
  return fields.costMicroUsd;
}

/** The API refused the call before running it: nothing was billed. */
export async function releaseSpend(id: string): Promise<void> {
  await prisma.aiUsage.deleteMany({ where: { id, outcome: "running" } }).catch((err: unknown) => {
    logger.error("ask: could not release a hold", { error: err instanceof Error ? err.message : String(err) });
  });
}

function ledgerFields(model: string, u: AskUsage) {
  return {
    model,
    inputTokens: u.inputTokens + (u.cacheCreationTokens ?? 0) + (u.cacheReadTokens ?? 0),
    outputTokens: u.outputTokens,
    costMicroUsd: askCostMicroUsd(model, u),
  };
}

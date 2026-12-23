import { prisma } from "@mykavo/database";
import { CREDIT_FEATURES, askQuotaFor, creditsLeft, startOfUtcMonth } from "@/lib/ask/limits";

export interface AskCredits {
  kind: "lifetime" | "monthly";
  total: number;
  left: number;
  /** When a monthly allowance starts again; null for Free's one-time credits. */
  resetsAt: string | null;
}

/** The workspace's AI credits: this month's on paid plans, one-time on Free. */
export async function askCredits(workspaceId: string, planId: string, now: Date = new Date()): Promise<AskCredits> {
  const quota = askQuotaFor(planId);
  const monthly = quota.kind === "monthly";
  const spent = await prisma.aiUsage.aggregate({
    where: { workspaceId, feature: { in: CREDIT_FEATURES }, ...(monthly ? { createdAt: { gte: startOfUtcMonth(now) } } : {}) },
    _sum: { costMicroUsd: true },
  });
  return {
    kind: quota.kind,
    total: quota.credits,
    left: creditsLeft(quota, spent._sum.costMicroUsd ?? 0),
    resetsAt: monthly ? startOfUtcMonth(now, 1).toISOString() : null,
  };
}

/** Only what is left, for a check that needs a set number of credits. */
export async function askCreditsLeft(workspaceId: string, planId: string): Promise<number> {
  return (await askCredits(workspaceId, planId)).left;
}

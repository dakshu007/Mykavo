import { prisma } from "@mykavo/database";
import { REVIEW_REWARD_FEATURE } from "@mykavo/shared/reviews";
import { CREDIT_FEATURES, askQuotaFor, creditsLeft, startOfUtcMonth, toCredits } from "@/lib/ask/limits";

export interface AskCredits {
  kind: "lifetime" | "monthly";
  /** The plan's credits plus any given for a review. */
  total: number;
  left: number;
  /** When a monthly allowance starts again; null for Free's one-time credits. */
  resetsAt: string | null;
}

/** The workspace's AI credits: this month's on paid plans, one-time on Free. */
export async function askCredits(workspaceId: string, planId: string, now: Date = new Date()): Promise<AskCredits> {
  const quota = askQuotaFor(planId);
  const monthly = quota.kind === "monthly";
  const rows = await prisma.aiUsage.groupBy({
    by: ["feature"],
    where: { workspaceId, feature: { in: CREDIT_FEATURES }, ...(monthly ? { createdAt: { gte: startOfUtcMonth(now) } } : {}) },
    _sum: { costMicroUsd: true },
  });
  const net = rows.reduce((sum, r) => sum + (r._sum.costMicroUsd ?? 0), 0);
  const given = -(rows.find((r) => r.feature === REVIEW_REWARD_FEATURE)?._sum.costMicroUsd ?? 0);
  return {
    kind: quota.kind,
    total: quota.credits + toCredits(given),
    left: creditsLeft(quota, net),
    resetsAt: monthly ? startOfUtcMonth(now, 1).toISOString() : null,
  };
}

/** Only what is left, for a check that needs a set number of credits. */
export async function askCreditsLeft(workspaceId: string, planId: string): Promise<number> {
  return (await askCredits(workspaceId, planId)).left;
}

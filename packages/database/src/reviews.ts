/**
 * Reviews in the database (docs/REVIEWS.md): who has left one, who was asked,
 * and the credits a review earns. The reward is one ai_usage row with a
 * negative amount. Its id is the workspace's own, so a workspace can never be
 * rewarded twice, however many people or requests arrive at once.
 */

import type { PrismaClient } from "@prisma/client";
import { REVIEW_CREDITS, REVIEW_REWARD_FEATURE, type ReviewSource } from "@mykavo/shared";

/** One AI credit is one US cent (CREDIT_MICRO_USD in apps/web/src/lib/ask/limits.ts). */
const CREDIT_MICRO_USD = 10_000;

const rewardId = (workspaceId: string) => `${REVIEW_REWARD_FEATURE}:${workspaceId}`;

export interface ReviewState {
  reviewed: boolean;
  /** The workspace already has its reward, from this person or a teammate. */
  rewarded: boolean;
  closes: number;
  closedAt: Date | null;
  askedAt: Date | null;
}

export async function readReviewState(db: PrismaClient, who: { userId: string; workspaceId: string }): Promise<ReviewState> {
  const [review, reward, ask] = await Promise.all([
    db.productReview.findUnique({ where: { userId: who.userId }, select: { id: true } }),
    db.aiUsage.findUnique({ where: { id: rewardId(who.workspaceId) }, select: { id: true } }),
    db.reviewAsk.findUnique({ where: { userId: who.userId } }),
  ]);
  return {
    reviewed: review !== null,
    rewarded: reward !== null,
    closes: ask?.closes ?? 0,
    closedAt: ask?.closedAt ?? null,
    askedAt: ask?.askedAt ?? null,
  };
}

/** Ask Kavo is about to show the question. */
export async function markReviewAsked(db: PrismaClient, userId: string, now: Date = new Date()): Promise<void> {
  await db.reviewAsk.upsert({ where: { userId }, create: { userId, askedAt: now }, update: { askedAt: now } });
}

/** "Not now". A second press within a minute (two tabs, a double click) counts once. */
export async function closeReviewAsk(db: PrismaClient, userId: string, now: Date = new Date()): Promise<void> {
  await db.reviewAsk.createMany({ data: [{ userId }], skipDuplicates: true });
  await db.reviewAsk.updateMany({
    where: { userId, OR: [{ closedAt: null }, { closedAt: { lt: new Date(now.getTime() - 60_000) } }] },
    data: { closes: { increment: 1 }, closedAt: now },
  });
}

export type SubmitReviewResult = { ok: true; id: string; credits: number } | { ok: false; reason: "already" };

/** Store a review and give its credits, together or not at all. The rating never changes what is given. */
export async function submitReview(
  db: PrismaClient,
  input: {
    userId: string;
    workspaceId: string;
    plan: string;
    rating: number;
    text: string | null;
    canPublish: boolean;
    source: ReviewSource;
  },
): Promise<SubmitReviewResult> {
  return db.$transaction(async (tx) => {
    const created = await tx.productReview.createMany({ data: [input], skipDuplicates: true });
    if (created.count === 0) return { ok: false as const, reason: "already" as const };
    const reward = await tx.aiUsage.createMany({
      data: [
        {
          id: rewardId(input.workspaceId),
          feature: REVIEW_REWARD_FEATURE,
          outcome: "ok",
          workspaceId: input.workspaceId,
          model: "none",
          inputTokens: 0,
          outputTokens: 0,
          costMicroUsd: -REVIEW_CREDITS * CREDIT_MICRO_USD,
          plan: input.plan,
        },
      ],
      skipDuplicates: true,
    });
    const credits = reward.count === 1 ? REVIEW_CREDITS : 0;
    const row = await tx.productReview.update({ where: { userId: input.userId }, data: { credits }, select: { id: true } });
    return { ok: true as const, id: row.id, credits };
  });
}

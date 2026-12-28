import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { closeReviewAsk, markReviewAsked, readReviewState, submitReview } from "./reviews";

const prisma = new PrismaClient();
const RUN = `review-test-${process.pid}`;
const [A, B] = [`${RUN}-a`, `${RUN}-b`] as const;
let workspaceId = "";

const review = (userId: string, rating: number) =>
  submitReview(prisma, { userId, workspaceId, plan: "free", rating, text: null, canPublish: false, source: "ask" });
const clean = async () => {
  await prisma.productReview.deleteMany({ where: { userId: { in: [A, B] } } });
  await prisma.reviewAsk.deleteMany({ where: { userId: { in: [A, B] } } });
  await prisma.aiUsage.deleteMany({ where: { workspaceId } });
};

beforeAll(async () => {
  await prisma.user.create({ data: { id: A, name: "Alex", email: `${A}@example.com`, emailVerified: true } });
  workspaceId = (await prisma.workspace.create({ data: { name: RUN, ownerId: A } })).id;
});
beforeEach(clean);
afterAll(async () => {
  await clean();
  await prisma.workspace.delete({ where: { id: workspaceId } });
  await prisma.user.delete({ where: { id: A } });
  await prisma.$disconnect();
});

describe("reviews", () => {
  it("gives one star the same credits as five", async () => {
    expect(await review(A, 1)).toMatchObject({ ok: true, credits: 25 });
    await clean();
    expect(await review(A, 5)).toMatchObject({ ok: true, credits: 25 });
    const row = await prisma.aiUsage.findFirstOrThrow({ where: { workspaceId } });
    expect(row).toMatchObject({ feature: "review_reward", costMicroUsd: -250_000 });
  });

  it("rewards a person once and a workspace once, even at the same moment", async () => {
    const results = await Promise.all([review(A, 4), review(A, 4), review(B, 2), review(B, 2)]);
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.reduce((n, r) => n + (r.ok ? r.credits : 0), 0)).toBe(25);
    expect(await prisma.aiUsage.count({ where: { workspaceId } })).toBe(1);
    expect(await readReviewState(prisma, { userId: B, workspaceId })).toMatchObject({ reviewed: true, rewarded: true });
  });

  it("refuses a rating outside 1 to 5 and gives nothing for it", async () => {
    await expect(review(A, 6)).rejects.toThrow();
    expect(await prisma.aiUsage.count({ where: { workspaceId } })).toBe(0);
  });

  it("counts Not now once per press", async () => {
    const now = new Date();
    await markReviewAsked(prisma, A, now);
    await closeReviewAsk(prisma, A, now);
    await closeReviewAsk(prisma, A, new Date(now.getTime() + 500));
    expect(await readReviewState(prisma, { userId: A, workspaceId })).toMatchObject({ closes: 1, askedAt: now, reviewed: false });
    await closeReviewAsk(prisma, A, new Date(now.getTime() + 61 * 86_400_000));
    expect((await readReviewState(prisma, { userId: A, workspaceId })).closes).toBe(2);
  });
});

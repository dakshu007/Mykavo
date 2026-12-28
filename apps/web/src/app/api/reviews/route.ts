import { NextResponse } from "next/server";
import { z } from "zod";
import { platformAdminEmails, prisma, submitReview } from "@mykavo/database";
import { lowReviewEmail, sendEmail } from "@mykavo/email";
import { displayPersonName } from "@mykavo/shared";
import { REVIEW_LOW_STARS, REVIEW_TEXT_MAX } from "@mykavo/shared/reviews";
import { env } from "@/lib/env";
import { getWorkspacePlan } from "@/lib/limits";
import { logger } from "@/lib/logger";
import { reviewBlock } from "@/lib/reviews";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSession, resolveCurrentMembership } from "@/lib/session";

/**
 * Leave a review (docs/REVIEWS.md). One per person. The reward is the same
 * for every rating and is given once per workspace, in the same transaction
 * as the review. 1 to 3 stars: the admin gets an email straight away.
 */
const schema = z.object({
  rating: z.number().int().min(1, "Pick a number of stars.").max(5),
  text: z.string().trim().max(REVIEW_TEXT_MAX, `Keep it under ${REVIEW_TEXT_MAX.toLocaleString("en-US")} characters.`).optional(),
  canPublish: z.boolean(),
  source: z.enum(["ask", "dashboard", "link"]),
});
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return fail("Please sign in first.", 401);
  const { user } = session;
  if (!rateLimit(`review:${user.id}`, { limit: 10, windowMs: 60_000 }).allowed) return fail("Slow down a moment.", 429);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Could not save that.", 400);
  const blocked = reviewBlock(user);
  if (blocked) return fail(blocked, 403);
  const membership = await resolveCurrentMembership(user.id);
  if (!membership) return fail("Not found", 404);

  const { rating, canPublish, source } = parsed.data;
  const text = parsed.data.text || null;
  const plan = await getWorkspacePlan(membership.workspace.id);
  try {
    const result = await submitReview(prisma, {
      userId: user.id,
      workspaceId: membership.workspace.id,
      plan: plan.id,
      rating,
      text,
      canPublish,
      source,
    });
    if (!result.ok) return fail("You have already left a review. Thank you.", 409);
    logger.info("reviews: new review", { reviewId: result.id, rating, source, credits: result.credits });
    if (rating <= REVIEW_LOW_STARS) await alertAdmin({ name: displayPersonName(user.name, user.email), email: user.email, rating, text, plan: plan.name });
    return NextResponse.json({ ok: true, credits: result.credits });
  } catch (err) {
    logger.error("reviews: could not save a review", { error: err instanceof Error ? err.message : String(err) });
    return fail("Could not save your review. Please try again.", 500);
  }
}

/** Never fails the review: it is saved and listed for the admin either way. */
async function alertAdmin(review: { name: string; email: string; rating: number; text: string | null; plan: string }): Promise<void> {
  const admins = platformAdminEmails();
  if (admins.length === 0) return;
  const base = (env.APP_URL ?? "https://mykavo.app").replace(/\/+$/, "");
  try {
    const result = await sendEmail({ to: admins, ...lowReviewEmail({ ...review, reviewsUrl: `${base}/dashboard/reviews` }), replyTo: review.email });
    if (!result.ok) logger.error("reviews: admin alert failed", { error: result.error });
  } catch (err) {
    logger.error("reviews: admin alert failed", { error: err instanceof Error ? err.message : String(err) });
  }
}

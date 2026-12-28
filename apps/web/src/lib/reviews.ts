import { isInternalEmail, markReviewAsked, prisma, readReviewState } from "@mykavo/database";
import { mayAskForReview, oldEnoughToReview } from "@mykavo/shared/reviews";
import { logger } from "@/lib/logger";

/**
 * Who may be asked for a review, and when (docs/REVIEWS.md). Decided here, on
 * the server: the browser is only told yes or no.
 */

export interface Reviewer {
  id: string;
  email: string;
  emailVerified?: boolean | null;
  createdAt: Date;
}

/** Why this person can't leave a review yet, in words for them; null when they can. */
export function reviewBlock(user: Reviewer, now: Date = new Date()): string | null {
  // Our own accounts would make the average untrue.
  if (isInternalEmail(user.email)) return "MyKavo's own accounts can't leave reviews.";
  if (user.emailVerified !== true) return "Please confirm your email address first.";
  if (!oldEnoughToReview(new Date(user.createdAt), now)) return "Use MyKavo for a few days first, then tell us what you think.";
  return null;
}

/** Ask now? Never throws: a review question is never worth breaking a page for. */
export async function shouldAskForReview(user: Reviewer, workspaceId: string, where: "ask" | "dashboard", now: Date = new Date()): Promise<boolean> {
  if (reviewBlock(user, now)) return false;
  try {
    const s = await readReviewState(prisma, { userId: user.id, workspaceId });
    const ask = mayAskForReview({ ...s, accountCreatedAt: new Date(user.createdAt), done: s.reviewed || s.rewarded }, where, now);
    if (!ask) return false;
    if (where === "ask") await markReviewAsked(prisma, user.id, now);
    return ask;
  } catch (err) {
    logger.error("reviews: could not decide whether to ask", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** How long after MyKavo helped the dashboard may ask. */
const HELPED_WINDOW_MS = 5 * 24 * 60 * 60 * 1000;

/** A change someone approved, or a serious problem that is fixed now, in the last few days. */
export async function helpedRecently(workspaceId: string, now: Date = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - HELPED_WINDOW_MS);
  const change = await prisma.changeEvent.findFirst({
    where: {
      website: { workspaceId },
      OR: [
        { status: "APPROVED", approvedAt: { gte: since } },
        { status: "RESOLVED", severity: { in: ["HIGH", "CRITICAL"] }, resolvedAt: { gte: since } },
      ],
    },
    select: { id: true },
  });
  return change !== null;
}

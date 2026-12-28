import type { Metadata } from "next";
import { prisma, readReviewState } from "@mykavo/database";
import { askQuotaFor } from "@/lib/ask/limits";
import { getWorkspacePlan } from "@/lib/limits";
import { reviewBlock } from "@/lib/reviews";
import { getCurrentMembership, requireSession } from "@/lib/session";
import { ReviewCard } from "@/components/reviews/review-card";
import { Card } from "@/components/ui/card";

export const metadata: Metadata = { title: "Leave a review", robots: { index: false } };

/** Open to everyone at any time, so people who are unhappy get the same chance (docs/REVIEWS.md). */
export default async function LeaveReviewPage() {
  const session = await requireSession();
  const { workspace } = await getCurrentMembership(session.user.id, session.user.name);
  const [state, plan] = await Promise.all([
    readReviewState(prisma, { userId: session.user.id, workspaceId: workspace.id }),
    getWorkspacePlan(workspace.id),
  ]);
  const message = state.reviewed ? "You have already left a review. Thank you, we read every one." : reviewBlock(session.user);
  return (
    <div className="max-w-xl">
      {message ? (
        <Card>
          <h1 className="text-[15px] font-semibold text-ink">Leave a review</h1>
          <p className="mt-1 text-[13.5px] leading-6 text-ink-secondary">{message}</p>
        </Card>
      ) : (
        <ReviewCard source="link" monthly={askQuotaFor(plan.id).kind === "monthly"} />
      )}
    </div>
  );
}

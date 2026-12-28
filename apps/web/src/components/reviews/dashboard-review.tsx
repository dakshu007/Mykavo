import { askQuotaFor } from "@/lib/ask/limits";
import { getWorkspacePlan } from "@/lib/limits";
import { helpedRecently, shouldAskForReview, type Reviewer } from "@/lib/reviews";
import { DashboardReviewCard } from "./dashboard-review-card";

/** The review question on the Overview: only after MyKavo caught or settled something in the last days. */
export async function DashboardReview({ user, workspaceId }: { user: Reviewer; workspaceId: string }) {
  if (!(await shouldAskForReview(user, workspaceId, "dashboard"))) return null;
  if (!(await helpedRecently(workspaceId).catch(() => false))) return null;
  const plan = await getWorkspacePlan(workspaceId);
  return <DashboardReviewCard monthly={askQuotaFor(plan.id).kind === "monthly"} />;
}

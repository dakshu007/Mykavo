"use client";

import { ReviewCard } from "./review-card";

const stay = () => undefined;

/** Client side of the Overview's question: it can be closed, and closing hides it by itself. */
export function DashboardReviewCard({ monthly }: { monthly: boolean }) {
  return <ReviewCard source="dashboard" monthly={monthly} onClosed={stay} />;
}

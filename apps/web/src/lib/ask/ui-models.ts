/** "Starter" or "Pro" for a model the person's plan doesn't include; null when the free plan has it. */
export function planBadge(minPlan: string | undefined): string | null {
  switch (minPlan) {
    case "starter":
      return "Starter";
    case "pro":
      return "Pro";
    case "agency":
      return "Agency";
    default:
      return null;
  }
}

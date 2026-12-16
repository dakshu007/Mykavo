/**
 * How the model picker describes each model: a short speed and depth hint,
 * and the plan badge on a model the person's plan doesn't include.
 */

export interface ModelHint {
  /** One or two words, e.g. "Fastest". */
  label: string;
  /** 1 to 3. */
  speed: number;
  /** 1 to 3. */
  depth: number;
}

/** By model family, so a new version keeps its hint. */
export function modelHint(id: string): ModelHint | null {
  const name = id.toLowerCase();
  if (name.includes("haiku")) return { label: "Fastest", speed: 3, depth: 1 };
  if (name.includes("sonnet")) return { label: "Balanced", speed: 2, depth: 2 };
  if (name.includes("opus")) return { label: "Deepest", speed: 1, depth: 3 };
  return null;
}

/** "Starter" or "Pro" for a locked model; null when the free plan has it. */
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

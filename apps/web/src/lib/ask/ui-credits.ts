/** Words and numbers for AI credits: pure, shared by the chat's sidebar and answers. */

export interface CreditsView {
  /** Free gets its credits once; paid plans get them every month. */
  kind: "lifetime" | "monthly";
  total: number;
  left: number;
  /** When a monthly allowance starts again. */
  resetsAt: string | null;
}

/** "0.4", "7.5", "412": a decimal only while it matters. */
export function creditNumber(n: number): string {
  if (n > 0 && n < 0.1) return "under 0.1";
  return n < 10 ? String(Math.round(n * 10) / 10) : Math.round(n).toLocaleString("en-US");
}

/** "2.5 credits", for one answer. */
export function creditsUsed(n: number): string {
  const shown = creditNumber(n);
  return `${shown} ${shown === "1" ? "credit" : "credits"}`;
}

/** Share left, 0 to 1. */
export function shareLeft(c: CreditsView): number {
  return c.total > 0 ? Math.min(1, Math.max(0, c.left / c.total)) : 0;
}

/** "Resets January 1", or what Free's allowance is. */
export function resetLine(c: CreditsView): string {
  if (!c.resetsAt) return "One-time credits";
  return `Resets ${new Date(c.resetsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}`;
}

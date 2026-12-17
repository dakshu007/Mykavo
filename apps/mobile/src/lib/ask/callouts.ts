/**
 * Callouts in Kavo's answers: GitHub-style alert blockquotes, the same four
 * the web renders (apps/web/src/lib/ask/ui-callouts.ts).
 *
 *   > [!CRITICAL]
 *   > The homepage canonical points to staging.
 *
 * Exactly four kinds (case-insensitive): CRITICAL, WARNING, TIP and OK.
 * Anything else stays an ordinary quote. Pure: no React here.
 */

export type CalloutKind = "critical" | "warning" | "tip" | "ok";

export const CALLOUT_KINDS: readonly CalloutKind[] = ["critical", "warning", "tip", "ok"];

const MARKER = /^\s*\[!(critical|warning|tip|ok)\][ \t]*(?:\r?\n)?/i;

/** The callout kind a quote's text starts with, and the text after the marker. */
export function parseCalloutMarker(text: string): { kind: CalloutKind; rest: string } | null {
  const m = MARKER.exec(text);
  if (!m) return null;
  return { kind: m[1].toLowerCase() as CalloutKind, rest: text.slice(m[0].length) };
}

export function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === "string" && (CALLOUT_KINDS as readonly string[]).includes(value);
}

/** The heading a callout card shows. */
export const CALLOUT_LABELS: Record<CalloutKind, string> = {
  critical: "Critical",
  warning: "Warning",
  tip: "Tip",
  ok: "Looks good",
};

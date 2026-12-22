/**
 * How the person wants answers written. Sent with each question as its own
 * marked block, never mixed into their words, and never shown back to them.
 */

export const ANSWER_STYLES = ["simple", "balanced", "technical"] as const;
export type AnswerStyle = (typeof ANSWER_STYLES)[number];

export const STYLE_OPEN = "<answer_style>";
const STYLE_CLOSE = "</answer_style>";

export const STYLE_LABELS: Record<AnswerStyle, { name: string; blurb: string }> = {
  simple: { name: "Simple", blurb: "Plain words, short, no jargon" },
  balanced: { name: "Balanced", blurb: "Clear, with the evidence" },
  technical: { name: "Technical", blurb: "For developers: exact and complete" },
};

const INSTRUCTIONS: Record<Exclude<AnswerStyle, "balanced">, string> = {
  simple:
    "Write for a business owner who has never built a website: everyday words, short sentences, explain any technical term in a few words the first time, and lead with what it means for their business. Keep code only where they need to paste it.",
  technical:
    "Write for an experienced web developer: precise terms, exact headers, tags, selectors and status codes, complete code, and no basic explanations.",
};

/** The block for a style, or null for the default. */
export function styleBlock(style: AnswerStyle | undefined): string | null {
  if (!style || style === "balanced") return null;
  return `${STYLE_OPEN}${INSTRUCTIONS[style]}${STYLE_CLOSE}`;
}

export function isAnswerStyle(v: unknown): v is AnswerStyle {
  return typeof v === "string" && (ANSWER_STYLES as readonly string[]).includes(v);
}

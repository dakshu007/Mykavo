/**
 * Callouts in Kavo's answers: GitHub-style alert blockquotes.
 *
 *   > [!CRITICAL]
 *   > The homepage canonical points to staging.
 *
 * Exactly four kinds are supported (case-insensitive): CRITICAL, WARNING,
 * TIP and OK. Anything else stays an ordinary blockquote. The remark plugin
 * below marks a matching blockquote with `data-callout` and removes the
 * marker text, so the renderer only has to style it. Pure: no React here.
 */

export type CalloutKind = "critical" | "warning" | "tip" | "ok";

export const CALLOUT_KINDS: readonly CalloutKind[] = ["critical", "warning", "tip", "ok"];

const MARKER = /^\s*\[!(critical|warning|tip|ok)\][ \t]*(?:\r?\n)?/i;

/** The callout kind a blockquote's first text starts with, and the text after the marker. */
export function parseCalloutMarker(text: string): { kind: CalloutKind; rest: string } | null {
  const m = MARKER.exec(text);
  if (!m) return null;
  return { kind: m[1].toLowerCase() as CalloutKind, rest: text.slice(m[0].length) };
}

export function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === "string" && (CALLOUT_KINDS as readonly string[]).includes(value);
}

/* A minimal slice of the mdast shapes the plugin touches. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hProperties?: Record<string, unknown> } & Record<string, unknown>;
}

/** Turn `> [!KIND]` blockquotes into callouts, in place. */
export function markCallouts(tree: MdNode): void {
  const visit = (node: MdNode) => {
    if (node.type === "blockquote") markOne(node);
    node.children?.forEach(visit);
  };
  visit(tree);
}

function markOne(quote: MdNode): void {
  const first = quote.children?.[0];
  if (!first || first.type !== "paragraph" || !first.children?.length) return;
  const lead = first.children[0];
  if (lead.type !== "text" || typeof lead.value !== "string") return;
  const parsed = parseCalloutMarker(lead.value);
  if (!parsed) return;
  lead.value = parsed.rest;
  // "[!TIP]" alone on its line: drop the empty text, and a line break right after it.
  if (lead.value === "") {
    first.children.shift();
    if (first.children[0]?.type === "break") first.children.shift();
  }
  if (first.children.length === 0) quote.children!.shift();
  quote.data = { ...(quote.data ?? {}), hProperties: { ...(quote.data?.hProperties ?? {}), dataCallout: parsed.kind } };
}

/** The remark plugin: `remarkPlugins={[remarkGfm, remarkCallouts]}`. */
export function remarkCallouts() {
  return (tree: unknown) => markCallouts(tree as MdNode);
}

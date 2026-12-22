/**
 * How an answer appears while Kavo writes it. Words arrive from the network
 * in uneven lumps; these helpers turn them into a steady flow of whole words,
 * and hide markdown that is only half written, so nothing flickers.
 */

/** Slowest the text may flow, in characters a second. */
const MIN_RATE = 90;
/** The backlog is written out over about this long, so the text never lags far behind. */
const CATCH_UP_S = 0.7;

/** Where the pen is after some time, in characters. It moves evenly; visibleLength() decides which words to show. */
export function movePen(text: string, pen: number, elapsedMs: number, ending: boolean): number {
  const from = Math.min(pen, text.length);
  const rate = Math.max(MIN_RATE, (text.length - from) / (ending ? CATCH_UP_S / 2 : CATCH_UP_S));
  return Math.min(text.length, from + (rate * elapsedMs) / 1000);
}

/** How much to show for a pen position: whole words only, so nothing is ever cut mid-word. */
export function visibleLength(text: string, pen: number, ending: boolean): number {
  const at = Math.floor(pen);
  if (at >= text.length && ending) return text.length;
  for (let i = Math.min(at, text.length); i > 0; i--) {
    if (/\s/.test(text[i - 1])) return i;
    // A very long word (an address, a hash) is written letter by letter.
    if (at - i > 40) return at;
  }
  return 0;
}

/**
 * The answer cut into its sections, at headings. Each renders on its own, so
 * while the last one grows the finished ones above are never drawn again.
 */
export function splitSections(text: string): string[] {
  const out: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  for (const line of text.split("\n")) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null;
    }
    const previous = current[current.length - 1];
    if (!fence && /^#{1,6}\s/.test(line) && previous !== undefined && previous.trim() === "") {
      out.push(current.join("\n"));
      current = [];
    }
    current.push(line);
  }
  out.push(current.join("\n"));
  return out;
}

/**
 * Tidies the end of an unfinished answer: closes an open **bold** or `code`,
 * shows a half-written link as its words, and holds back list markers,
 * callout tags and tables until there is something to show.
 */
export function settleMarkdown(text: string): string {
  if ((text.match(/^\s{0,3}(`{3,}|~{3,})/gm)?.length ?? 0) % 2 === 1) return text;
  const at = text.lastIndexOf("\n\n");
  const head = at >= 0 ? text.slice(0, at + 2) : "";
  let block = at >= 0 ? text.slice(at + 2) : text;

  const lines = block.split("\n");
  if (lines[0].trimStart().startsWith("|")) {
    // A table shows once its header is complete, then row by row.
    if (lines.length < 3 || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[1])) return head;
    const last = lines[lines.length - 1];
    return head + (last.trim() && !/\|\s*$/.test(last.slice(1)) ? lines.slice(0, -1).join("\n") : block);
  }

  // A marker with nothing after it yet ("-", "##", "> [!WARN", "- [ ]").
  block = block.replace(/(^|\n)[ \t]*(?:>[ \t]*)*(?:#{1,6}|[-*+=_]{1,3}|\d{1,3}[.)]?|>|[-*+][ \t]+\[[ xX]?\]?|>[ \t]*\[![A-Za-z]*)[ \t]*$/, "$1");
  const cut = block.lastIndexOf("\n") + 1;
  const above = block.slice(0, cut);
  let line = block.slice(cut);
  line = line.replace(/!?\[([^\]]*)\]\([^)]*$/, "$1").replace(/!?\[(?![ xX]\]|!)([^\]]*)$/, "$1");
  if ((line.match(/`/g)?.length ?? 0) % 2 === 1) line = line.endsWith("`") ? line.slice(0, -1) : `${line}\``;
  else if ((line.replace(/`[^`]*`/g, "").match(/\*\*/g)?.length ?? 0) % 2 === 1) {
    const trimmed = line.trimEnd();
    line = trimmed.endsWith("**") ? trimmed.slice(0, -2) : `${trimmed.replace(/\*$/, "")}**`;
  }
  return head + above + line;
}

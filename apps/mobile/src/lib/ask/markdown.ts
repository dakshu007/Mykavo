/**
 * A small Markdown parser for Kavo's answers: exactly the subset the web
 * renders with react-markdown + remark-gfm (apps/web/src/components/ask/
 * ask-markdown.tsx), into plain data the phone renders with native views.
 *
 *   blocks:  headings, paragraphs, bullet and numbered lists (nested), task
 *            lists (`- [ ] fix`), fenced code, tables, quotes, the four
 *            `> [!KIND]` callouts, and rules
 *   inline:  bold, italic, strikethrough, `code` and links
 *
 * Deliberately not a dependency: a general Markdown library either brings a
 * DOM-shaped renderer or a large AST toolchain, while answers only need this.
 * It is pure (no React), so it is unit-tested, and it is forgiving of a
 * half-written answer: an unclosed code fence mid-stream is simply code to
 * the end, so text never jumps between styles as it arrives.
 *
 * Safety: nothing here produces markup. Text from a scanned website is only
 * ever drawn as text, and a link is kept only when it is http(s) or mailto.
 */

import { parseCalloutMarker, type CalloutKind } from "./callouts";
import { checklistKey } from "./checklist";

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "del"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: Inline[] };

export interface ListItem {
  /** null for a plain item; whether the ANSWER ticked it for a task item. */
  task: boolean | null;
  /** The checklist key of a task item (its text, normalised). */
  key: string;
  blocks: Block[];
}

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "code"; lang: string | null; text: string }
  | { type: "table"; header: Inline[][]; rows: Inline[][][] }
  | { type: "quote"; blocks: Block[] }
  | { type: "callout"; kind: CalloutKind; blocks: Block[] }
  | { type: "hr" };

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const LIST = /^( *)([-*+]|\d{1,9}[.)])(\s+)(.*)$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const TASK = /^\[( |x|X)\]\s+/;

function isBlank(line: string): boolean {
  return line.trim() === "";
}

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    RULE.test(line) ||
    QUOTE.test(line) ||
    LIST.test(line) ||
    isTableStart(line, next)
  );
}

function isTableStart(line: string, next: string | undefined): boolean {
  return line.includes("|") && next !== undefined && next.includes("-") && TABLE_SEPARATOR.test(next);
}

function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  // Split on pipes that are not escaped.
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === "\\" && row[i + 1] === "|") {
      current += "|";
      i++;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/** Remove up to `count` leading spaces. */
function dedent(line: string, count: number): string {
  let i = 0;
  while (i < count && line[i] === " ") i++;
  return line.slice(i);
}

/** Parse a whole answer into blocks. */
export function parseMarkdown(source: string): Block[] {
  return parseBlocks(source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"), 0);
}

function parseBlocks(lines: string[], depth: number): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith(marker)) {
        body.push(lines[i]);
        i++;
      }
      i++; // the closing fence (or past the end, mid-stream)
      blocks.push({ type: "code", lang: fence[2] || null, text: body.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, children: parseInline(heading[2]) });
      i++;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && !isBlank(lines[i]) && (QUOTE.test(lines[i]) || body.length > 0)) {
        if (!QUOTE.test(lines[i]) && startsBlock(lines[i], lines[i + 1])) break;
        body.push(lines[i].replace(QUOTE, ""));
        i++;
      }
      const joined = body.join("\n");
      const callout = parseCalloutMarker(joined);
      if (callout) {
        blocks.push({ type: "callout", kind: callout.kind, blocks: depth < 6 ? parseBlocks(callout.rest.split("\n"), depth + 1) : [] });
      } else {
        blocks.push({ type: "quote", blocks: depth < 6 ? parseBlocks(body, depth + 1) : [] });
      }
      continue;
    }

    if (isTableStart(line, lines[i + 1])) {
      const header = splitRow(line).map(parseInline);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes("|")) {
        rows.push(splitRow(lines[i]).map(parseInline));
        i++;
      }
      blocks.push({ type: "table", header, rows });
      continue;
    }

    const list = LIST.exec(line);
    if (list) {
      const result = parseList(lines, i, depth);
      blocks.push(result.block);
      i = result.next;
      continue;
    }

    // A paragraph: until a blank line or the start of another block.
    const body: string[] = [line.trim()];
    i++;
    while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i], lines[i + 1])) {
      body.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", children: parseInline(body.join(" ")) });
  }
  return blocks;
}

function parseList(lines: string[], from: number, depth: number): { block: Block; next: number } {
  const first = LIST.exec(lines[from])!;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const start = ordered ? parseInt(first[2], 10) : 1;
  const items: ListItem[] = [];
  let i = from;

  while (i < lines.length) {
    const m = LIST.exec(lines[i]);
    if (!m || Math.abs(m[1].length - indent) > 1 || /\d/.test(m[2]) !== ordered) break;
    const contentIndent = m[1].length + m[2].length + Math.min(4, m[3].length);
    const body: string[] = [m[4]];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      if (isBlank(next)) {
        // A blank line continues the item only if indented content follows.
        let j = i + 1;
        while (j < lines.length && isBlank(lines[j])) j++;
        if (j < lines.length && lines[j].length - lines[j].trimStart().length >= contentIndent) {
          body.push("");
          i++;
          continue;
        }
        break;
      }
      const leading = next.length - next.trimStart().length;
      if (leading >= contentIndent || (leading > indent && LIST.test(next))) {
        body.push(dedent(next, contentIndent));
        i++;
        continue;
      }
      const sibling = LIST.exec(next);
      if (sibling || startsBlock(next, lines[i + 1])) break;
      // Lazy continuation of the item's paragraph.
      body.push(next.trim());
      i++;
    }
    // A blank line between items keeps the list going.
    if (i < lines.length && isBlank(lines[i])) {
      let j = i;
      while (j < lines.length && isBlank(lines[j])) j++;
      const after = j < lines.length ? LIST.exec(lines[j]) : null;
      if (after && Math.abs(after[1].length - indent) <= 1 && /\d/.test(after[2]) === ordered) i = j;
    }

    const task = TASK.exec(body[0]);
    if (task) body[0] = body[0].slice(task[0].length);
    const blocks = depth < 6 ? parseBlocks(body, depth + 1) : [];
    items.push({
      task: task ? task[1] !== " " : null,
      key: task ? checklistKey(plainText(blocks)) : "",
      blocks,
    });
  }

  return { block: { type: "list", ordered, start, items }, next: i };
}

/* --------------------------------- inline --------------------------------- */

function safeHref(href: string): string | null {
  const url = href.trim().replace(/^<|>$/g, "");
  return /^(https?:\/\/|mailto:)/i.test(url) ? url : null;
}

/** Find the closing delimiter, skipping escaped characters. */
function findClose(text: string, delim: string, from: number): number {
  let i = from;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text.startsWith(delim, i)) return i;
    i++;
  }
  return -1;
}

/** Parse inline formatting. Unmatched markers stay as literal text. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) out.push({ type: "text", text: buffer });
    buffer = "";
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (ch === "\\" && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!|~>]/.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }

    if (ch === "`") {
      let ticks = 1;
      while (text[i + ticks] === "`") ticks++;
      const marker = "`".repeat(ticks);
      const close = text.indexOf(marker, i + ticks);
      if (close > i) {
        flush();
        out.push({ type: "code", text: text.slice(i + ticks, close).trim() });
        i = close + ticks;
        continue;
      }
    }

    if (ch === "[") {
      const closeBracket = findClose(text, "]", i + 1);
      if (closeBracket > i && text[closeBracket + 1] === "(") {
        const closeParen = findClose(text, ")", closeBracket + 2);
        if (closeParen > closeBracket) {
          const label = text.slice(i + 1, closeBracket);
          const href = safeHref(text.slice(closeBracket + 2, closeParen).split(/\s+"/)[0]);
          flush();
          if (href) out.push({ type: "link", href, children: parseInline(label) });
          else out.push(...parseInline(label));
          i = closeParen + 1;
          continue;
        }
      }
    }

    if ((ch === "*" || ch === "_") && text[i + 1] === ch) {
      const delim = ch + ch;
      const close = findClose(text, delim, i + 2);
      if (close > i + 2) {
        flush();
        out.push({ type: "strong", children: parseInline(text.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }

    if (ch === "~" && text[i + 1] === "~") {
      const close = findClose(text, "~~", i + 2);
      if (close > i + 2) {
        flush();
        out.push({ type: "del", children: parseInline(text.slice(i + 2, close)) });
        i = close + 2;
        continue;
      }
    }

    if (ch === "*" || ch === "_") {
      // "_" inside a word (snake_case) is not emphasis.
      const prev = i > 0 ? text[i - 1] : " ";
      const opens = text[i + 1] !== undefined && text[i + 1] !== " " && (ch === "*" || !/\w/.test(prev));
      if (opens) {
        const close = findClose(text, ch, i + 1);
        const after = close >= 0 ? text[close + 1] : undefined;
        if (close > i + 1 && text[close - 1] !== " " && (ch === "*" || after === undefined || !/\w/.test(after))) {
          flush();
          out.push({ type: "em", children: parseInline(text.slice(i + 1, close)) });
          i = close + 1;
          continue;
        }
      }
    }

    // A bare web address becomes a link, as GFM autolinks do.
    if ((ch === "h" || ch === "H") && /^https?:\/\//i.test(text.slice(i, i + 8))) {
      const prev = i > 0 ? text[i - 1] : " ";
      if (!/\w/.test(prev)) {
        const m = /^https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"\]]/i.exec(text.slice(i));
        if (m) {
          flush();
          out.push({ type: "link", href: m[0], children: [{ type: "text", text: m[0] }] });
          i += m[0].length;
          continue;
        }
      }
    }

    buffer += ch;
    i++;
  }
  flush();
  return out;
}

/** The plain text of inline content (for keys, copy and accessibility). */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => (n.type === "text" || n.type === "code" ? n.text : inlineText(n.children)))
    .join("");
}

/** The plain text of blocks. */
export function plainText(blocks: readonly Block[]): string {
  return blocks
    .map((b) => {
      switch (b.type) {
        case "heading":
        case "paragraph":
          return inlineText(b.children);
        case "list":
          return b.items.map((item) => plainText(item.blocks)).join(" ");
        case "code":
          return b.text;
        case "table":
          return [b.header, ...b.rows].map((row) => row.map(inlineText).join(" ")).join(" ");
        case "quote":
        case "callout":
          return plainText(b.blocks);
        case "hr":
          return "";
      }
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Task items of a list, for the checklist's "2 of 5". */
export function taskItems(list: Extract<Block, { type: "list" }>): { key: string; fromAnswer: boolean }[] {
  return list.items.filter((item) => item.task !== null).map((item) => ({ key: item.key, fromAnswer: item.task === true }));
}

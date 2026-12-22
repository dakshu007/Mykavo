/**
 * "Check what customers see": what may be checked, and the fixed rules that
 * decide each result.
 *
 * The browser only reports what is on the page (PageView: the visible text
 * with its position, and the buttons and links). Everything here is pure, so
 * the same page always gives the same answer and every rule can be tested
 * without a browser. No AI is involved in a result.
 *
 * Three outcomes, and the third matters most: when the page could not be
 * read, or does not say clearly which value belongs to what was asked, the
 * check is "unknown" (shown as "Could not check"). It is never turned into a
 * pass or a fail.
 */

import { z } from "zod";
import { findMoney, findPeriod, parseExpectedPrice, sameMoney, type ExpectedPrice, type Money } from "./money";

// ------------------------------------------------------------------ config

/** Checks in one run. */
export const MAX_CUSTOMER_CHECKS = 5;

/** Plans that include it. Free sees it locked. */
export function includesCustomerChecks(planId: string): boolean {
  return planId === "pro" || planId === "agency";
}

/**
 * AI credits one finished check costs, on top of the words of the answer.
 * Nothing is charged when the result is "Could not check".
 */
export const CUSTOMER_CHECK_CREDITS = 5;

/** The ledger entries for these credits. Not model spend, so kept apart from it. */
export const CUSTOMER_CHECK_FEATURE = "ask_customer_check";

/** Kind and statuses of the stored check (the AskProposal table; plain strings there). */
export const CUSTOMER_CHECK_KIND = "customer_check";
export type CustomerCheckStatus = "checking" | "checked" | "locked";

/** A check still unfinished after this long never will be: the card stops waiting. */
export const CUSTOMER_CHECK_STALE_MS = 3 * 60_000;

// ------------------------------------------------------------------ inputs

export const CHECK_TYPES = ["text_visible", "text_not_visible", "button_visible", "button_goes_to"] as const;
export type CheckType = (typeof CHECK_TYPES)[number];

const shortText = (max: number) => z.string().trim().min(1).max(max);

export const customerCheckSchema = z
  .object({
    type: z.enum(CHECK_TYPES),
    /** The text or price to look for, or the words on the button. */
    text: shortText(200),
    /** The plan, product or section it belongs to, e.g. "Pro". */
    near: shortText(80).optional(),
    /** Where the button should go: a full address, a path, or a page name like "signup". */
    goes_to: shortText(500).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.type === "button_goes_to" && !c.goes_to) ctx.addIssue({ code: "custom", message: "goes_to is required for button_goes_to" });
    if (c.type === "text_not_visible" && c.near) ctx.addIssue({ code: "custom", message: "near cannot be used with text_not_visible: the whole page is checked" });
  });
export type CustomerCheck = z.infer<typeof customerCheckSchema>;

export const customerChecksSchema = z.array(customerCheckSchema).min(1).max(MAX_CUSTOMER_CHECKS);

// --------------------------------------------------------------- page view

/** An element that holds visible text or a button. Parents always come before children. */
export interface ViewElement {
  /** Index of the parent, -1 for the top. */
  p: number;
  tag: string;
  /** Position among siblings of the same tag, from 1 (CSS :nth-of-type). */
  n: number;
  /** Position among all siblings, from 0 (the column, for a table cell). */
  c: number;
  id?: string;
  cls?: string;
  /** Inside a frame, a shadow root or an ignored element: a scheduled scan's selector cannot reach it. */
  deep?: 1;
  /** A table cell that spans several columns or rows. */
  span?: 1;
}

/** One visible run of text. Positions are in page pixels. */
export interface ViewText {
  e: number;
  t: string;
  /** Left, top and height of the first line. */
  x: number;
  y: number;
  h: number;
  /** Right edge, top and height of the last line. */
  ex: number;
  ey: number;
  eh: number;
  /** Font size. */
  fs: number;
  /** Crossed out. */
  struck?: 1;
}

export interface ViewControl {
  e: number;
  /** The words on it, as shown. */
  label: string;
  /** Its accessible name (aria-label, image alt), when it has one. */
  name?: string;
  visible: boolean;
  /** Where it goes, resolved against the page; null when it has no link. */
  href: string | null;
}

export interface PageView {
  elements: ViewElement[];
  texts: ViewText[];
  controls: ViewControl[];
  /** The page was too big to read in full. */
  truncated: boolean;
}

// ------------------------------------------------------------------ results

export type Verdict = "pass" | "fail" | "unknown";

export interface CheckResult {
  type: CheckType;
  verdict: Verdict;
  /** What was asked, in words, e.g. "Pro shows $29". */
  label: string;
  expected: string;
  /** What the page shows. For "unknown", why it could not be checked. */
  actual: string;
}

export interface Evaluation extends CheckResult {
  /** The element that holds what was found, for "Keep watching this". */
  element: number | null;
  /** Links whose final address has to be looked up before this can be decided. */
  follow: string[];
}

/** The final address of a link after its redirects; null when it could not be followed. */
export type FollowedLinks = ReadonlyMap<string, string | null>;

export function overallVerdict(results: readonly Pick<CheckResult, "verdict">[]): Verdict {
  if (results.some((r) => r.verdict === "fail")) return "fail";
  if (results.length === 0 || results.some((r) => r.verdict === "unknown")) return "unknown";
  return "pass";
}

/** Credits are charged for an answer, never for "Could not check". */
export function chargeable(results: readonly Pick<CheckResult, "verdict">[]): boolean {
  return overallVerdict(results) !== "unknown";
}

export function checkLabel(c: CustomerCheck): string {
  const where = c.near ? `${c.near}: ` : "";
  switch (c.type) {
    case "text_visible":
      return `${where}shows "${c.text}"`;
    case "text_not_visible":
      return `Does not show "${c.text}"`;
    case "button_visible":
      return `${where}has a "${c.text}" button`;
    case "button_goes_to":
      return `${where}"${c.text}" goes to the right page`;
  }
}

/**
 * How a kept check is saved as a monitored element. A changed text is only
 * emailed by default for CRITICAL elements, and a changed price is exactly
 * what this is for; a missing button or a changed link already is for IMPORTANT.
 */
export function watchElement(c: CustomerCheck): { name: string; importance: "CRITICAL" | "IMPORTANT" } {
  const where = c.near ? `${c.near}: ` : "";
  return c.type === "text_visible"
    ? { name: `${where}${c.text}`.slice(0, 120), importance: "CRITICAL" }
    : { name: `${where}${c.text} button`.slice(0, 120), importance: "IMPORTANT" };
}

export function checkExpected(c: CustomerCheck): string {
  switch (c.type) {
    case "text_visible":
      return c.near ? `${c.text} next to ${c.near}` : `${c.text} on the page`;
    case "text_not_visible":
      return `${c.text} is not on the page`;
    case "button_visible":
      return `A button or link that says "${c.text}"`;
    case "button_goes_to":
      return isPageName(c.goes_to!) ? `A page called "${c.goes_to}"` : c.goes_to!;
  }
}

/** Every check as "Could not check", with one reason: the page itself could not be read. */
export function allUnknown(checks: readonly CustomerCheck[], reason: string): CheckResult[] {
  return checks.map((c) => ({ type: c.type, verdict: "unknown", label: checkLabel(c), expected: checkExpected(c), actual: reason }));
}

// ---------------------------------------------------------------- page text

/** Plain spaces and quotes, no invisible characters; the same length rules for page and question. */
export function plainText(s: string): string {
  return s
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
    .replace(/[\ue000-\uf8ff]/g, "")
    .replace(/[\u2018\u2019\u201b]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\s+/g, " ");
}

/** Lowercase, one character for one character, so positions keep their meaning. */
function lower(s: string): string {
  return Array.from(s, (ch) => {
    const l = ch.toLowerCase();
    return l.length === ch.length ? l : ch;
  }).join("");
}

interface Joined {
  text: string;
  /** Which run of text each stretch came from. */
  parts: { start: number; end: number; i: number }[];
}

/**
 * The words as a person reads them: runs that touch on one line are one word
 * ("$" + "29"), runs with a gap are separate, and small raised digits after a
 * price are its cents ("$29" + small "99" is $29.99).
 */
export function joinTexts(texts: readonly ViewText[], indexes: readonly number[]): Joined {
  let text = "";
  const parts: Joined["parts"] = [];
  let prev: ViewText | null = null;
  for (const i of indexes) {
    const t = texts[i]!;
    let piece = plainText(t.t);
    if (!piece.trim()) {
      if (text && !/[ \n]$/.test(text)) text += " ";
      continue;
    }
    if (prev) {
      const overlap = Math.min(prev.ey + prev.eh, t.y + t.h) - Math.max(prev.ey, t.y);
      const sameLine = overlap > 0.3 * Math.min(prev.eh, t.h);
      const gap = t.x - prev.ex;
      const touching = sameLine && gap < 0.25 * Math.min(prev.fs, t.fs) && gap > -Math.max(prev.fs, t.fs);
      if (!sameLine) text = text.trimEnd() + "\n";
      else if (!touching && !/[ \n]$/.test(text)) text += " ";
      else if (touching && /\d$/.test(text) && (t.fs < 0.95 * prev.fs || t.y + t.h < prev.ey + 0.85 * prev.eh)) {
        // Small or raised digits: two are the cents, one is a footnote.
        if (/^\d{2}$/.test(piece.trim()) && !/[.,]\d+$/.test(text)) text += ".";
        else if (/^\d$/.test(piece.trim())) text += " ";
      }
    }
    if (!text || /[ \n]$/.test(text)) piece = piece.trimStart();
    parts.push({ start: text.length, end: text.length + piece.length, i });
    text += piece;
    prev = t;
  }
  return { text, parts };
}

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;
const WORD = /[\p{L}\p{N}]/u;

/** Where a phrase stands as whole words: "trial" is not in "trials", "50%" is not in "150%". */
export function findPhrase(text: string, phrase: string): { start: number; end: number }[] {
  const hay = lower(text).replace(/\n/g, " ");
  const needle = lower(plainText(phrase).trim());
  if (!needle) return [];
  const out: { start: number; end: number }[] = [];
  const first = needle[0]!;
  const last = needle[needle.length - 1]!;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    const before = hay[at - 1] ?? "";
    const after = hay[end] ?? "";
    if (WORD.test(first) && !UNSPACED.test(first) && WORD.test(before) && !UNSPACED.test(before)) continue;
    if (WORD.test(last) && !UNSPACED.test(last) && WORD.test(after) && !UNSPACED.test(after)) continue;
    // Never the tail or the head of a longer number: "29" in "1,29" or "29.99".
    if (/\d/.test(first) && /[.,]/.test(before) && /\d/.test(hay[at - 2] ?? "")) continue;
    if (/\d/.test(last) && /[.,]/.test(after) && /\d/.test(hay[end + 1] ?? "")) continue;
    out.push({ start: at, end });
  }
  return out;
}

// ------------------------------------------------------------- the page tree

class Tree {
  readonly all: number[];
  /** For each element, the runs of text inside it, in reading order. */
  private readonly inside: number[][];

  constructor(readonly view: PageView) {
    this.all = view.texts.map((_, i) => i);
    this.inside = view.elements.map(() => []);
    view.texts.forEach((t, i) => {
      for (let e = t.e; e >= 0; e = view.elements[e]!.p) this.inside[e]!.push(i);
    });
  }

  textsIn(e: number): number[] {
    return e < 0 ? this.all : this.inside[e]!;
  }

  join(e: number): Joined {
    return joinTexts(this.view.texts, this.textsIn(e));
  }

  path(e: number): number[] {
    const out: number[] = [];
    for (let at = e; at >= 0; at = this.view.elements[at]!.p) out.push(at);
    return out.reverse();
  }

  contains(ancestor: number, e: number): boolean {
    for (let at = e; at >= 0; at = this.view.elements[at]!.p) if (at === ancestor) return true;
    return ancestor < 0;
  }

  /** The smallest element that holds all of these runs of text. */
  common(indexes: readonly number[]): number {
    const paths = indexes.map((i) => this.path(this.view.texts[i]!.e));
    let at = -1;
    for (let d = 0; ; d++) {
      const e = paths[0]?.[d];
      if (e === undefined || paths.some((p) => p[d] !== e)) return at;
      at = e;
    }
  }

  /** The element behind a stretch of joined text, and whether all of it is crossed out. */
  spot(joined: Joined, start: number, end: number): { element: number; struck: boolean } {
    const used = joined.parts.filter((p) => p.start < end && p.end > start).map((p) => p.i);
    return { element: used.length ? this.common(used) : -1, struck: used.length > 0 && used.every((i) => this.view.texts[i]!.struck === 1) };
  }
}

interface FoundMoney extends Money {
  element: number;
  struck: boolean;
  period: ReturnType<typeof findPeriod>;
}

function moneyIn(tree: Tree, e: number): FoundMoney[] {
  const joined = tree.join(e);
  const all = findMoney(joined.text);
  return all.map((m, i) => {
    // The period belongs to this price: read up to the next price or 40 characters.
    const next = all[i + 1]?.start ?? joined.text.length;
    return { ...m, ...tree.spot(joined, m.start, m.end), period: findPeriod(joined.text.slice(m.end, Math.min(next, m.end + 40))) };
  });
}

const HEADING = /^(h[1-6]|th|dt|legend|summary|caption)$/;
/** Words a plan name may carry without being another plan. */
const LABEL_EXTRAS = /^(the|plan|plans|tier|package|pack|membership|subscription|edition|most|popular|best|value|recommended|new|our|favourite|favorite)$/i;
/** A block bigger than this is a page section, not one plan's card. */
const MAX_BLOCK_CHARS = 1_500;

/** The elements that name what was asked about: exactly "Pro", or "Pro plan" and the like. */
function labelsFor(tree: Tree, near: string): number[] {
  const joined = tree.join(-1);
  const found = new Set<number>();
  for (const at of findPhrase(joined.text, near)) {
    const { element } = tree.spot(joined, at.start, at.end);
    if (element < 0) continue;
    const text = tree.join(element).text;
    const rest = lower(text.replace(/\n/g, " ")).replace(lower(plainText(near).trim()), " ").match(/[\p{L}\p{N}]+/gu) ?? [];
    if (rest.every((w) => LABEL_EXTRAS.test(w))) found.add(element);
  }
  return [...found];
}

const relativePath = (tree: Tree, from: number, e: number) => {
  const path = tree.path(e);
  return path.slice(path.indexOf(from) + 1);
};

/**
 * True when a block that holds the label also holds another label of the same
 * kind, so what is in it may belong to that one instead.
 */
function hasOtherLabels(tree: Tree, block: number, label: number, near: string): boolean {
  const { elements } = tree.view;
  const own = elements[label]!;
  const branch = relativePath(tree, block, label);
  const shape = branch.map((e) => elements[e]!.tag).join(">");
  for (let e = 0; e < elements.length; e++) {
    const other = elements[e]!;
    if (e === label || other.tag !== own.tag || !tree.contains(block, e) || tree.contains(e, label) || tree.contains(label, e)) continue;
    const text = tree.join(e).text.trim();
    if (!text || text.length > 60 || /\d/.test(text) || lower(text) === lower(near)) continue;
    if (HEADING.test(own.tag)) return true;
    const otherBranch = relativePath(tree, block, e);
    if (otherBranch[0] === branch[0] || otherBranch.map((i) => elements[i]!.tag).join(">") !== shape) continue;
    if (own.cls !== undefined && other.cls === own.cls) return true;
    // A sibling card: the same shape, with a price of its own.
    if (branch.length > 1 && otherBranch[0] !== undefined && moneyIn(tree, otherBranch[0]).length > 0 && new Set(moneyIn(tree, block).map((m) => m.value)).size > 1) return true;
  }
  return false;
}

const lastOf = (items: readonly number[], test: (e: number) => boolean) => [...items].reverse().find(test);

/** The cells that belong to a table heading: its column, or its row. Null when the label is not in a table. */
function tableCells(tree: Tree, label: number): number[] | "unclear" | null {
  const { elements } = tree.view;
  const path = tree.path(label);
  const cell = lastOf(path, (e) => /^(th|td)$/.test(elements[e]!.tag));
  const row = lastOf(path, (e) => elements[e]!.tag === "tr");
  const table = lastOf(path, (e) => elements[e]!.tag === "table");
  if (cell === undefined || row === undefined || table === undefined) return null;
  const cells = elements.flatMap((el, e) => (/^(th|td)$/.test(el.tag) && tree.contains(table, e) ? [e] : []));
  if (cells.some((e) => elements[e]!.span)) return "unclear";
  const column = elements[cell]!.c;
  const rowOf = (e: number) => lastOf(tree.path(e), (x) => elements[x]!.tag === "tr");
  // A name in the first column heads its row; anywhere else it heads its column.
  return cells.filter((e) => e !== cell && (column === 0 ? rowOf(e) === row : elements[e]!.c === column));
}

/**
 * The part of the page that belongs to the label: climb from it to the first
 * block that has something to check, and accept that block only when it is
 * clearly about this label. Null when the page does not make it clear.
 */
function blockFor(tree: Tree, label: number, near: string, hasCandidate: (e: number) => boolean): number[] | null {
  const cells = tableCells(tree, label);
  if (cells === "unclear") return null;
  if (cells) {
    const own = cells.filter(hasCandidate);
    if (own.length > 0) return own;
    return null;
  }
  for (let e = label; e >= 0; e = tree.view.elements[e]!.p) {
    if (tree.join(e).text.length > MAX_BLOCK_CHARS) return null;
    if (!hasCandidate(e)) continue;
    return hasOtherLabels(tree, e, label, near) ? null : [e];
  }
  return null;
}

// --------------------------------------------------------------- the checks

const list = (items: readonly string[], max = 4) => {
  const unique = [...new Set(items)];
  return unique.slice(0, max).join(", ") + (unique.length > max ? ` and ${unique.length - max} more` : "");
};
const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s);

type Decision = Pick<Evaluation, "verdict" | "actual"> & { element?: number; follow?: string[] };
const unknown = (actual: string): Decision => ({ verdict: "unknown", actual });

const TOO_BIG = "The page is too big to read in full, so we can't be sure it is missing.";

function periodText(p: string): string {
  return `per ${p}`;
}

function decidePrice(tree: Tree, c: CustomerCheck, price: ExpectedPrice): Decision {
  const onPage = moneyIn(tree, -1);
  const shown = onPage.filter((m) => !m.struck);
  const wants = (m: FoundMoney) => !m.struck && sameMoney(price, m);
  const say = (m: FoundMoney) => (m.period ? `${m.raw} ${periodText(m.period)}` : m.raw) + (m.struck ? " (crossed out)" : "");

  const judge = (found: FoundMoney[], where: string): Decision => {
    const hits = found.filter(wants);
    if (hits.length === 0) return { verdict: "fail", actual: `${where} ${list(found.map(say))}` };
    if (price.period) {
      const right = hits.find((m) => m.period === price.period);
      if (right) return { verdict: "pass", actual: say(right), element: right.element };
      const other = hits.find((m) => m.period);
      if (other) return { verdict: "fail", actual: `${where} ${say(other)}` };
      return unknown(`${hits[0]!.raw} is there, but the page does not say ${periodText(price.period)} next to it.`);
    }
    return { verdict: "pass", actual: say(hits[0]!), element: hits[0]!.element };
  };

  const absent = shown.every((m) => !sameMoney(price, m));
  if (absent && tree.view.truncated) return unknown(TOO_BIG);

  if (c.near) {
    const labels = labelsFor(tree, c.near);
    const blocks = labels.flatMap((l) => {
      const block = blockFor(tree, l, c.near!, (e) => moneyIn(tree, e).length > 0);
      return block ? [block.flatMap((e) => moneyIn(tree, e))] : [];
    });
    if (blocks.length > 0) {
      const decisions = blocks.map((b) => judge(b, `${c.near} shows`));
      const kinds = new Set(decisions.map((d) => d.verdict));
      if (kinds.size === 1) return decisions[0]!;
      return unknown(`The page shows more than one price for ${c.near}: ${list(blocks.flat().filter((m) => !m.struck).map(say))}.`);
    }
    // Nowhere on the page, so certainly not next to the label either.
    if (absent && labels.length > 0) return { verdict: "fail", actual: shown.length ? `Not found. Prices on the page: ${list(shown.map(say))}` : "Not found. No prices on the page." };
    if (labels.length === 0) return unknown(`We could not find "${c.near}" as a name on the page.`);
    return unknown(`${price.raw} is on the page, but it is not clear that it belongs to ${c.near}.`);
  }
  if (onPage.length === 0) return { verdict: "fail", actual: "Not found. No prices on the page." };
  const decision = judge(onPage, "Not found. Prices on the page:");
  return decision;
}

function textHits(tree: Tree, e: number, phrase: string) {
  const joined = tree.join(e);
  return findPhrase(joined.text, phrase).map((at) => ({ ...tree.spot(joined, at.start, at.end), shown: joined.text.slice(at.start, at.end).replace(/\n/g, " ") }));
}

function decideText(tree: Tree, c: CustomerCheck): Decision {
  const hits = textHits(tree, -1, c.text);
  if (hits.length === 0) return tree.view.truncated ? unknown(TOO_BIG) : { verdict: "fail", actual: "Not found on the page" };
  const shown = hits.filter((h) => !h.struck);
  if (shown.length === 0) return { verdict: "fail", actual: `"${hits[0]!.shown}" is there, but crossed out` };
  if (!c.near) return { verdict: "pass", actual: `"${shown[0]!.shown}"`, element: shown[0]!.element };

  const labels = labelsFor(tree, c.near);
  if (labels.length === 0) return unknown(`We could not find "${c.near}" as a name on the page.`);
  for (const label of labels) {
    const block = blockFor(tree, label, c.near, (e) => textHits(tree, e, c.text).length > 0);
    const hit = block?.flatMap((e) => textHits(tree, e, c.text)).find((h) => !h.struck);
    if (hit) return { verdict: "pass", actual: `"${hit.shown}" next to ${c.near}`, element: hit.element };
  }
  return unknown(`"${c.text}" is on the page, but it is not clear that it belongs to ${c.near}.`);
}

function decideAbsent(tree: Tree, c: CustomerCheck, price: ExpectedPrice | null): Decision {
  const hits = price
    ? moneyIn(tree, -1).filter((m) => sameMoney(price, m) && (!price.period || !m.period || m.period === price.period)).map((m) => ({ shown: m.raw, struck: m.struck }))
    : textHits(tree, -1, c.text);
  const [hit] = hits;
  if (hit) return { verdict: "fail", actual: `"${hit.shown}" is on the page${hit.struck ? " (crossed out)" : ""}` };
  if (tree.view.truncated) return unknown(TOO_BIG);
  return { verdict: "pass", actual: "Not on the page" };
}

/** The label without arrows, icons and end punctuation, for an exact comparison. */
const bareLabel = (s: string) => lower(plainText(s)).replace(/[^\p{L}\p{N}%$€£+&'" -]/gu, " ").replace(/\s+/g, " ").replace(/^[\s>-]+|[\s>-]+$/g, "").trim();

function matchingControls(tree: Tree, c: CustomerCheck): ViewControl[] {
  const { controls } = tree.view;
  const wanted = bareLabel(c.text);
  const names = (k: ViewControl) => [k.label, k.name ?? ""].filter(Boolean);
  const exact = controls.filter((k) => names(k).some((n) => bareLabel(n) === wanted));
  if (exact.some((k) => k.visible)) return exact;
  const loose = controls.filter((k) => names(k).some((n) => n.length <= c.text.length + 40 && findPhrase(plainText(n), c.text).length > 0));
  return loose.some((k) => k.visible) ? loose : exact.length ? exact : loose;
}

type ControlSearch = { ok: true; visible: ViewControl[] } | { ok: false; decision: Decision };

function findControls(tree: Tree, c: CustomerCheck): ControlSearch {
  const matches = matchingControls(tree, c);
  const visible = matches.filter((k) => k.visible);
  if (matches.length === 0) {
    if (tree.view.truncated) return { ok: false, decision: unknown(TOO_BIG) };
    const others = tree.view.controls.filter((k) => k.visible && k.label && k.label.length <= 40).map((k) => `"${plainText(k.label).trim()}"`);
    return { ok: false, decision: { verdict: "fail", actual: `Not found.${others.length ? ` Buttons and links on the page include ${list(others)}` : ""}` } };
  }
  if (visible.length === 0) return { ok: false, decision: { verdict: "fail", actual: "It is on the page, but hidden from visitors" } };
  if (!c.near) return { ok: true, visible };

  const labels = labelsFor(tree, c.near);
  if (labels.length === 0) return { ok: false, decision: unknown(`We could not find "${c.near}" as a name on the page.`) };
  const inside = (e: number) => visible.filter((k) => tree.contains(e, k.e));
  const near = labels.flatMap((l) => blockFor(tree, l, c.near!, (e) => inside(e).length > 0)?.flatMap(inside) ?? []);
  if (near.length === 0) return { ok: false, decision: unknown(`"${c.text}" is on the page, but it is not clear that it belongs to ${c.near}.`) };
  return { ok: true, visible: [...new Set(near)] };
}

function decideButton(tree: Tree, c: CustomerCheck): Decision {
  const found = findControls(tree, c);
  if (!found.ok) return found.decision;
  const k = found.visible[0]!;
  return { verdict: "pass", actual: `"${clip(plainText(k.label || k.name || c.text).trim(), 80)}" is there`, element: k.e };
}

// ------------------------------------------------------------- destinations

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");
const trimPath = (p: string) => {
  let path = p;
  try {
    path = decodeURIComponent(p);
  } catch {
    // keep it as written
  }
  return path.replace(/\/+$/, "") || "/";
};

/** "signup", "sign up": a page name, not an address. */
export function isPageName(goesTo: string): boolean {
  return !/[/.:?#]/.test(goesTo.trim());
}

const asName = (s: string) => lower(s).replace(/\.(html?|php|aspx?)$/, "").replace(/[^\p{L}\p{N}]/gu, "");

/**
 * Does this link go where it should? "elsewhere" is another website than the
 * one checked, when only a page name was given: that needs a full address.
 */
export function matchDestination(expected: string, actual: string, siteUrl: string): "yes" | "no" | "elsewhere" {
  const wanted = expected.trim();
  const got = new URL(actual);
  const site = new URL(siteUrl);
  if (isPageName(wanted)) {
    const host = bareHost(got.hostname);
    const own = bareHost(site.hostname);
    if (host !== own && !host.endsWith(`.${own}`) && !own.endsWith(`.${host}`)) return "elsewhere";
    return trimPath(got.pathname).split("/").some((part) => part && asName(part) === asName(wanted)) ? "yes" : "no";
  }
  let want: URL;
  try {
    want = /^[a-z][a-z0-9+.-]*:/i.test(wanted) ? new URL(wanted) : /^[/?#]/.test(wanted) ? new URL(wanted, site) : new URL(`https://${wanted}`);
  } catch {
    return "no";
  }
  if (want.protocol !== got.protocol && !(/^https?:$/.test(want.protocol) && /^https?:$/.test(got.protocol))) return "no";
  if (!/^https?:$/.test(want.protocol)) return want.href === got.href ? "yes" : "no";
  const sameHost = bareHost(want.hostname) === bareHost(got.hostname) && (want.port === got.port || (!want.port && !got.port));
  if (!sameHost || trimPath(want.pathname) !== trimPath(got.pathname)) return "no";
  for (const [k, v] of want.searchParams) if (!got.searchParams.getAll(k).includes(v)) return "no";
  if (want.hash && want.hash !== got.hash) return "no";
  return "yes";
}

/** Most different links followed for one check. */
const MAX_FOLLOW = 5;

function decideDestination(tree: Tree, c: CustomerCheck, siteUrl: string, followed: FollowedLinks): Decision {
  const found = findControls(tree, c);
  if (!found.ok) return found.decision;
  const isLink = (h: string | null): h is string => h !== null && !/^javascript:/i.test(h);
  const links = found.visible.filter((k) => isLink(k.href));
  if (links.length < found.visible.length && links.length === 0) {
    return unknown("The button is there, but it has no link we can read. It runs code when pressed, and we never press buttons.");
  }
  const follow: string[] = [];
  const outcomes = links.map((k) => {
    const href = k.href!;
    const direct = matchDestination(c.goes_to!, href, siteUrl);
    if (direct === "yes") return { k, result: "yes" as const, say: href };
    if (!/^https?:/i.test(href)) return { k, result: "no" as const, say: href };
    if (!followed.has(href)) {
      follow.push(href);
      return { k, result: "unfollowed" as const, say: href };
    }
    const final = followed.get(href);
    if (!final) return { k, result: "lost" as const, say: href };
    const through = final === href ? href : `${href}, which forwards to ${final}`;
    return { k, result: matchDestination(c.goes_to!, final, siteUrl), say: through };
  });
  const says = (r: string) => outcomes.filter((o) => o.result === r).map((o) => o.say);
  if (follow.length > 0) return { ...unknown("Following the link"), follow: [...new Set(follow)].slice(0, MAX_FOLLOW) };
  if (outcomes.every((o) => o.result === "yes") && links.length === found.visible.length) {
    return { verdict: "pass", actual: list(says("yes"), 2), element: outcomes[0]!.k.e };
  }
  if (says("lost").length) return unknown(`It links to ${says("lost")[0]}, but we could not open that link to see where it ends.`);
  if (outcomes.every((o) => o.result === "no") && links.length === found.visible.length) return { verdict: "fail", actual: list(says("no"), 3) };
  if (says("elsewhere").length) return unknown(`It goes to another website: ${says("elsewhere")[0]}. Give the full address to check it.`);
  return unknown(`Several buttons say "${c.text}" and they go to different places: ${list(outcomes.map((o) => o.say), 3)}. Say which plan or section you mean.`);
}

// ---------------------------------------------------------------- entry point

/**
 * Decide every check from what the browser saw. Call it once; look up any
 * links in `follow`, then call it again with where they end.
 */
export function evaluateChecks(view: PageView, checks: readonly CustomerCheck[], siteUrl: string, followed: FollowedLinks = new Map()): Evaluation[] {
  const tree = new Tree(view);
  return checks.map((c) => {
    const price = parseExpectedPrice(plainText(c.text));
    let d: Decision;
    switch (c.type) {
      case "text_visible":
        d = price ? decidePrice(tree, c, price) : decideText(tree, c);
        break;
      case "text_not_visible":
        d = decideAbsent(tree, c, price);
        break;
      case "button_visible":
        d = decideButton(tree, c);
        break;
      case "button_goes_to":
        d = decideDestination(tree, c, siteUrl, followed);
        break;
    }
    return {
      type: c.type,
      label: checkLabel(c),
      expected: checkExpected(c),
      verdict: d.verdict,
      actual: clip(d.actual, 400),
      element: d.verdict === "pass" && d.element !== undefined && d.element >= 0 ? d.element : null,
      follow: d.follow ?? [],
    };
  });
}

/** Ids a framework or script generated: different on the next visit. */
const UNSTABLE_ID = /\d{3,}|^:|[^\w-]|^(radix|headlessui|react|mui|ember|ext-gen|yui)/i;

/**
 * A CSS selector for "Keep watching this": from the nearest lasting id, or
 * the page body, down to the element. Null inside frames and shadow roots,
 * where the scheduled scan's selectors cannot reach.
 */
export function selectorFor(view: PageView, element: number): string | null {
  if (!view.elements[element] || view.elements[element].deep) return null;
  const steps: string[] = [];
  for (let e = element; e >= 0; e = view.elements[e]!.p) {
    const el = view.elements[e]!;
    if (el.id && !UNSTABLE_ID.test(el.id)) {
      steps.push(`#${el.id}`);
      break;
    }
    if (el.tag === "body" || el.tag === "html") {
      steps.push(el.tag);
      break;
    }
    if (!/^[a-z][a-z0-9-]*$/.test(el.tag)) return null;
    steps.push(`${el.tag}:nth-of-type(${el.n})`);
  }
  const selector = steps.reverse().join(" > ");
  return selector.length <= 1000 ? selector : null;
}

/** "Keep watching this" cannot follow a text that should be nowhere: monitored elements follow one place. */
export function canWatch(type: CheckType): boolean {
  return type !== "text_not_visible";
}

// ------------------------------------------------------------ stored result

const resultSchema = z.object({
  type: z.enum(CHECK_TYPES),
  verdict: z.enum(["pass", "fail", "unknown"]),
  label: z.string(),
  expected: z.string(),
  actual: z.string(),
});

const watchSchema = z.object({
  /** Which check it came from. */
  check: z.number().int().min(0),
  selector: z.string().min(1).max(1000),
  text: z.string().nullable(),
  href: z.string().nullable(),
});
export type WatchTarget = z.infer<typeof watchSchema>;

const payloadSchema = z.object({
  websiteId: z.string().min(1),
  host: z.string(),
  url: z.string().min(1),
  checks: customerChecksSchema,
  /** Counts up with "Check again". Each run is charged at most once. */
  run: z.number().int().min(1),
  startedAt: z.string(),
  results: z.array(resultSchema).optional(),
  overall: z.enum(["pass", "fail", "unknown"]).optional(),
  checkedAt: z.string().optional(),
  finalUrl: z.string().optional(),
  screenshotKey: z.string().nullable().optional(),
  /** Credits charged for this run; 0 for "Could not check". */
  credits: z.number().optional(),
  watch: z.array(watchSchema).optional(),
  /** Set once the person approved "Keep watching this". */
  watching: z.object({ at: z.string(), pageId: z.string(), count: z.number().int(), newPage: z.boolean() }).optional(),
});
export type CustomerCheckPayload = z.infer<typeof payloadSchema>;

export function parseCustomerCheck(payload: unknown): CustomerCheckPayload | null {
  const p = payloadSchema.safeParse(payload);
  return p.success ? p.data : null;
}

/** The one ledger id a run can have, so a repeated job can never charge twice. */
export function customerCheckChargeId(checkId: string, run: number): string {
  return `customer_check:${checkId}:${run}`;
}

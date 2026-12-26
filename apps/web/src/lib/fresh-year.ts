/**
 * The year in evergreen wording moves on by itself on January 1 (India time):
 * "10 Best Website Monitoring Tools in 2026" reads 2027 without an edit.
 *
 * Only wording that means "this year" moves. A date is a fact and never
 * changes: "checked in December 2026", "March 15, 2026", "2025 and 2026",
 * "What changed in 2026". When in doubt the text is left alone, because an
 * old year looks dated but a moved fact is wrong.
 *
 * This runs when a page is drawn; the stored post keeps what was typed.
 * Pages built ahead of time pick the new year up from the January 1 rebuild
 * (.github/workflows/deploy-web.yml).
 */

/** The first year this applies to: older years in a post are history. */
const FIRST_YEAR = 2026;

const istYear = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "Asia/Kolkata" });

export function currentYear(now: Date = new Date()): number {
  return Number(istYear.format(now));
}

const YEAR = /(?<![\d/-])20\d\d(?![\d/-])/g;

/** Words right before a year that make it a date or a point in history. */
const DATED_BEFORE =
  /(?:\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?(?:\s+\d{1,2}(?:st|nd|rd|th)?,?)?|\b20\d\d(?:\s*(?:,|and|to|or|vs\.?|–)\s*)|\b(?:since|until|during|before|after|early|late|mid|end of|start of|summer|spring|autumn|winter|q[1-4]|by|from)|\d)\s*$/i;
/** "2026 and 2027", "2026 study", "2026 core update": about that year. */
const DATED_AFTER = /^\s*(?:(?:,|and|to|or|vs\.?)\s*20\d\d|report\b|study\b|survey\b|analysis\b|update\b|core\b)/i;
/** A sentence about what happened in a year. */
const HISTORY = /\b(?:changed|happened|updates? in|what changes in|released|launched|removed|ended|introduced|announced|history)\b/i;

function moveYears(text: string, year: number): string {
  if (HISTORY.test(text)) return text;
  return text.replace(YEAR, (match, offset: number) => {
    const y = Number(match);
    if (y < FIRST_YEAR || y >= year) return match;
    if (DATED_BEFORE.test(text.slice(0, offset)) || DATED_AFTER.test(text.slice(offset + 4))) return match;
    return String(year);
  });
}

/** A title, heading or question. */
export function freshTitle(text: string, year: number = currentYear()): string {
  return moveYears(text, year);
}

/** A description: judged sentence by sentence, so one dated fact does not hold back the rest. */
export function freshSummary(text: string, year: number = currentYear()): string {
  return text
    .split(/(?<=[.!?])(\s+)/)
    .map((part) => moveYears(part, year))
    .join("");
}

/** Prose that says "this year": "the best backup plugins in 2026", "still worth it in 2026". */
const EVERGREEN_PROSE =
  /\b(?:best|top|worth|matters?|options?|means|leads|strongest|common|picks|picture|solid|still|starting|measures|mostly|uses|works?|needs?|guide|happens)\b[^.!?|\n]{0,90}\b(?:in|for|of) 20\d\d\b/i;
const OWN_LINK = /\[([^\]\n]+)\]\((https:\/\/mykavo\.app\/[^)\s]*|\/[^)\s]*)\)/g;

/**
 * A post's Markdown: headings, FAQ questions, links to our own posts and
 * evergreen phrases. Line numbers never change (heading anchors depend on
 * them), and code blocks are left exactly as written.
 */
export function freshBody(markdown: string, year: number = currentYear()): string {
  if (year <= FIRST_YEAR || !markdown.includes("20")) return markdown;
  let fenced = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^ {0,3}(?:`{3,}|~{3,})/.test(line)) {
        fenced = !fenced;
        return line;
      }
      if (fenced || !/20\d\d/.test(line)) return line;
      if (/^ {0,3}#{1,6}\s/.test(line) || /^Q:\s/.test(line)) return moveYears(line, year);
      if (/^\s*\|/.test(line)) return line;
      const linked = line.replace(OWN_LINK, (_all, label: string, href: string) => `[${moveYears(label, year)}](${href})`);
      return linked
        .split(/(?<=[.!?])(\s+)/)
        .map((sentence) => (EVERGREEN_PROSE.test(sentence) ? moveYears(sentence, year) : sentence))
        .join("");
    })
    .join("\n");
}

/** The public fields of a post, with the year moved on. Works on partial selects. */
export function freshPost<T extends { title: string; excerpt?: string | null; seoTitle?: string | null; seoDescription?: string | null }>(
  post: T,
  year: number = currentYear(),
): T {
  return {
    ...post,
    title: freshTitle(post.title, year),
    ...(post.excerpt ? { excerpt: freshSummary(post.excerpt, year) } : {}),
    ...(post.seoTitle ? { seoTitle: freshTitle(post.seoTitle, year) } : {}),
    ...(post.seoDescription ? { seoDescription: freshSummary(post.seoDescription, year) } : {}),
  };
}

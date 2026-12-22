/** The keyword board's types and wording, light enough for the first screen. */

export type KeywordKind = "close" | "unclicked" | "slipping";

export interface KeywordPick {
  kind: KeywordKind;
  query: string;
  page: string;
  /** Average position over 28 days, one decimal. */
  position: number;
  impressions: number;
  clicks: number;
  ctrPercent: number;
  /** Rough extra clicks in 28 days (estimate). Null for slipping searches. */
  extraClicks: number | null;
  /** Slipping searches: the 28 days before. */
  before?: { clicks: number; position: number };
  /** Off page one, where a supporting post helps more than edits alone. */
  postHelps?: boolean;
  /** Other pages of the site showing up for the same search. */
  alsoRanking: string[];
}

/** The path of a page, for showing beside a search: "/pricing", or "/" for the homepage. */
export function pagePath(page: string): string {
  try {
    const u = new URL(page);
    return decodeURI(u.pathname + u.search) || "/";
  } catch {
    return page;
  }
}

/** The question the board sends for a search, with the numbers Kavo starts from. */
export function improvePrompt(p: KeywordPick): string {
  const seen = `${p.impressions.toLocaleString("en-US")} impressions in 28 days`;
  if (p.kind === "unclicked") {
    return `People see ${p.page} on Google for "${p.query}" (position ${p.position}, ${seen}) but only ${p.ctrPercent}% click. Read the page and what it ranks for, then write me a better title and description that earn the click, and tell me anything else that holds it back.`;
  }
  if (p.kind === "slipping") {
    const was = p.before ? ` It went from ${p.before.clicks} clicks at position ${p.before.position} to ${p.clicks} clicks at position ${p.position}.` : "";
    return `${p.page} is losing ground on Google for "${p.query}".${was} Find out what changed on the page or the site, and give me the exact steps to win it back.`;
  }
  return `Help ${p.page} rank higher on Google for "${p.query}" (now around position ${p.position}, ${seen}). Read the page, compare it with every search it already shows up for, and give me the exact changes to make: title, headings, what to add, and internal links.`;
}

/** The question that starts a blog post for a search. */
export function postPrompt(p: Pick<KeywordPick, "query" | "page">, host: string): string {
  return `Write a blog post for ${host} about "${p.query}" that supports ${p.page} and links to it.`;
}

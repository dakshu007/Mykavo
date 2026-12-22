/**
 * The website picked under the Ask Kavo box. Sent with each question as its
 * own marked block, never mixed into the person's words, and never shown back
 * to them. A question that names a website itself is about that one.
 */

export const SITE_OPEN = "<chosen_site>";
const SITE_CLOSE = "</chosen_site>";

export function siteBlock(site: { id: string; host: string } | null | undefined): string | null {
  if (!site) return null;
  return `${SITE_OPEN}The website picked in the app is ${site.host} (website id ${site.id}). Unless the question names another website, or is not about a website at all, it is about this one.${SITE_CLOSE}`;
}

/**
 * The website shown under the box, first match wins: the one picked, the one
 * this conversation is about, the last one asked about, then the monitored
 * ones. A pick that was since removed from the workspace no longer counts.
 */
export function shownSite(from: {
  picked: string | null;
  thread: string | null;
  recent: readonly string[];
  monitored: readonly string[] | null;
  fallback?: string | null;
}): string | null {
  const picked = from.picked && (!from.monitored || from.monitored.includes(from.picked)) ? from.picked : null;
  return picked ?? from.thread ?? from.recent[0] ?? from.fallback ?? from.monitored?.[0] ?? null;
}

/**
 * Domains a person asks Kavo about, pulled out of their questions so the
 * page can offer them again ("Audit again"). Pure: no storage here.
 */

/** File names and the like that look like domains but are not. */
const NOT_TLDS = new Set([
  "txt",
  "xml",
  "html",
  "htm",
  "php",
  "asp",
  "aspx",
  "js",
  "mjs",
  "ts",
  "tsx",
  "jsx",
  "css",
  "json",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "svg",
  "webp",
  "pdf",
  "md",
  "csv",
  "zip",
  "map",
  "yml",
  "yaml",
  "env",
  "lock",
  "log",
  "ico",
]);

const HOST = /(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?::\d{2,5})?(?=[\s/?#),;:!'"\]]|\.(?:\s|$)|$)/gi;

/** Hostnames in a piece of text, lowercased, without "www.", first seen first. */
export function extractDomains(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(HOST)) {
    const start = match.index ?? 0;
    // Skip email addresses and parts of longer tokens (a@b.com, foo_bar.com).
    const before = start > 0 ? text[start - 1] : "";
    if (before === "@" || /[\w.-]/.test(before)) continue;
    const host = match[1].toLowerCase().replace(/^www\./, "");
    const tld = host.slice(host.lastIndexOf(".") + 1);
    if (NOT_TLDS.has(tld)) continue;
    if (host === "e.g" || host.split(".").some((part) => part.length === 0)) continue;
    if (!found.includes(host)) found.push(host);
  }
  return found;
}

/** Newest first, no duplicates, at most `max`. */
export function mergeRecentSites(existing: readonly string[], added: readonly string[], max = 8): string[] {
  const out: string[] = [];
  for (const site of [...added, ...existing]) {
    if (!out.includes(site)) out.push(site);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Where "Monitor this site with MyKavo" goes: the add-website wizard,
 * prefilled with the site's https address (it validates it again).
 */
export function monitorHref(site: string): string {
  const host = site.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0] ?? "";
  if (!host) return "/dashboard/websites/new";
  return `/dashboard/websites/new?url=${encodeURIComponent(`https://${host}`)}`;
}

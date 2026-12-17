/**
 * The question that hands a Site Audit to Ask Kavo. One wording for every
 * entry point (the audit pages, the dashboard overview, the Ask Kavo first
 * screen, the landing page), so Kavo always reads it the same way: it names
 * the audit, which makes Kavo call get_site_audit first.
 *
 * No server imports: client components use it too.
 */

/** "example.com" from a URL, or the input unchanged when it is not one. */
export function auditSiteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The full question for one site, e.g. for /ask?q=. */
export function auditFixPrompt(site?: string | null): string {
  const target = site ? `for ${auditSiteLabel(site)}` : "for my website";
  return `Go through the latest MyKavo site audit ${target}. Take the issues most important first, explain what each one costs me, find the cause, and propose the fixes. Where my code or hosting is connected, prepare the fixes for my approval.`;
}

/** The /ask link that opens Ask Kavo with that question. */
export function auditFixHref(site?: string | null): string {
  return `/ask?q=${encodeURIComponent(auditFixPrompt(site))}`;
}

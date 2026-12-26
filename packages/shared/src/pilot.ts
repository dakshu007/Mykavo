/**
 * The free Pro offer: 10 people get 30 days of Pro, no card, each one
 * approved by hand. The number shown to visitors is always the real one
 * (spots minus approvals), so changing PILOT_SPOTS here is the only way to
 * change it. See docs/FREE_PRO_OFFER.md.
 */

export const PILOT_SPOTS = 10;
export const PILOT_DAYS = 30;

/** workspace_trial.source for these: full Pro, not the old 3-website trial. */
export const PILOT_SOURCE = "pilot";

export type PilotStatus = "PENDING" | "APPROVED" | "DECLINED";

/** Spots nobody has been approved for yet. Never negative. */
export function pilotSpotsLeft(approved: number): number {
  return Math.max(0, PILOT_SPOTS - Math.max(0, Math.floor(approved)));
}

export function spotsLabel(left: number): string {
  return `${left} spot${left === 1 ? "" : "s"} left`;
}

/**
 * The website an applicant typed, as a plain https address, or null when it
 * is not one. Only ever shown to the admin as text and a link: nothing
 * fetches it, so this is tidying, not the SSRF check.
 */
export function pilotWebsite(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > 300 || /\s/.test(value)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[^/]+:\d/.test(value) ? value : `https://${value}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    if (!/^(?:[a-z0-9-]+\.)+[a-z0-9-]{2,}$/i.test(url.hostname) || /^[\d.]+$/.test(url.hostname)) return null;
    return `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return null;
  }
}

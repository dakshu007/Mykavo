import { activeCampaign, type Campaign } from "@/config/campaign";
import { DODO_API_KEY, DODO_PRODUCT_ID, dodoApiBase } from "./config";
import { logger } from "@/lib/logger";

/**
 * The calendar's campaign, confirmed against the code in Dodo.
 *
 * The calendar says when an offer SHOULD run; only Dodo knows whether its
 * code will actually be accepted. Showing a banner for a code that was never
 * created (next year, say) would promise customers a discount checkout then
 * refuses. So a definite "no" from Dodo hides the offer:
 *  - the code doesn't exist (404),
 *  - it hasn't started or has expired (in its dates, or a 422 saying so),
 *  - its percent differs from what the banner would say,
 *  - it's restricted to products that don't include Pro.
 * When Dodo can't be asked (no API key, an outage, a key without discount
 * read access) the calendar decides: checkout still falls back to a normal
 * session if the code is refused, so nothing breaks.
 *
 * The offer ends at whichever comes first: the calendar window or the code's
 * expiry in Dodo.
 *
 * A campaign marked `renews` (Christmas) comes back by itself: when its
 * window opens and Dodo says the code has expired, a code left over from an
 * earlier year gets this year's end date (renewLastYearsCode). A code that
 * was deleted, changed, or ended during this year's window is left alone, so
 * the Dodo dashboard always has the last word.
 */

interface DodoDiscount {
  discount_id?: string;
  code?: string;
  type?: string;
  /** Basis points for percentage discounts: 3000 is 30%. */
  amount?: number;
  starts_at?: string | null;
  expires_at?: string | null;
  restricted_to?: string[] | null;
}

type Verdict = { live: true; expiresAt: Date | null } | { live: false } | { live: "unknown" };

const TTL_MS = 5 * 60_000;
/** How long an answer may still be shown while a new one is fetched. */
const STALE_MS = 30 * 60_000;
const cache = new Map<string, { at: number; verdict: Verdict; recheckedAt?: number }>();

/** Pure: does this Dodo discount honour `campaign` at `now`? */
export function judgeDiscount(campaign: Campaign, d: DodoDiscount, now: Date): Verdict {
  if (d.type !== "percentage" || d.amount !== campaign.percent * 100) return { live: false };
  const t = now.getTime();
  if (d.starts_at && new Date(d.starts_at).getTime() > t) return { live: false };
  const expiresAt = d.expires_at ? new Date(d.expires_at) : null;
  if (expiresAt && expiresAt.getTime() <= t) return { live: false };
  const restricted = d.restricted_to ?? [];
  if (restricted.length > 0 && DODO_PRODUCT_ID && !restricted.includes(DODO_PRODUCT_ID)) return { live: false };
  return { live: true, expiresAt };
}

/** Pure: is this Dodo error body a code that isn't active right now? */
export function isInactiveCode(body: string): boolean {
  return /NOT_YET_ACTIVE|EXPIRED|INACTIVE|USAGE_LIMIT/i.test(body);
}

/** A code this old belongs to an earlier year's run, not to an offer someone just ended. */
const LEFTOVER_MS = 60 * 86_400_000;

/** Pure: is this the same offer, simply expired since an earlier year? */
export function isLastYearsCode(campaign: Campaign, d: DodoDiscount): boolean {
  if (!campaign.renews || !d.discount_id || !d.expires_at) return false;
  if (d.code?.toUpperCase() !== campaign.code) return false;
  if (d.type !== "percentage" || d.amount !== campaign.percent * 100) return false;
  return new Date(d.expires_at).getTime() < campaign.startsAt.getTime() - LEFTOVER_MS;
}

/** Give last year's code this year's end date in Dodo. Null when there is nothing to renew. */
async function renewLastYearsCode(campaign: Campaign, now: Date): Promise<DodoDiscount | null> {
  if (!campaign.renews) return null;
  const headers = { authorization: `Bearer ${DODO_API_KEY}` };
  const found = await fetch(`${dodoApiBase()}/discounts?code=${encodeURIComponent(campaign.code)}&page_size=100`, {
    headers,
    signal: AbortSignal.timeout(5_000),
    cache: "no-store",
  });
  if (!found.ok) {
    logger.error("campaign: could not look for last year's code", { code: campaign.code, status: found.status });
    return null;
  }
  const list = (await found.json()) as { items?: DodoDiscount[] };
  const old = list.items?.find((d) => isLastYearsCode(campaign, d));
  if (!old) return null;
  const res = await fetch(`${dodoApiBase()}/discounts/${encodeURIComponent(old.discount_id!)}`, {
    method: "PATCH",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ expires_at: campaign.endsAt.toISOString() }),
    signal: AbortSignal.timeout(5_000),
    cache: "no-store",
  });
  if (!res.ok) {
    logger.error("campaign: could not renew last year's code", { code: campaign.code, status: res.status });
    return null;
  }
  logger.info("campaign: last year's code renewed in Dodo", { campaign: campaign.id, code: campaign.code, at: now.toISOString() });
  return { ...old, expires_at: campaign.endsAt.toISOString() };
}

async function askDodo(campaign: Campaign, now: Date): Promise<Verdict> {
  if (!DODO_API_KEY) return { live: "unknown" };
  const hit = cache.get(campaign.code);
  if (hit) {
    if (now.getTime() - hit.at < TTL_MS) return hit.verdict;
    // Old enough to check again, but nobody waits for it: this page uses the
    // last answer and the next one gets the new. Past the hard limit the last
    // answer is no longer trusted.
    if (now.getTime() - hit.at < STALE_MS) {
      // One re-check a minute at most, however many pages ask.
      if (now.getTime() - (hit.recheckedAt ?? 0) > 60_000) {
        hit.recheckedAt = now.getTime();
        void lookUp(campaign, now);
      }
      return hit.verdict;
    }
  }
  return lookUp(campaign, now);
}

async function lookUp(campaign: Campaign, now: Date): Promise<Verdict> {
  let verdict: Verdict;
  try {
    const res = await fetch(`${dodoApiBase()}/discounts/code/${encodeURIComponent(campaign.code)}`, {
      headers: { authorization: `Bearer ${DODO_API_KEY}` },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (res.status === 404) {
      verdict = { live: false };
    } else if (res.status === 422 && isInactiveCode(await res.text().catch(() => ""))) {
      // Dodo answers a code that exists but hasn't started (or has ended)
      // with a 422; checkout would refuse it, so no offer is shown, unless it
      // is last year's code and can be renewed.
      const renewed = await renewLastYearsCode(campaign, now);
      verdict = renewed ? judgeDiscount(campaign, renewed, now) : { live: false };
    } else if (!res.ok) {
      verdict = { live: "unknown" };
      logger.warn("campaign: Dodo discount lookup failed", { code: campaign.code, status: res.status });
    } else {
      verdict = judgeDiscount(campaign, (await res.json()) as DodoDiscount, now);
    }
  } catch (err) {
    verdict = { live: "unknown" };
    logger.warn("campaign: Dodo discount lookup error", {
      code: campaign.code,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  if (verdict.live === false) {
    logger.warn("campaign: code is not live in Dodo, offer hidden", { campaign: campaign.id, code: campaign.code });
  }
  cache.set(campaign.code, { at: now.getTime(), verdict });
  return verdict;
}

/** The running campaign, if the calendar says so and Dodo doesn't say no. */
export async function getLiveCampaign(now: Date = new Date()): Promise<Campaign | null> {
  const campaign = activeCampaign(now);
  if (!campaign) return null;
  const verdict = await askDodo(campaign, now);
  if (verdict.live === false) return null;
  if (verdict.live === true && verdict.expiresAt && verdict.expiresAt < campaign.endsAt) {
    return { ...campaign, endsAt: verdict.expiresAt };
  }
  return campaign;
}

/** For tests. */
export function clearCampaignCache(): void {
  cache.clear();
}

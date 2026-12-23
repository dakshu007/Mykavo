import { PLAN_PRICES_USD, PLAN_YEARLY_PRICES_USD, yearlyWords } from "@mykavo/shared/plan-tier";

/**
 * MyKavo's prices as copy quotes them ("$20"). They come from the shared
 * price table (packages/shared/src/plan-tier.ts), so a price change there
 * reaches every page, answer and FAQ. Never type a MyKavo price into copy.
 */
export const PRO_PRICE = `$${PLAN_PRICES_USD.pro}`;
export const AGENCY_PRICE = `$${PLAN_PRICES_USD.agency}`;
export const PRO_YEARLY_PRICE = `$${PLAN_YEARLY_PRICES_USD.pro}`;
export const AGENCY_YEARLY_PRICE = `$${PLAN_YEARLY_PRICES_USD.agency.toLocaleString("en-US")}`;
/** What paying yearly gives, in words that follow the prices. */
export const YEARLY = yearlyWords();

/** Whole dollars stay whole: $200, $1,188, $16.67. */
export function usd(amount: number): string {
  return Number.isInteger(amount) ? `$${amount.toLocaleString("en-US")}` : `$${amount.toFixed(2)}`;
}

/** What a year costs per month: $200 a year is $16.67 a month. */
export function perMonth(yearlyUsd: number): number {
  return Math.round((yearlyUsd / 12) * 100) / 100;
}

/** What yearly billing saves against twelve monthly payments. */
export function yearlySaving(monthlyUsd: number, yearlyUsd: number): number {
  return Math.max(0, monthlyUsd * 12 - yearlyUsd);
}

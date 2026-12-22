import { PLAN_PRICES_USD, PLAN_YEARLY_PRICES_USD } from "@mykavo/shared/plan-tier";

/**
 * MyKavo's prices as copy quotes them ("$20"). They come from the shared
 * price table (packages/shared/src/plan-tier.ts), so a price change there
 * reaches every page, answer and FAQ. Never type a MyKavo price into copy.
 */
export const PRO_PRICE = `$${PLAN_PRICES_USD.pro}`;
export const AGENCY_PRICE = `$${PLAN_PRICES_USD.agency}`;
export const PRO_YEARLY_PRICE = `$${PLAN_YEARLY_PRICES_USD.pro}`;
export const AGENCY_YEARLY_PRICE = `$${PLAN_YEARLY_PRICES_USD.agency}`;

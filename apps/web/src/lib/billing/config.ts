/**
 * Dodo Payments configuration (Phase 8). All secrets are server-side only.
 * The paid product defaults to the user's Pro product; every value is
 * overridable by env so test/live and product changes need no code edit.
 */

import { CURRENT_PRICE_SET, type BillingInterval, type PriceSet } from "@mykavo/shared/plan-tier";
import { site } from "@/config/site";

/** The monthly Pro product id in Dodo (LIVE-mode product; override via env). */
export const DODO_PRODUCT_ID =
  process.env.DODO_PRODUCT_ID ?? "pdt_0NjKwQ1pTRkSQhk6cmVzo";

/** The monthly Agency product id in Dodo (LIVE-mode product; override via env). */
export const DODO_AGENCY_PRODUCT_ID =
  process.env.DODO_AGENCY_PRODUCT_ID ?? "pdt_0NoEhSbtZs80pP9y9XT0S";

/** The Starter product id in Dodo. Off sale since 22 December 2026: kept so its events are still recognised. */
export const DODO_STARTER_PRODUCT_ID =
  process.env.DODO_STARTER_PRODUCT_ID ?? "pdt_0NqfsjgjOLzIPXdwa8K9a";

/**
 * Yearly products (LIVE-mode, override via env). If any is ever unset, the monthly/yearly switch hides, so nobody is
 * offered a checkout that can't open.
 */
export const DODO_STARTER_YEARLY_PRODUCT_ID =
  process.env.DODO_STARTER_YEARLY_PRODUCT_ID ?? "pdt_0NqubNA3xvjEj4tTEMWug";
export const DODO_PRO_YEARLY_PRODUCT_ID = process.env.DODO_PRO_YEARLY_PRODUCT_ID ?? "pdt_0NqubXVzfBgPOEpvVanim";
export const DODO_AGENCY_YEARLY_PRODUCT_ID =
  process.env.DODO_AGENCY_YEARLY_PRODUCT_ID ?? "pdt_0NqubmqsMdzHnkEZ79M2H";

export type PaidPlan = "starter" | "pro" | "agency";
export type { BillingInterval };

/** Paid plans from cheapest to most expensive: moving right is an upgrade. */
export const PAID_PLAN_ORDER: readonly PaidPlan[] = ["starter", "pro", "agency"];

/** The paid plans a customer can buy or move to. Starter is only recognised, never sold. */
export const PLANS_ON_SALE = ["pro", "agency"] as const satisfies readonly PaidPlan[];
export type SalePlan = (typeof PLANS_ON_SALE)[number];

type Products = Record<BillingInterval, Record<PaidPlan, string>>;

/**
 * The Dodo products of each price list. A product's price is never edited in
 * Dodo: a new list gets new products, and the old ones stay here so the
 * people paying on them are still recognised and keep their price.
 * Starter is off sale, so it has no 2027 products.
 */
const PRODUCTS: Record<PriceSet, Products> = {
  "2026": {
    month: { starter: DODO_STARTER_PRODUCT_ID, pro: DODO_PRODUCT_ID, agency: DODO_AGENCY_PRODUCT_ID },
    year: { starter: DODO_STARTER_YEARLY_PRODUCT_ID, pro: DODO_PRO_YEARLY_PRODUCT_ID, agency: DODO_AGENCY_YEARLY_PRODUCT_ID },
  },
  // Pro $39 and $348, Agency $129 and $1,188. Fill these in before switching.
  "2027": {
    month: { starter: "", pro: process.env.DODO_PRO_2027_PRODUCT_ID ?? "", agency: process.env.DODO_AGENCY_2027_PRODUCT_ID ?? "" },
    year: { starter: "", pro: process.env.DODO_PRO_2027_YEARLY_PRODUCT_ID ?? "", agency: process.env.DODO_AGENCY_2027_YEARLY_PRODUCT_ID ?? "" },
  },
};
const PRICE_SET_IDS = Object.keys(PRODUCTS) as PriceSet[];

/**
 * The Dodo product that sells a plan today, or null when it isn't configured.
 * Starter falls back to its only products, which are recognised and not sold.
 */
export function productIdForPlan(plan: PaidPlan, interval: BillingInterval = "month"): string | null {
  return PRODUCTS[plan === "starter" ? "2026" : CURRENT_PRICE_SET][interval][plan] || null;
}

/** The plan, interval and price list a Dodo product sells, or null for a product we don't recognise. */
export function productInfo(
  productId: string | null | undefined,
): { plan: PaidPlan; interval: BillingInterval; priceSet: PriceSet } | null {
  if (!productId) return null;
  for (const priceSet of PRICE_SET_IDS) {
    for (const interval of ["month", "year"] as const) {
      for (const plan of PAID_PLAN_ORDER) {
        if (PRODUCTS[priceSet][interval][plan] === productId) return { plan, interval, priceSet };
      }
    }
  }
  return null;
}

/** The plan a Dodo product sells, or null for a product we don't recognise. */
export function planForProductId(productId: string | null | undefined): PaidPlan | null {
  return productInfo(productId)?.plan ?? null;
}

/** Whether every plan on sale can be bought yearly: the switch shows only then. */
export const yearlyBillingEnabled = PLANS_ON_SALE.every((plan) => Boolean(productIdForPlan(plan, "year")));

export const DODO_WEBHOOK_SECRET = process.env.DODO_WEBHOOK_SECRET ?? "";
export const DODO_API_KEY = process.env.DODO_API_KEY ?? "";
export const DODO_MODE = process.env.DODO_MODE === "live" ? "live" : "test";

// Hosted checkout host follows the mode - test products only resolve on the
// test host and vice versa.
const CHECKOUT_BASE =
  process.env.DODO_CHECKOUT_BASE ??
  (DODO_MODE === "live"
    ? "https://checkout.dodopayments.com/buy"
    : "https://test.checkout.dodopayments.com/buy");

const MANDATE_FLOOR_BY_SET: Record<PriceSet, number> = { "2026": 10_000, "2027": 15_000 };

/**
 * The autopay limit Indian cards register with the bank, in rupees.
 *
 * Dodo's default is Rs 15,000 - the RBI no-extra-authentication ceiling - and
 * customers read that as "MyKavo may take Rs 15,000 from my account". The
 * bank registers max(this floor, the actual charge), so a lower floor still
 * bills correctly. Rs 10,000 covers Agency at $79 plus GST with room for the
 * exchange rate, and Rs 15,000 covers it at $129, so a Pro customer who upgrades to Agency later is not
 * declined for going over the limit they first approved.
 *
 * Indian cards only: UPI AutoPay under Rs 15,000 always shows Rs 15,000 - an
 * NPCI rule no merchant can change.
 */
export const DODO_MANDATE_FLOOR_INR = (() => {
  const raw = Number(process.env.DODO_MANDATE_FLOOR_INR ?? MANDATE_FLOOR_BY_SET[CURRENT_PRICE_SET]);
  return Number.isFinite(raw) && raw >= 500 && raw <= 15000 ? Math.round(raw) : MANDATE_FLOOR_BY_SET[CURRENT_PRICE_SET];
})();

/** Whether the checkout button can be shown (product configured). */
export const billingEnabled = Boolean(productIdForPlan("pro"));

/** Whether Agency can be bought or upgraded to. */
export const agencyBillingEnabled = Boolean(productIdForPlan("agency"));

/** REST API base for the active mode (test vs live). */
export function dodoApiBase(): string {
  return DODO_MODE === "live"
    ? "https://live.dodopayments.com"
    : "https://test.dodopayments.com";
}

const appUrl = process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? site.url;

/**
 * Build the Dodo static-checkout URL for a paid plan. Attribution rides on
 * an UNGUESSABLE, server-issued `checkoutToken` (not a client-editable
 * workspace id) so a buyer cannot redirect a payment to a workspace they
 * don't own - the webhook resolves the token back to a workspace it
 * recorded, and reads the purchase `kind` from that server-issued intent
 * (never from metadata). Static links use `metadata_<key>` and
 * `redirect_url` (research §4). `metadata_kind` is informational only.
 * Null when the product is unconfigured.
 */
export function checkoutRedirectUrl(): string {
  return `${appUrl}/dashboard/billing?checkout=success`;
}

export function buildCheckoutUrl(params: {
  checkoutToken: string;
  email: string;
  plan?: SalePlan;
  interval?: BillingInterval;
}): string | null {
  const plan = params.plan ?? "pro";
  const productId = productIdForPlan(plan, params.interval ?? "month");
  if (!productId) return null;
  const url = new URL(`${CHECKOUT_BASE}/${productId}`);
  url.searchParams.set("quantity", "1");
  url.searchParams.set("email", params.email);
  url.searchParams.set("metadata_checkoutToken", params.checkoutToken);
  url.searchParams.set("metadata_kind", plan);
  url.searchParams.set("redirect_url", checkoutRedirectUrl());
  return url.toString();
}

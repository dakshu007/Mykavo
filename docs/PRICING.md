# Prices

One table holds every price: `PRICE_SETS` in `packages/shared/src/plan-tier.ts`.
Pages, FAQs, emails, structured data and support answers all read it.

| List | Pro monthly | Pro yearly | Agency monthly | Agency yearly |
| --- | --- | --- | --- | --- |
| 2026 (on sale now) | $20 | $200 | $79 | $790 |
| 2027 (ready, off) | $39 | $348 ($29 a month) | $129 | $1,188 ($99 a month) |

A subscription records the list it was bought on (`subscription.priceSet`, set
from the Dodo product by the webhook). Existing customers keep their price:
Billing, renewal reminders and the revenue figure all use their own list. Moving
between Pro and Agency buys the plan on the current list.

## Switching to the 2027 list

1. In Dodo, create four subscription products. Do not edit the price of an
   existing product: that would change what current customers pay.
2. Put the four product ids in `PRODUCTS["2027"]` in
   `apps/web/src/lib/billing/config.ts`. Product ids are public, not secrets.
3. Change `CURRENT_PRICE_SET` to `"2027"` in `packages/shared/src/plan-tier.ts`.
   `plans.test.ts` fails while a product is missing, so the site can never show
   a price it cannot sell.
4. Release after the New Year offer ends (5 January, India time).
5. In Dodo, add the new products to every discount code that will be used again
   (PRO17 for the day-10 email, and the seasonal codes).

## Why these numbers

Costs at the worst case, when a customer uses every AI credit and every post
and report in the plan. Dodo's fee is 4% + 40c, +1.5% for international cards
and +0.5% for subscriptions (dodopayments.com/pricing, December 2026). An AI
credit costs one cent; a keyword report or post about 6 cents.

| Plan | Charged | Dodo fee | AI, worst case | Left before hosting |
| --- | --- | --- | --- | --- |
| Pro monthly | $39 | $2.74 | $9.08 | $27.18 a month |
| Pro yearly | $348 | $21.28 | $108.96 | $217.76 a year |
| Agency monthly | $129 | $8.14 | $34.20 | $86.66 a month |
| Agency yearly | $1,188 | $71.68 | $410.40 | $705.92 a year |

## A seasonal code that makes itself

A campaign marked `creates: true` in `packages/shared/src/campaign.ts` (New Year today) creates its own discount code in
Dodo the first time the site looks for it inside its window and finds none. The code covers only the monthly products of
the plans it names, for the advertised percent and months, and expires when the window closes. It is made once per run:
`app_setting` keeps `campaign.created.<campaign id>`, so a code someone deletes in Dodo stays deleted and the offer
disappears from the site. If Dodo refuses, the site shows no offer and tries again at the next check.

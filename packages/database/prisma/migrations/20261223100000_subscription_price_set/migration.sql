-- The price list a subscription was bought on. Existing subscriptions are all
-- on the 2026 list, so the default is right for them.
ALTER TABLE "subscription" ADD COLUMN "priceSet" TEXT NOT NULL DEFAULT '2026';

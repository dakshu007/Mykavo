import { isAppPath } from "@/lib/attribution/core";

/**
 * Where the floating Kavo stays away: the signed-in app (the dashboard
 * mounts its own for Free accounts), signing in and up, pages a customer
 * shares with their own clients, one-purpose pages, Ask Kavo itself and the
 * support page, whose assistant already lives in that corner.
 */
const QUIET = /^\/(login|signup|account-deleted|oauth|ask|support|status|unsubscribe|welcome|preview|md)(\/|$)/;

export function offerAllowedOn(pathname: string, hostname = ""): boolean {
  return !isAppPath(pathname) && !QUIET.test(pathname) && !hostname.startsWith("ask.");
}

/** This browser already applied: the offer has nothing more to say. */
export const OFFER_APPLIED_KEY = "mk-pro-offer-applied";
/** Kavo already spoke up by itself in this visit. */
export const OFFER_SPOKE_KEY = "mk-pro-offer-spoke";
/** How long the message stays before it closes by itself. */
export const OFFER_MESSAGE_MS = 12_000;
/** A link like mykavo.app/#free-pro opens the form directly. */
export const OFFER_HASH = "#free-pro";

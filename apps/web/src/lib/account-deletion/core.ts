/**
 * Deleting an account: the words and rules shared by the form, the API, the
 * admin list and the tests. No server imports, so the client can use it.
 */

import { z } from "zod";

/** Asked, never required. The ids are stored, so do not rename them. */
export const DELETION_REASONS = [
  { id: "not_what_i_needed", label: "It is not what I needed" },
  { id: "missing_feature", label: "A feature I need is missing" },
  { id: "too_expensive", label: "It costs too much" },
  { id: "too_complicated", label: "It was hard to use" },
  { id: "too_many_alerts", label: "Too many alerts or false alarms" },
  { id: "switched", label: "I use another tool now" },
  { id: "no_longer_needed", label: "I no longer need it" },
  { id: "other", label: "Something else" },
] as const;

export type DeletionReason = (typeof DELETION_REASONS)[number]["id"];

const REASON_IDS = DELETION_REASONS.map((r) => r.id) as [DeletionReason, ...DeletionReason[]];

/** Plain words for a stored reason; older or unknown ids read as they are. */
export function deletionReasonLabel(id: string | null): string {
  if (!id) return "No reason given";
  return DELETION_REASONS.find((r) => r.id === id)?.label ?? id;
}

export const DELETE_WORD = "delete";
export const FEEDBACK_MAX = 2000;

/** The typed confirmation. Forgiving about capitals and spaces, nothing else. */
export function confirmsDeletion(typed: string): boolean {
  return typed.trim().toLowerCase() === DELETE_WORD;
}

const feedback = z.string().trim().max(FEEDBACK_MAX).optional();
const confirm = z.string().max(40).refine(confirmsDeletion);

export const deleteOwnAccountSchema = z.object({
  confirm,
  reason: z.enum(REASON_IDS).optional(),
  feedback,
});

export const adminDeleteAccountSchema = z.object({
  confirm,
  reason: z.enum(REASON_IDS).optional(),
  feedback,
  /** Send them "your account has been deleted". */
  notify: z.boolean().default(true),
});

/** What the person is told they will lose, from the numbers in the plan. */
export interface DeletionSummary {
  websites: number;
  workspaces: number;
  teammates: number;
  /** Something is being paid for through MyKavo's checkout. */
  paid: boolean;
  /** Stores billed by Shopify: these must be cancelled in Shopify first. */
  shopifyStores: string[];
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** `whose`: "your" on someone's own Settings, "their" for an admin. */
export function deletionConsequences(s: DeletionSummary, whose: "your" | "their" = "your"): string[] {
  const Whose = whose === "your" ? "Your" : "Their";
  return [
    s.websites > 0
      ? `${count(s.websites, "website")}, with every baseline, scan, screenshot, change and report`
      : `${Whose} websites, baselines, scans, screenshots, changes and reports`,
    `${Whose} chats, connections, API keys and alert settings`,
    ...(s.teammates > 0
      ? [`Access for ${count(s.teammates, "other person", "other people")} in ${whose} workspace${s.workspaces === 1 ? "" : "s"}`]
      : []),
    ...(s.paid ? [`${Whose} paid plan, which is cancelled right away`] : []),
  ];
}

/** Why it cannot be deleted from here yet, or null when it can. */
export function deletionBlockedBy(s: DeletionSummary): string | null {
  if (s.shopifyStores.length === 0) return null;
  return `${s.shopifyStores.join(", ")} pays for MyKavo through Shopify, and only Shopify can stop that. Uninstall MyKavo in that store's Shopify admin first, then delete the account here.`;
}

/** Everything the app's delete screen shows, so its words never drift from the web's. */
export function deletionScreen(s: DeletionSummary, whose: "your" | "their") {
  return { consequences: deletionConsequences(s, whose), blocked: deletionBlockedBy(s), reasons: DELETION_REASONS };
}

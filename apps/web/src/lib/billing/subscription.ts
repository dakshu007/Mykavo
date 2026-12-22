/**
 * Plan entitlement mapping (Phase 8). Bridges the raw DB entitlement to the
 * feature/limit config in @/config/plans. Persistence mutations live in
 * @mykavo/database (the webhook applies them inside a transaction).
 */

import { cache } from "react";
import { prisma, getWorkspaceEntitlement } from "@mykavo/database";
import { resolvePlan, type Plan, type PlanId } from "@/config/plans";

export interface WorkspaceSubscription {
  planId: PlanId;
  grandfathered: boolean;
  unlimited: boolean;
  status: string;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: Date | null;
  /** Monthly or yearly billing (Dodo); monthly for trials and Shopify. */
  billingInterval: "month" | "year";
  dodoCustomerId: string | null;
  dodoSubscriptionId: string | null;
  /** Who bills the plan in force (null on Free). */
  billedBy?: "dodo" | "shopify" | "trial" | null;
  /** When the free trial ends, when billedBy is "trial". */
  trialEndsAt?: Date | null;
  /** The store paying through Shopify, when billedBy is "shopify". */
  shopifyShop?: string | null;
}

/**
 * One lookup per page render, however many parts of the page ask (the layout,
 * the page, the usage cards). Outside a render, cache() is a plain call.
 */
export const getEntitlement = cache((workspaceId: string) => getWorkspaceEntitlement(prisma, workspaceId));

/** Resolve a workspace's effective plan (features + limits). */
export async function getWorkspacePlan(workspaceId: string): Promise<Plan> {
  const ent = await getEntitlement(workspaceId);
  return resolvePlan(
    ent?.planId ?? "free",
    ent?.grandfathered ?? false,
    ent?.unlimited ?? false,
    ent?.billedBy === "trial" ? (ent.trialEndsAt ?? null) : null,
  );
}

export async function getWorkspaceSubscription(
  workspaceId: string,
): Promise<WorkspaceSubscription | null> {
  const ent = await getEntitlement(workspaceId);
  return ent ?? null;
}

/**
 * A workspace's effective website limit. This is simply the plan's base limit
 * since the self-serve website add-on was retired (2026-07-17); the helper
 * stays so enforcement keeps one entry point if capacity math ever returns.
 */
export async function getEffectiveWebsiteLimit(workspaceId: string): Promise<number> {
  const plan = await getWorkspacePlan(workspaceId);
  return plan.limits.websites;
}

/**
 * Deleting an account and everything it owns.
 *
 * The person's own workspaces go with them: websites, pages, baselines,
 * scans, changes, reports, chats, connections and keys. Workspaces they only
 * joined stay; they just stop being a member.
 *
 * Websites go one at a time, not in one statement: a site monitored for a
 * year is a big cascade, and small steps mean a run that is cut off can
 * simply be run again. The user row goes last, so until everything else is
 * gone the person can still sign in and press the button again.
 *
 * Some tables name a person or workspace without a foreign key (they were
 * added to outlive a cascade, or by email before an account existed), so
 * they are cleared by hand here. A new table like that belongs in
 * deleteLooseRows.
 */

import type { PrismaClient } from "@prisma/client";
import {
  collectWebsiteArtifactKeys,
  collectWebsiteHistoryRefs,
  queueArtifactDeletions,
} from "./artifact-purge";
import { isMissingTableError } from "./automations";
import { findUnreferencedScreenshotKeys } from "./retention";
import { getWorkspaceEntitlement } from "./subscription";

/** Dodo statuses that can still charge someone. */
const ENDED = new Set(["cancelled", "expired", "failed"]);

export interface AccountDeletionPlan {
  user: { id: string; name: string; email: string; image: string | null; createdAt: Date };
  workspaces: { id: string; name: string; websites: number; brandLogoUrl: string | null }[];
  /** Other people who lose access because they were in this person's workspaces. */
  teammates: number;
  websites: number;
  /** Highest plan across their workspaces. */
  plan: "free" | "pro" | "agency";
  /** Subscriptions to cancel before anything is deleted. */
  dodoSubscriptionIds: string[];
  /** Stores that pay for MyKavo through Shopify; only Shopify can stop those. */
  shopifyBilledShops: string[];
}

/** What deleting this account would touch. Null when there is no such user. */
export async function planAccountDeletion(db: PrismaClient, userId: string): Promise<AccountDeletionPlan | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      createdAt: true,
      ownedWorkspaces: {
        select: {
          id: true,
          name: true,
          brandLogoUrl: true,
          _count: { select: { websites: true } },
          members: { select: { userId: true } },
          subscription: { select: { status: true, dodoSubscriptionId: true } },
          websiteAddons: { select: { status: true, dodoSubscriptionId: true } },
        },
      },
    },
  });
  if (!user) return null;

  const owned = user.ownedWorkspaces;
  const ids = owned.map((w) => w.id);
  const [shops, entitlements] = await Promise.all([
    ids.length === 0
      ? []
      : db.shopifyShop.findMany({
          where: {
            siteConnection: { is: { workspaceId: { in: ids } } },
            billingPlan: { not: null },
            uninstalledAt: null,
            billingCancelAtEnd: false,
          },
          select: { shop: true },
        }),
    Promise.all(ids.map((id) => getWorkspaceEntitlement(db, id))),
  ]);
  const plans = new Set(entitlements.map((e) => e?.planId));

  return {
    user: { id: user.id, name: user.name, email: user.email, image: user.image, createdAt: user.createdAt },
    workspaces: owned.map((w) => ({ id: w.id, name: w.name, websites: w._count.websites, brandLogoUrl: w.brandLogoUrl })),
    teammates: new Set(owned.flatMap((w) => w.members.map((m) => m.userId)).filter((id) => id !== userId)).size,
    websites: owned.reduce((n, w) => n + w._count.websites, 0),
    plan: plans.has("agency") ? "agency" : plans.has("pro") ? "pro" : "free",
    dodoSubscriptionIds: [
      ...new Set(
        owned
          .flatMap((w) => [w.subscription, ...w.websiteAddons])
          .flatMap((s) => (s?.dodoSubscriptionId && !ENDED.has(s.status) ? [s.dodoSubscriptionId] : [])),
      ),
    ],
    shopifyBilledShops: shops.map((s) => s.shop),
  };
}

/** A delete that may name a table this database does not have yet. */
async function clear(run: Promise<unknown>): Promise<void> {
  try {
    await run;
  } catch (err) {
    if (!isMissingTableError(err)) throw err;
  }
}

async function deleteLooseWorkspaceRows(db: PrismaClient, workspaceId: string): Promise<void> {
  const where = { workspaceId };
  await Promise.all([
    clear(db.workspaceTrial.deleteMany({ where })),
    clear(db.websiteAutoPause.deleteMany({ where })),
    clear(db.aiInsight.deleteMany({ where })),
    clear(db.aiQuotaUse.deleteMany({ where })),
    clear(db.askQuestionLog.deleteMany({ where })),
    clear(db.askFeedback.deleteMany({ where })),
    clear(db.serviceRequest.deleteMany({ where })),
    // What AI cost us stays counted, without saying whose it was.
    clear(db.aiUsage.updateMany({ where, data: { workspaceId: "deleted", websiteId: null } })),
  ]);
}

async function deleteLooseUserRows(db: PrismaClient, user: { id: string; email: string }): Promise<void> {
  const userId = user.id;
  // Forms and invites store the address as typed.
  const email = { equals: user.email, mode: "insensitive" as const };
  await Promise.all([
    // Chats in workspaces that stay: the thread is this person's.
    clear(db.askConversation.deleteMany({ where: { userId } })),
    clear(db.askQuestionLog.deleteMany({ where: { userId } })),
    clear(db.askFeedback.deleteMany({ where: { userId } })),
    clear(db.productReview.deleteMany({ where: { userId } })),
    clear(db.reviewAsk.deleteMany({ where: { userId } })),
    clear(db.signupAttribution.deleteMany({ where: { userId } })),
    clear(db.supportQuestion.deleteMany({ where: { userId } })),
    clear(db.extensionInstall.deleteMany({ where: { userId } })),
    clear(db.aiJob.updateMany({ where: { userId }, data: { userId: null } })),
    clear(db.serviceRequest.deleteMany({ where: { OR: [{ userId }, { email }] } })),
    clear(db.auditLead.deleteMany({ where: { email } })),
    clear(db.waitlistEntry.deleteMany({ where: { email } })),
    clear(db.appAccessRequest.deleteMany({ where: { email } })),
    clear(db.pilotApplication.deleteMany({ where: { email } })),
    clear(db.workspaceInvite.deleteMany({ where: { email } })),
    clear(db.emailOptOut.deleteMany({ where: { email } })),
    // One-time codes are filed under "<purpose>-<email>".
    clear(db.verification.deleteMany({ where: { identifier: { endsWith: `-${user.email.toLowerCase()}` } } })),
  ]);
}

/**
 * Delete the rows. Returns how many stored files were queued for removal.
 *
 * `historyKey` builds the key of a scanned page's links file (scanHistoryKey
 * in @mykavo/shared, which this package does not depend on). Safe to run
 * again after a failure: whatever is already gone is skipped.
 */
export async function deleteAccountRows(
  db: PrismaClient,
  plan: AccountDeletionPlan,
  historyKey: (ref: { workspaceId: string; scanId: string; monitoredPageId: string }) => string,
): Promise<{ filesQueued: number }> {
  let filesQueued = 0;
  for (const workspace of plan.workspaces) {
    const websites = await db.website.findMany({ where: { workspaceId: workspace.id }, select: { id: true } });
    for (const { id } of websites) {
      // Read before the cascade: afterwards nothing says which files were theirs.
      const [{ screenshotKeys, diffKeys }, refs] = await Promise.all([
        collectWebsiteArtifactKeys(db, id),
        collectWebsiteHistoryRefs(db, id),
      ]);
      await db.website.deleteMany({ where: { id } });
      const unreferenced = await findUnreferencedScreenshotKeys(db, screenshotKeys);
      filesQueued += await queueArtifactDeletions(
        db,
        workspace.id,
        [...unreferenced, ...diffKeys, ...refs.map((ref) => historyKey({ workspaceId: workspace.id, ...ref }))],
        "workspace_deleted",
      );
    }
    await deleteLooseWorkspaceRows(db, workspace.id);
    await db.workspace.deleteMany({ where: { id: workspace.id } });
  }
  await deleteLooseUserRows(db, plan.user);
  await db.user.deleteMany({ where: { id: plan.user.id } });
  return { filesQueued };
}

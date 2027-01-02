/**
 * Delete an account for good: used by Settings (the person themselves) and
 * by Tracking (a platform admin acting on a request).
 *
 * Order matters. Billing stops first and a failure there stops everything,
 * so nobody is ever charged for an account that no longer exists. Then the
 * rows go, then the files, the mailing list and the confirmation email,
 * whose failures are logged and never undo or hide a finished deletion.
 */

import { deleteAccountRows, planAccountDeletion, prisma, type AccountDeletionPlan } from "@mykavo/database";
import { accountDeletedEmail, brevoConfigured, brevoDeleteContact, customerIoDeletePerson, customerIoPeopleConfigured, sendEmail } from "@mykavo/email";
import { getDefaultStorage } from "@mykavo/scanner/storage";
import { scanHistoryKey } from "@mykavo/shared";
import { cancelSubscriptionNow } from "@/lib/billing/dodo-api";
import { logger } from "@/lib/logger";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { enqueueArtifactPurge } from "@/lib/queue";
import { deletionBlockedBy, type DeletionReason, type DeletionSummary } from "./core";

export type DeleteAccountResult =
  | { ok: true; emailed: boolean }
  | { ok: false; code: "not_found" | "admin" | "shopify" | "billing"; error: string };

export interface DeleteAccountInput {
  userId: string;
  source: "self" | "admin";
  reason?: DeletionReason;
  feedback?: string;
  notify: boolean;
}

export function summarizeDeletion(plan: AccountDeletionPlan): DeletionSummary {
  return {
    websites: plan.websites,
    workspaces: plan.workspaces.length,
    teammates: plan.teammates,
    paid: plan.dodoSubscriptionIds.length > 0,
    shopifyStores: plan.shopifyBilledShops,
  };
}

/** Numbers for the warning shown before deleting. Null when there is no such user. */
export async function loadDeletionSummary(userId: string): Promise<DeletionSummary | null> {
  const plan = await planAccountDeletion(prisma, userId);
  return plan ? summarizeDeletion(plan) : null;
}

/** A step after the rows are gone: worth a log line, never a failed deletion. */
async function afterwards(step: string, run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (err) {
    logger.error("account deletion: follow-up step failed", { step }, err);
    return false;
  }
}

/** Uploaded pictures live outside the scan files: photo and report logos. */
function uploadedImageKeys(plan: AccountDeletionPlan): string[] {
  const key = (url: string | null, route: string) => {
    const name = url?.match(new RegExp(`^/api/${route}/([a-f0-9]{32}\\.(?:jpg|png))$`))?.[1];
    return name ? [`${route}/${name}`] : [];
  };
  return [...key(plan.user.image, "avatars"), ...plan.workspaces.flatMap((w) => key(w.brandLogoUrl, "brand-logos"))];
}

export async function deleteAccount(input: DeleteAccountInput): Promise<DeleteAccountResult> {
  const account = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { email: true, emailVerified: true },
  });
  const plan = account ? await planAccountDeletion(prisma, input.userId) : null;
  if (!account || !plan) return { ok: false, code: "not_found", error: "This account no longer exists." };

  // The people who run MyKavo cannot be removed by a button.
  if (isPlatformAdmin(account)) {
    return { ok: false, code: "admin", error: "This is a MyKavo admin account, so it can't be deleted here." };
  }
  const blocked = deletionBlockedBy(summarizeDeletion(plan));
  if (blocked) return { ok: false, code: "shopify", error: blocked };

  try {
    for (const id of plan.dodoSubscriptionIds) await cancelSubscriptionNow(id);
  } catch (err) {
    logger.error("account deletion stopped: subscription not cancelled", { userId: input.userId }, err);
    return {
      ok: false,
      code: "billing",
      error: "The paid plan could not be cancelled just now, so nothing was deleted. Please try again in a few minutes.",
    };
  }

  const { filesQueued } = await deleteAccountRows(prisma, plan, scanHistoryKey);
  logger.info("account deleted", {
    userId: input.userId,
    source: input.source,
    workspaces: plan.workspaces.length,
    websites: plan.websites,
    filesQueued,
  });

  await afterwards("feedback", () =>
    prisma.accountDeletion.create({
      data: {
        source: input.source,
        reason: input.reason ?? null,
        feedback: input.feedback || null,
        plan: plan.plan,
        websites: plan.websites,
        accountAgeDays: Math.max(0, Math.floor((Date.now() - plan.user.createdAt.getTime()) / 86_400_000)),
      },
    }),
  );
  if (filesQueued > 0) {
    await afterwards("files", () =>
      Promise.all(plan.workspaces.map((w) => enqueueArtifactPurge({ workspaceId: w.id }))),
    );
  }
  for (const key of uploadedImageKeys(plan)) await afterwards("image", () => getDefaultStorage().delete(key));
  if (brevoConfigured()) await afterwards("mailing list", () => brevoDeleteContact(plan.user.email));
  if (customerIoPeopleConfigured()) await afterwards("customer.io", () => customerIoDeletePerson(plan.user.email));

  let emailed = false;
  if (input.notify) {
    await afterwards("email", async () => {
      const message = accountDeletedEmail({
        name: plan.user.name,
        hadPaidPlan: plan.dodoSubscriptionIds.length > 0,
        gaveFeedback: Boolean(input.reason || input.feedback),
      });
      const sent = await sendEmail({ to: [plan.user.email], ...message });
      if (!sent.ok) throw new Error(sent.error ?? "not sent");
      emailed = true;
    });
  }
  return { ok: true, emailed };
}

/**
 * "Welcome to MyKavo" - the one email a new account gets, to the customer.
 *
 * Sent on ACCOUNT CREATION, never on sign-in. A welcome that arrives every
 * time somebody logs in stops being a welcome and starts being a reason to
 * click "report spam", which costs the sending domain's reputation for every
 * alert MyKavo sends afterwards.
 *
 * It is sent regardless of the workspace's email-alert setting: it is a
 * single transactional message confirming an account somebody just created
 * at the address they just typed in - the same category as a receipt. It is
 * sent exactly once (see the de-duplication below), and it tells the reader
 * that alerts will come to this address, and where to change that.
 *
 * New accounts start on the Free plan: no new Pro trials since 13 Nov 2026
 * (NEW_TRIALS_OPEN in @mykavo/database), so their welcome has no trial in it.
 * Only a workspace whose trial started before then and is still running
 * gets the trial block, saying when it ends and what happens after.
 *
 * The wording lives in @mykavo/email, which CI tests; this file is lookup,
 * de-duplication and delivery.
 */

import { getActiveTrial, prisma, recordAutomationSend } from "@mykavo/database";
import { renderAutomation, sendEmail } from "@mykavo/email";
import { PILOT_DAYS, PLAN_WEBSITE_LIMITS, TRIAL_DAYS, TRIAL_MAX_WEBSITES, displayPersonName } from "@mykavo/shared";
import { loadAutomations, sentBy } from "./automation-settings";
import { logger } from "./logger";

const appBase = (process.env.APP_URL ?? "https://mykavo.app").replace(/\/+$/, "");

/** Same format as the trial emails (plan-emails.ts), e.g. "Friday, October 24". */
const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

/**
 * The welcome email's trial block: the workspace's running Pro trial, or
 * null. Null for a new account on Free; set for someone approved for the free
 * Pro offer before they signed up, and for a trial still running.
 */
export async function welcomeTrial(
  workspaceId: string,
): Promise<{ endsOn: string; days: number; maxWebsites: number } | null> {
  const trial = await getActiveTrial(prisma, workspaceId);
  if (!trial) return null;
  const endsOn = dayFormat.format(trial.endsAt);
  return trial.pilot
    ? { endsOn, days: PILOT_DAYS, maxWebsites: PLAN_WEBSITE_LIMITS.pro }
    : { endsOn, days: TRIAL_DAYS, maxWebsites: TRIAL_MAX_WEBSITES };
}

export async function runWelcomeEmailJob(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      ownedWorkspaces: { select: { id: true }, orderBy: { createdAt: "asc" }, take: 1 },
    },
  });
  if (!user) {
    // Deleted between signup and this job running. Nothing to send, nothing
    // wrong.
    logger.info("skipping welcome email for a user that no longer exists", { userId });
    return;
  }

  const workspaceId = user.ownedWorkspaces[0]?.id;
  if (!workspaceId) {
    // The signup hook creates the workspace before enqueueing this job, so
    // this means the workspace creation failed or the row was removed. Worth
    // saying out loud rather than sending a welcome to an account that cannot
    // actually monitor anything.
    logger.warn("skipping welcome email - the account owns no workspace", { userId });
    return;
  }

  // Switched off in Admin > Automations: nothing to send, and not an error.
  const automations = await loadAutomations();
  if (!automations.settings.welcome.enabled) {
    logger.info("welcome email is switched off in Automations", { userId });
    return;
  }

  // De-duplicate. pg-boss retries a job whose process died after the send but
  // before the ack, and a second "welcome" is a small but avoidable
  // embarrassment. The ledger is the Notification table rather than a new
  // column, so the welcome also shows up wherever notification history does.
  //
  // Only a SENT row blocks a retry: a FAILED or PENDING one means the last
  // attempt did not land, and that should be tried again.
  const already = await prisma.notification.findFirst({
    where: {
      workspaceId,
      channelType: "EMAIL",
      status: "SENT",
      ...sentBy("welcome", automations),
    },
    select: { id: true },
  });
  if (already) {
    logger.info("welcome email already sent for this workspace", { userId, workspaceId });
    return;
  }

  const trial = await welcomeTrial(workspaceId);

  const mail = renderAutomation(
    {
      key: "welcome",
      data: {
        // Whatever is stored may be junk - rows predating the signup name
        // check can hold anything - so the same fallback the admin list uses
        // decides what this email calls them.
        name: displayPersonName(user.name, user.email),
        addWebsiteUrl: `${appBase}/dashboard/websites/new`,
        alertsUrl: `${appBase}/dashboard/notifications`,
        docsUrl: `${appBase}/docs`,
        trial,
      },
    },
    automations.settings,
  );

  const result = await sendEmail({
    to: [user.email],
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });

  const row = await prisma.notification.create({
    select: { id: true },
    data: {
      workspaceId,
      channelType: "EMAIL",
      recipient: user.email,
      subject: mail.subject,
      status: result.ok ? "SENT" : "FAILED",
      sentAt: result.ok ? new Date() : null,
      errorMessage: result.error ?? null,
    },
  });

  await recordAutomationSend(prisma, { notificationId: row.id, automationKey: "welcome" }, automations.ready);

  if (!result.ok) {
    // Thrown, not swallowed: pg-boss retries this queue, and a transient
    // provider failure is exactly what those retries are for.
    throw new Error(`welcome email failed for ${userId}: ${result.error ?? "unknown"}`);
  }

  logger.info("welcome email sent", { userId, workspaceId, provider: result.provider });
}

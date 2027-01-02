/**
 * Hourly activation sweep - two emails that close the first-run loop:
 *
 *   1. "Baseline ready" - once per website, when its first baseline scan
 *      finishes. Baseline scans create no change events and so send no
 *      alert; without this, somebody adds a site, closes the tab, and never
 *      learns it worked. Only scans finished in the last 3 days qualify, so
 *      this never back-fills old websites.
 *
 *   1b. "Finish connecting WordPress" - once per account, to someone who
 *      pressed Connect in the plugin an hour or more ago and never approved
 *      it (see wordpress-connect-email.ts).
 *
 *   2. "Add your first website" - ONE reminder, a day or more after signup,
 *      to an owner whose workspaces have no website. This one does reach
 *      existing accounts, newest first, a few a day.
 *
 *   3. The Day 3 / 6 / 10 lifecycle series (see lifecycle-email.ts), for
 *      accounts 3 to 14 days old only.
 *
 *   4. Flows built in Admin > Automations (see flow-engine.ts).
 *
 * Both are budgeted (@mykavo/shared email-budget): the email plan has a hard
 * daily and monthly cap, and a reminder that uses up the day's quota would
 * make the next CRITICAL alert fail. Reminders only spend what alerts leave
 * over, and never more than ACTIVATION_REMINDERS_PER_DAY a day.
 *
 * Neither is sent to a workspace that switched email off. De-duplication
 * uses the Notification table (only a SENT row counts), like the welcome
 * email, so a crash between send and record costs at most one repeat.
 */

import { prisma, recordAutomationSend, type Prisma } from "@mykavo/database";
import { AUDIT_CHECK_COUNT, summarizeAuditReport, type AuditResult } from "@mykavo/seo-audit";
import {
  FIRST_WEBSITE_NUDGE_SUBJECT,
  LIFECYCLE_KEYS,
  LIFECYCLE_SUBJECT_PREFIXES,
  brevoAccount,
  brevoConfigured,
  marketingProvider,
  renderAutomation,
  sendCreditsLeft,
  sendEmail,
} from "@mykavo/email";
import {
  displayPersonName,
  emailAllowance,
  emailLimitsFromEnv,
  type EmailLimits,
  type EmailUsage,
} from "@mykavo/shared";
import { loadAutomations, sentBy, type Automations } from "./automation-settings";
import { resolveEmailConfig } from "./notify";
import { sendAutomatedEmail } from "./automation-send";
import { fullSyncDue, runBrevoSync } from "./brevo-sync";
import { runFlows } from "./flow-engine";
import { sendLifecycleEmails } from "./lifecycle-email";
import { sendWordPressConnectReminders } from "./wordpress-connect-email";
import { logger } from "./logger";
import { sendPlanEmails } from "./plan-emails";

const appBase = (process.env.APP_URL ?? "https://mykavo.app").replace(/\/+$/, "");
const DAY_MS = 24 * 60 * 60 * 1000;
/** Spacing between sends - well under the provider's per-second limit. */
const GAP_MS = 700;

const pause = () => new Promise((resolve) => setTimeout(resolve, GAP_MS));
/** Brevo credits left untouched each day, for campaigns and test sends. */
const BREVO_CREDIT_RESERVE = 20;

/**
 * Emails sent so far today and this month (UTC), read from the ledger.
 *
 * sentToday / sentThisMonth are what counts against RESEND's cap: once
 * promotional mail goes through another provider, it is left out, so the Day 3 / 6 / 10
 * series and flow emails no longer eat into the quota alerts rely on.
 */
async function currentUsage(a: Automations): Promise<EmailUsage> {
  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const sent = { channelType: "EMAIL" as const, status: "SENT" as const };
  const provider = marketingProvider();
  // Optional mail: the lifecycle series and flow emails. Through Customer.io,
  // the designed welcome and first-website emails leave Resend's count too.
  const offResendKeys = provider === "customerio" ? ["welcome", "first_website", ...LIFECYCLE_KEYS] : LIFECYCLE_KEYS;
  const promotional: Prisma.NotificationWhereInput = {
    OR: [
      ...LIFECYCLE_SUBJECT_PREFIXES.map((p) => ({ subject: { startsWith: p } })),
      ...(a.ready
        ? [
            { automationSend: { is: { automationKey: { in: offResendKeys } } } },
            { automationSend: { is: { automationKey: { startsWith: "flow:" } } } },
          ]
        : []),
    ],
  };
  const offResend = provider !== "resend";
  const [allToday, allThisMonth, promoToday, promoThisMonth, remindersToday] = await Promise.all([
    prisma.notification.count({ where: { ...sent, sentAt: { gte: dayStart } } }),
    prisma.notification.count({ where: { ...sent, sentAt: { gte: monthStart } } }),
    offResend ? prisma.notification.count({ where: { ...sent, sentAt: { gte: dayStart }, ...promotional } }) : 0,
    offResend ? prisma.notification.count({ where: { ...sent, sentAt: { gte: monthStart }, ...promotional } }) : 0,
    // Every optional reminder shares one daily cap: the first-website nudge
    // and the Day 3 / 6 / 10 lifecycle series.
    prisma.notification.count({
      where: {
        ...sent,
        sentAt: { gte: dayStart },
        OR: [
          { subject: FIRST_WEBSITE_NUDGE_SUBJECT },
          ...LIFECYCLE_SUBJECT_PREFIXES.map((p) => ({ subject: { startsWith: p } })),
          // Edited subjects are only recognisable through the send log.
          ...(a.ready
            ? [
                { automationSend: { is: { automationKey: { in: ["first_website", ...LIFECYCLE_KEYS] }, isTest: false } } },
                // Emails from the Automation Tool's flows.
                { automationSend: { is: { automationKey: { startsWith: "flow:" }, isTest: false } } },
              ]
            : []),
        ] satisfies Prisma.NotificationWhereInput[],
      },
    }),
  ]);
  return { sentToday: allToday - promoToday, sentThisMonth: allThisMonth - promoThisMonth, remindersToday };
}

/**
 * How many optional (promotional) emails may go out now. On Resend, the
 * REMINDER share of Resend's cap, as before. On Brevo, what Brevo says is
 * left of today's credits - campaigns spend the same credits - capped by the
 * daily reminder ceiling either way. If Brevo cannot be asked, nothing is
 * sent this hour rather than guessing.
 */
async function promotionalAllowance(limits: EmailLimits, usage: EmailUsage): Promise<number> {
  const provider = marketingProvider();
  if (provider === "resend") return emailAllowance("REMINDER", limits, usage);
  // Customer.io has no daily credit count to ask for: the reminder ceiling is the limit.
  if (provider === "customerio") return Math.max(0, limits.reminderDailyCap - usage.remindersToday);
  let credits: number;
  try {
    credits = sendCreditsLeft(await brevoAccount()) ?? Number.MAX_SAFE_INTEGER;
  } catch (err) {
    logger.warn("could not read Brevo credits; holding promotional email this run", {
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
  return Math.max(0, Math.min(credits - BREVO_CREDIT_RESERVE, limits.reminderDailyCap - usage.remindersToday));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

async function sendBaselineReady(budget: number, a: Automations): Promise<number> {
  if (budget <= 0 || !a.settings.baseline_ready.enabled) return 0;
  const scans = await prisma.scan.findMany({
    where: {
      triggerType: "BASELINE",
      status: { in: ["COMPLETED", "PARTIAL"] },
      pagesScanned: { gt: 0 },
      completedAt: { gte: new Date(Date.now() - 3 * DAY_MS) },
      website: {
        notifications: {
          none: { status: "SENT", ...sentBy("baseline_ready", a) },
        },
      },
    },
    orderBy: { completedAt: "asc" },
    take: budget,
    select: {
      id: true,
      pagesScanned: true,
      website: {
        select: {
          id: true,
          name: true,
          url: true,
          workspaceId: true,
          scanFrequency: true,
          nextScanAt: true,
          workspace: { select: { owner: { select: { email: true } } } },
        },
      },
    },
  });

  let sent = 0;
  const seen = new Set<string>();
  for (const scan of scans) {
    const site = scan.website;
    // Two baseline scans of one site in the window: one email.
    if (seen.has(site.id)) continue;
    seen.add(site.id);

    const owner = site.workspace.owner.email;
    const config = await resolveEmailConfig(site.workspaceId);
    if (!owner || !config) continue; // email switched off

    const host = hostOf(site.url);
    const mail = renderAutomation(
      {
        key: "baseline_ready",
        data: {
          websiteName: site.name,
          websiteHost: host,
          pagesScanned: scan.pagesScanned,
          websiteUrl: `${appBase}/dashboard/websites/${site.id}`,
          nextScan: site.nextScanAt
            ? site.nextScanAt.toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                timeZone: "UTC",
              })
            : null,
          frequency: site.scanFrequency === "DAILY" ? "Daily" : "Weekly",
          alertRecipients: config.recipients,
          alertsUrl: `${appBase}/dashboard/notifications`,
        },
      },
      a.settings,
    );
    const result = await sendEmail({ to: [owner], subject: mail.subject, html: mail.html, text: mail.text });
    const row = await prisma.notification.create({
      select: { id: true },
      data: {
        workspaceId: site.workspaceId,
        websiteId: site.id,
        scanId: scan.id,
        channelType: "EMAIL",
        recipient: owner,
        subject: mail.subject,
        status: result.ok ? "SENT" : "FAILED",
        sentAt: result.ok ? new Date() : null,
        errorMessage: result.error ?? null,
      },
    });
    await recordAutomationSend(prisma, { notificationId: row.id, automationKey: "baseline_ready" }, a.ready);
    if (!result.ok) {
      // Most likely the provider's quota or rate limit - stop rather than
      // hammer it; the next hourly run picks up where this left off.
      logger.warn("baseline-ready email failed, stopping this run", { websiteId: site.id, error: result.error });
      break;
    }
    sent++;
    await pause();
  }
  return sent;
}

/**
 * "Your first audit of example.com": once per website, after the automatic
 * day-one site audit (first-audit.ts). A crawl that was blocked or too thin
 * to say anything true sends nothing.
 */
async function sendFirstAuditFindings(budget: number, a: Automations): Promise<number> {
  if (budget <= 0 || !a.settings.first_audit.enabled) return 0;
  const audits = await prisma.siteAudit.findMany({
    where: {
      status: "COMPLETED",
      completedAt: { gte: new Date(Date.now() - 3 * DAY_MS) },
      website: {
        createdAt: { gte: new Date(Date.now() - 10 * DAY_MS) },
        notifications: { none: { status: "SENT", ...sentBy("first_audit", a) } },
      },
    },
    orderBy: { completedAt: "asc" },
    take: budget,
    select: {
      id: true,
      pagesCrawled: true,
      urlsDiscovered: true,
      healthScore: true,
      errorCount: true,
      warningCount: true,
      noticeCount: true,
      pagesWithErrors: true,
      stoppedReason: true,
      issues: true,
      website: {
        select: {
          id: true,
          url: true,
          workspaceId: true,
          workspace: { select: { owner: { select: { email: true, name: true } } } },
        },
      },
    },
  });

  let sent = 0;
  const seen = new Set<string>();
  for (const audit of audits) {
    const site = audit.website;
    if (seen.has(site.id)) continue;
    seen.add(site.id);
    // Only the website's very first audit.
    const first = await prisma.siteAudit.findFirst({ where: { websiteId: site.id }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (first?.id !== audit.id || audit.healthScore === null) continue;

    const result: AuditResult = {
      pagesCrawled: audit.pagesCrawled,
      urlsDiscovered: audit.urlsDiscovered,
      healthScore: audit.healthScore,
      errorCount: audit.errorCount,
      warningCount: audit.warningCount,
      noticeCount: audit.noticeCount,
      pagesWithErrors: audit.pagesWithErrors,
      issues: Array.isArray(audit.issues) ? (audit.issues as unknown as AuditResult["issues"]) : [],
      stoppedReason: (audit.stoppedReason ?? "completed") as AuditResult["stoppedReason"],
    };
    const summary = summarizeAuditReport(result);
    if (!summary.trustworthy) continue;

    const owner = site.workspace.owner;
    const config = await resolveEmailConfig(site.workspaceId);
    if (!owner.email || !config) continue; // email switched off

    const mail = renderAutomation(
      {
        key: "first_audit",
        data: {
          name: displayPersonName(owner.name, owner.email),
          websiteHost: hostOf(site.url).replace(/^www\./, ""),
          pagesCrawled: result.pagesCrawled,
          checkCount: AUDIT_CHECK_COUNT,
          healthScore: result.healthScore,
          errorCount: result.errorCount,
          warningCount: result.warningCount,
          noticeCount: result.noticeCount,
          issues: summary.shown.map((i) => ({
            title: i.title,
            severity: i.severity,
            explain: i.explain,
            fix: i.fix,
            count: i.count,
            exampleUrl: i.exampleUrl,
          })),
          auditUrl: `${appBase}/dashboard/site-audit/${audit.id}?from=email:first_audit`,
        },
      },
      a.settings,
    );
    const sendResult = await sendEmail({ to: [owner.email], subject: mail.subject, html: mail.html, text: mail.text });
    const row = await prisma.notification.create({
      select: { id: true },
      data: {
        workspaceId: site.workspaceId,
        websiteId: site.id,
        channelType: "EMAIL",
        recipient: owner.email,
        subject: mail.subject,
        status: sendResult.ok ? "SENT" : "FAILED",
        sentAt: sendResult.ok ? new Date() : null,
        errorMessage: sendResult.error ?? null,
      },
    });
    await recordAutomationSend(prisma, { notificationId: row.id, automationKey: "first_audit" }, a.ready);
    if (!sendResult.ok) {
      logger.warn("first-audit email failed, stopping this run", { websiteId: site.id, error: sendResult.error });
      break;
    }
    sent++;
    await pause();
  }
  return sent;
}

async function sendFirstWebsiteNudges(budget: number, a: Automations): Promise<number> {
  if (budget <= 0 || !a.settings.first_website.enabled) return 0;
  const users = await prisma.user.findMany({
    where: {
      createdAt: { lte: new Date(Date.now() - DAY_MS) },
      ownedWorkspaces: {
        some: {},
        every: {
          websites: { none: {} },
          notifications: { none: { status: { in: ["SENT", "PENDING"] }, ...sentBy("first_website", a) } },
          notificationChannels: { none: { type: "EMAIL", enabled: false } },
        },
      },
    },
    // Newest first: the most recent signups are the likeliest to come back.
    orderBy: { createdAt: "desc" },
    take: budget,
    select: {
      id: true,
      name: true,
      email: true,
      ownedWorkspaces: { select: { id: true }, orderBy: { createdAt: "asc" }, take: 1 },
    },
  });

  let sent = 0;
  for (const user of users) {
    const workspaceId = user.ownedWorkspaces[0]?.id;
    if (!workspaceId || !user.email) continue;
    // A reminder: nobody who unsubscribed from optional email gets it.
    const optedOut = await prisma.emailOptOut.findUnique({ where: { email: user.email.trim().toLowerCase() }, select: { id: true } });
    if (optedOut) continue;

    const mail = renderAutomation(
      {
        key: "first_website",
        data: {
          name: displayPersonName(user.name, user.email),
          addWebsiteUrl: `${appBase}/dashboard/websites/new`,
          docsUrl: `${appBase}/docs`,
        },
      },
      a.settings,
    );
    const result = await sendAutomatedEmail({
      workspaceId,
      to: user.email,
      key: "first_website",
      unsubscribable: false,
      a,
      render: () => mail,
    });
    if (!result.ok) {
      logger.warn("first-website reminder failed, stopping this run", { userId: user.id, error: result.error });
      break;
    }
    sent++;
    await pause();
  }
  return sent;
}

/**
 * How many emails of the ACTIVATION share may go out right now. For other
 * sweeps that send useful, non-critical mail about the customer's own sites
 * (WordPress Plugin Health, AI crawler alerts): they spend the same share as
 * "Baseline ready", so they can never use up what CRITICAL alerts need.
 */
export async function activationEmailAllowance(): Promise<number> {
  const limits = emailLimitsFromEnv(process.env);
  return emailAllowance("ACTIVATION", limits, await currentUsage(await loadAutomations()));
}

export async function runActivationSweep(): Promise<void> {
  const limits = emailLimitsFromEnv(process.env);

  // Brevo contacts first, so a campaign unsubscribe is known before any
  // optional email below is sent. Contained: a Brevo outage must not stop
  // the alerts-adjacent emails in this sweep.
  if (brevoConfigured()) {
    try {
      await runBrevoSync((await fullSyncDue()) ? "full" : "incremental");
    } catch {
      // Logged by runBrevoSync.
    }
  }

  // Admin > Automations: on/off, wording and timing for everything below.
  const automations = await loadAutomations();

  const before = await currentUsage(automations);
  const baselineReady = await sendBaselineReady(emailAllowance("ACTIVATION", limits, before), automations);

  // The day-one audit's findings: about their own site, same share.
  let firstAudit = 0;
  try {
    firstAudit = await sendFirstAuditFindings(emailAllowance("ACTIVATION", limits, await currentUsage(automations)), automations);
  } catch (err) {
    logger.error("first-audit emails skipped this run", { error: err instanceof Error ? err.message : String(err) });
  }

  // Same share as "Baseline ready": help finishing something they started.
  let wordpressConnect = 0;
  try {
    wordpressConnect = await sendWordPressConnectReminders(
      emailAllowance("ACTIVATION", limits, await currentUsage(automations)),
      automations,
    );
  } catch (err) {
    logger.error("wordpress connect reminders skipped this run", { error: err instanceof Error ? err.message : String(err) });
  }

  // Plan emails (trial ending/ended, monitoring paused): about the person's
  // own account, on the same share.
  try {
    await sendPlanEmails(emailAllowance("ACTIVATION", limits, await currentUsage(automations)), automations);
  } catch (err) {
    logger.error("plan emails skipped this run", { error: err instanceof Error ? err.message : String(err) });
  }

  // Re-read: the baseline emails just spent some of the same budget.
  const after = await currentUsage(automations);
  const reminders = await sendFirstWebsiteNudges(emailAllowance("REMINDER", limits, after), automations);

  // Day 3 / 6 / 10 series, from what reminders left of the REMINDER share.
  // A failure here (for instance the email_opt_out migration not applied
  // yet) must not undo the emails above, so it is contained and logged.
  let lifecycle = 0;
  try {
    lifecycle = await sendLifecycleEmails(await promotionalAllowance(limits, await currentUsage(automations)), automations);
  } catch (err) {
    logger.error("lifecycle emails skipped this run", { error: err instanceof Error ? err.message : String(err) });
  }

  // Flows built in the Automation Tool, from what is left of the same share.
  let flows = 0;
  try {
    flows = await runFlows(await promotionalAllowance(limits, await currentUsage(automations)), automations);
  } catch (err) {
    logger.error("automation flows skipped this run", { error: err instanceof Error ? err.message : String(err) });
  }

  logger.info("activation sweep finished", {
    baselineReady,
    firstAudit,
    wordpressConnect,
    reminders,
    lifecycle,
    flows,
    sentToday: after.sentToday + reminders + lifecycle + flows,
    dailyLimit: limits.daily,
    sentThisMonth: after.sentThisMonth + reminders + lifecycle + flows,
    monthlyLimit: limits.monthly,
  });
}

/**
 * Emails about the plan: "we added a Pro trial", "3 days left of your Pro trial", "your trial has
 * ended", "we paused monitoring" and (storage-warning-email.ts) "log in within 7 days to keep
 * your monitoring history". The state changes behind them happen in
 * plan-sweep.ts regardless of email; these only tell people, once each, on
 * the ACTIVATION share of the email budget (they are about the person's own
 * account, so no unsubscribe link). Each switch lives in Admin > Automations.
 */

import { prisma, getWorkspaceEntitlement, trialDaysLeft, isMissingTableError } from "@mykavo/database";
import { PILOT_ENDED_COPY, PILOT_ENDING_COPY, renderAutomation, trialEndedEmail, trialEndingEmail } from "@mykavo/email";
import { PILOT_SOURCE, PLAN_PRICES_USD, TRIAL_MAX_WEBSITES, TRIAL_REMINDER_DAYS_LEFT, displayPersonName } from "@mykavo/shared";
import { PLAN_PAGE_LIMITS, PLAN_WEBSITE_LIMITS } from "@mykavo/shared/plan-tier";
import { activeCampaign, campaignCovers, campaignPrice } from "@mykavo/shared/campaign";
import { appBase } from "./automation-data";
import { sendAutomatedEmail } from "./automation-send";
import type { Automations } from "./automation-settings";
import { logger } from "./logger";
import { resolveEmailConfig } from "./notify";
import { sendInactiveClearWarnings } from "./storage-warning-email";

const DAY_MS = 24 * 60 * 60 * 1000;
const GAP_MS = 700;
const pause = () => new Promise((resolve) => setTimeout(resolve, GAP_MS));

const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

async function owner(workspaceId: string): Promise<{ name: string; email: string } | null> {
  const ws = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { owner: { select: { name: true, email: true } } },
  });
  if (!ws?.owner.email) return null;
  return { name: displayPersonName(ws.owner.name, ws.owner.email), email: ws.owner.email };
}

/** Still on the trial (or still Free after it): true when an email about it still makes sense. */
async function notPaying(workspaceId: string): Promise<boolean> {
  const ent = await getWorkspaceEntitlement(prisma, workspaceId);
  return !ent || ent.planId === "free" || ent.billedBy === "trial";
}

/** "We added a trial to your account": only for trials MyKavo granted (reactivation), once. */
async function sendTrialStarted(budget: number, a: Automations, now: Date): Promise<number> {
  if (budget <= 0) return 0;
  const due = await prisma.workspaceTrial.findMany({
    where: { source: "reactivation", startedEmailAt: null, endedAt: null, endsAt: { gt: now } },
    orderBy: { startedAt: "asc" },
    take: 50,
  });
  let sent = 0;
  for (const trial of due) {
    if (sent >= budget) break;
    const mark = () => prisma.workspaceTrial.update({ where: { workspaceId: trial.workspaceId }, data: { startedEmailAt: now } });
    const to = await owner(trial.workspaceId);
    if (!a.settings.trial_started.enabled || !to || !(await notPaying(trial.workspaceId)) || !(await resolveEmailConfig(trial.workspaceId))) {
      await mark();
      continue;
    }
    const result = await sendAutomatedEmail({
      workspaceId: trial.workspaceId,
      to: to.email,
      key: "trial_started",
      unsubscribable: false,
      a,
      render: () =>
        renderAutomation(
          {
            key: "trial_started",
            data: {
              name: to.name,
              endsOn: dayFormat.format(trial.endsAt),
              maxWebsites: TRIAL_MAX_WEBSITES,
              dashboardUrl: `${appBase}/dashboard?from=email:trial_started`,
            },
          },
          a.settings,
        ),
    });
    if (!result.ok) {
      logger.warn("trial started email failed, stopping this run", { workspaceId: trial.workspaceId, error: result.error });
      break;
    }
    await mark();
    sent++;
    await pause();
  }
  return sent;
}

const SEVERITY_RANK = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"] as const;

/** The most serious change caught since the trial started, for the reminder. */
export async function worstChange(
  workspaceId: string,
  since: Date,
): Promise<{ severity: string; title: string; page: string } | null> {
  for (const severity of SEVERITY_RANK.slice(0, 3)) {
    const event = await prisma.changeEvent.findFirst({
      where: { website: { workspaceId }, detectedAt: { gte: since }, severity },
      orderBy: { detectedAt: "desc" },
      select: { title: true, monitoredPage: { select: { url: true } }, website: { select: { url: true } } },
    });
    if (event) return { severity, title: event.title, page: shortUrl(event.monitoredPage?.url ?? event.website.url) };
  }
  return null;
}

/** "example.com/pricing" from a full URL. */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return url;
  }
}

async function sendTrialReminders(budget: number, a: Automations, now: Date): Promise<number> {
  if (budget <= 0 || !a.settings.trial_ending.enabled) return 0;
  const due = await prisma.workspaceTrial.findMany({
    where: {
      reminderSentAt: null,
      endedAt: null,
      endsAt: { gt: now, lte: new Date(now.getTime() + TRIAL_REMINDER_DAYS_LEFT * DAY_MS) },
    },
    take: 50,
  });
  let sent = 0;
  for (const trial of due) {
    if (sent >= budget) break;
    const mark = () => prisma.workspaceTrial.update({ where: { workspaceId: trial.workspaceId }, data: { reminderSentAt: now } });
    if (!(await notPaying(trial.workspaceId))) {
      await mark();
      continue;
    }
    const to = await owner(trial.workspaceId);
    if (!to || !(await resolveEmailConfig(trial.workspaceId))) {
      await mark();
      continue;
    }
    const since = { gte: trial.startedAt };
    const [websites, scans, changes, worstEvent] = await Promise.all([
      prisma.website.count({ where: { workspaceId: trial.workspaceId } }),
      prisma.scan.count({ where: { website: { workspaceId: trial.workspaceId }, status: { in: ["COMPLETED", "PARTIAL"] }, createdAt: since } }),
      prisma.changeEvent.count({ where: { website: { workspaceId: trial.workspaceId }, detectedAt: since } }),
      worstChange(trial.workspaceId, trial.startedAt),
    ]);
    const campaign = activeCampaign(now);
    const offer =
      campaign && campaignCovers(campaign, "pro")
        ? {
            name: campaign.name,
            code: campaign.code,
            percent: campaign.percent,
            price: campaignPrice(PLAN_PRICES_USD.pro, campaign.percent),
            cycles: campaign.cycles,
            endsOn: dayFormat.format(new Date(campaign.endsAt.getTime() - 1)),
          }
        : null;
    const data = {
      name: to.name,
      daysLeft: Math.max(1, trialDaysLeft(trial.endsAt, now)),
      endsOn: dayFormat.format(trial.endsAt),
      price: PLAN_PRICES_USD.pro,
      scans,
      changes,
      websites,
      upgradeUrl: `${appBase}/dashboard/billing?from=email:trial_ending`,
      worst: worstEvent,
      free: { websites: PLAN_WEBSITE_LIMITS.free, pages: PLAN_PAGE_LIMITS.free, frequency: "once a week" },
      offer,
    };
    const result = await sendAutomatedEmail({
      workspaceId: trial.workspaceId,
      to: to.email,
      key: "trial_ending",
      unsubscribable: false,
      a,
      render: () =>
        trial.source === PILOT_SOURCE ? trialEndingEmail(data, PILOT_ENDING_COPY) : renderAutomation({ key: "trial_ending", data }, a.settings),
    });
    if (!result.ok) {
      logger.warn("trial reminder failed, stopping this run", { workspaceId: trial.workspaceId, error: result.error });
      break;
    }
    await mark();
    sent++;
    await pause();
  }
  return sent;
}

async function sendTrialEnded(budget: number, a: Automations, now: Date): Promise<number> {
  if (budget <= 0 || !a.settings.trial_ended.enabled) return 0;
  const ended = await prisma.workspaceTrial.findMany({
    where: { endedAt: { not: null }, endedEmailAt: null },
    take: 50,
  });
  let sent = 0;
  for (const trial of ended) {
    if (sent >= budget) break;
    const mark = () => prisma.workspaceTrial.update({ where: { workspaceId: trial.workspaceId }, data: { endedEmailAt: now } });
    if (!(await notPaying(trial.workspaceId))) {
      await mark();
      continue;
    }
    const to = await owner(trial.workspaceId);
    if (!to || !(await resolveEmailConfig(trial.workspaceId))) {
      await mark();
      continue;
    }
    const pausedRows = await prisma.websiteAutoPause.findMany({
      where: { workspaceId: trial.workspaceId, reason: "OVER_LIMIT" },
      select: { websiteId: true },
    });
    const upgradeUrl = `${appBase}/dashboard/billing?from=email:trial_ended`;
    const pausedWebsites = pausedRows.length
      ? (await prisma.website.findMany({ where: { id: { in: pausedRows.map((r) => r.websiteId) } }, select: { name: true } })).map((w) => w.name)
      : [];
    const result = await sendAutomatedEmail({
      workspaceId: trial.workspaceId,
      to: to.email,
      key: "trial_ended",
      unsubscribable: false,
      a,
      render: () =>
        trial.source === PILOT_SOURCE
          ? trialEndedEmail({ name: to.name, pausedWebsites, upgradeUrl }, PILOT_ENDED_COPY)
          : renderAutomation(
              { key: "trial_ended", data: { name: to.name, pausedWebsites, trialWebsites: TRIAL_MAX_WEBSITES, upgradeUrl } },
              a.settings,
            ),
    });
    if (!result.ok) {
      logger.warn("trial ended email failed, stopping this run", { workspaceId: trial.workspaceId, error: result.error });
      break;
    }
    await mark();
    sent++;
    await pause();
  }
  return sent;
}

async function sendPausedNotices(budget: number, a: Automations, now: Date): Promise<number> {
  if (budget <= 0) return 0;
  const rows = await prisma.websiteAutoPause.findMany({
    where: { reason: "DORMANT", notifiedAt: null },
    orderBy: { pausedAt: "asc" },
    take: 200,
  });
  const byWorkspace = new Map<string, string[]>();
  for (const r of rows) byWorkspace.set(r.workspaceId, [...(byWorkspace.get(r.workspaceId) ?? []), r.websiteId]);

  let sent = 0;
  for (const [workspaceId, websiteIds] of byWorkspace) {
    if (sent >= budget) break;
    const mark = () => prisma.websiteAutoPause.updateMany({ where: { websiteId: { in: websiteIds } }, data: { notifiedAt: now } });
    const to = await owner(workspaceId);
    if (!a.settings.monitoring_paused.enabled || !to || !(await resolveEmailConfig(workspaceId))) {
      await mark();
      continue;
    }
    const websites = (await prisma.website.findMany({ where: { id: { in: websiteIds } }, select: { name: true } })).map((w) => w.name);
    if (websites.length === 0) {
      await mark();
      continue;
    }
    const result = await sendAutomatedEmail({
      workspaceId,
      to: to.email,
      key: "monitoring_paused",
      unsubscribable: false,
      a,
      render: () =>
        renderAutomation({ key: "monitoring_paused", data: { name: to.name, websites, resumeUrl: `${appBase}/dashboard` } }, a.settings),
    });
    if (!result.ok) {
      logger.warn("paused notice failed, stopping this run", { workspaceId, error: result.error });
      break;
    }
    await mark();
    sent++;
    await pause();
  }
  return sent;
}

/** All five (the last is the inactive-account warning), sharing one budget. Returns emails sent. */
export async function sendPlanEmails(budget: number, a: Automations): Promise<number> {
  if (budget <= 0) return 0;
  const now = new Date();
  try {
    let sent = await sendTrialStarted(budget, a, now);
    sent += await sendTrialReminders(budget - sent, a, now);
    sent += await sendTrialEnded(budget - sent, a, now);
    sent += await sendPausedNotices(budget - sent, a, now);
    sent += await sendInactiveClearWarnings(budget - sent, a, now);
    return sent;
  } catch (err) {
    if (isMissingTableError(err)) return 0; // trial/auto-pause migration not applied yet
    throw err;
  }
}

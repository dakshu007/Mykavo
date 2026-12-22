/**
 * Notification engine (spec §27). After a scan, send ONE grouped email per
 * website summarizing changes at or above the workspace's severity threshold,
 * or a failure alert when the scan failed. Records every send as a
 * Notification row. Never one email per change.
 */

import { prisma, getWorkspaceEntitlement, type ChangeSeverity } from "@mykavo/database";
import {
  sendEmail,
  scanSummaryEmail,
  failureAlertEmail,
  deployVerdictEmail,
  type ChangeLine,
  type Severity,
} from "@mykavo/email";
import {
  EMAIL_ALERTS_ON_BY_DEFAULT,
  failureAlert as pushFailureAlert,
  scanAlert as pushScanAlert,
  dispatchChannelMessage,
  channelTargetUrl,
  isWebhookChannelType,
  maskChannelUrl,
  WEBHOOK_CHANNEL_TYPES,
  type ChannelMessage,
} from "@mykavo/shared";
import { groupedPages } from "@mykavo/comparison-engine";
import { logger } from "./logger";
import { fanOutToPush } from "./push";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Free plan only: how long before this scan MyKavo last checked the website,
 * for the "may have been live for up to N days" line. Null on paid plans,
 * for a first comparison, or on any lookup failure (the alert matters more).
 */
async function freePlanGap(
  workspaceId: string,
  websiteId: string,
  scanId: string,
  scanStartedAt: Date,
): Promise<{ days: number; upgradeUrl: string } | null> {
  try {
    const ent = await getWorkspaceEntitlement(prisma, workspaceId);
    if (ent && ent.planId !== "free") return null;
    const previous = await prisma.scan.findFirst({
      where: { websiteId, id: { not: scanId }, status: { in: ["COMPLETED", "PARTIAL"] }, completedAt: { lt: scanStartedAt } },
      orderBy: { completedAt: "desc" },
      select: { completedAt: true },
    });
    if (!previous?.completedAt) return null;
    const days = Math.round((scanStartedAt.getTime() - previous.completedAt.getTime()) / DAY_MS);
    return { days, upgradeUrl: `${dashboardBase}/dashboard/billing?from=email:alert_gap` };
  } catch {
    return null;
  }
}

const SEVERITY_RANK: Record<Severity, number> = {
  INFO: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

interface ChannelConfig {
  recipients: string[];
  minSeverity: Severity;
  failureAlerts: boolean;
}

const DEFAULT_MIN_SEVERITY: Severity = "HIGH";

/**
 * The workspace's email channel config, or null when it must not be emailed.
 *
 * A saved channel is followed exactly, including "off". With no saved
 * channel, email alerts are on by default (EMAIL_ALERTS_ON_BY_DEFAULT) and go
 * to the workspace owner.
 */
export async function resolveEmailConfig(workspaceId: string): Promise<ChannelConfig | null> {
  const channel = await prisma.notificationChannel.findUnique({
    where: { workspaceId_type: { workspaceId, type: "EMAIL" } },
  });

  if (channel) {
    if (!channel.enabled) return null;
    const cfg = channel.configuration as Partial<ChannelConfig> | null;
    const recipients = Array.isArray(cfg?.recipients) ? cfg!.recipients : [];
    if (recipients.length === 0) return null;
    return {
      recipients,
      minSeverity: cfg?.minSeverity ?? DEFAULT_MIN_SEVERITY,
      failureAlerts: cfg?.failureAlerts ?? true,
    };
  }

  // No channel row: nobody has chosen, so the default applies. An
  // unreadable workspace resolves to NOT emailing - mailing on the strength
  // of a failed query is the wrong direction to fail in.
  if (!EMAIL_ALERTS_ON_BY_DEFAULT) return null;
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { owner: { select: { email: true } } },
  });
  if (!workspace?.owner.email) return null;

  return {
    recipients: [workspace.owner.email],
    minSeverity: DEFAULT_MIN_SEVERITY,
    failureAlerts: true,
  };
}

function pagePath(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

const dashboardBase = process.env.APP_URL ?? "http://localhost:3000";

/** Whether the website's scan before this one also ended FAILED. */
async function previousScanFailed(
  websiteId: string,
  scan: { id: string; createdAt: Date },
): Promise<boolean> {
  const previous = await prisma.scan.findFirst({
    where: {
      websiteId,
      id: { not: scan.id },
      createdAt: { lt: scan.createdAt },
      status: { in: ["COMPLETED", "PARTIAL", "FAILED"] },
    },
    orderBy: { createdAt: "desc" },
    select: { status: true },
  });
  return previous?.status === "FAILED";
}

async function record(
  workspaceId: string,
  websiteId: string,
  scanId: string,
  recipients: string[],
  subject: string,
  result: { ok: boolean; error?: string },
): Promise<void> {
  await prisma.notification.create({
    data: {
      workspaceId,
      websiteId,
      scanId,
      channelType: "EMAIL",
      recipient: recipients.join(", "),
      subject,
      status: result.ok ? "SENT" : "FAILED",
      sentAt: result.ok ? new Date() : null,
      errorMessage: result.error ?? null,
    },
  });
}

/**
 * Fan a message out to the workspace's enabled Slack/Discord/webhook channels
 * (spec §27 future channels). Each dispatch is recorded as a Notification row;
 * one channel failing never affects the others or the email path.
 */
export async function fanOutToChannels(
  workspaceId: string,
  websiteId: string,
  scanId: string | null,
  message: ChannelMessage,
): Promise<void> {
  const channels = await prisma.notificationChannel.findMany({
    where: { workspaceId, enabled: true, type: { in: [...WEBHOOK_CHANNEL_TYPES] } },
  });

  for (const channel of channels) {
    if (!isWebhookChannelType(channel.type)) continue;
    const result = await dispatchChannelMessage(channel, message);
    const target = channelTargetUrl(channel.type, channel.configuration);
    await prisma.notification.create({
      data: {
        workspaceId,
        websiteId,
        scanId,
        channelType: channel.type,
        recipient: target ? maskChannelUrl(target) : channel.type,
        subject: message.title,
        status: result.ok ? "SENT" : "FAILED",
        sentAt: result.ok ? new Date() : null,
        errorMessage: result.error ?? null,
      },
    });
    logger.info("channel alert dispatched", {
      scanId,
      workspaceId,
      channelType: channel.type,
      ok: result.ok,
      ...(result.error ? { error: result.error } : {}),
    });
  }
}

/**
 * Send notifications for a finished scan. Returns whether an email was sent.
 */
export async function notifyForScan(scanId: string): Promise<boolean> {
  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    include: {
      website: {
        select: { id: true, name: true, url: true, workspaceId: true, muteAlertsUntil: true },
      },
    },
  });
  if (!scan) return false;

  const { website } = scan;

  // Maintenance window (spec §25): change events are already recorded by the
  // compare step - just don't send anything (no emails, channels, or rows).
  // DEPLOY is exempt: the caller explicitly asked for this check (deploys
  // often happen DURING maintenance windows), so the verdict always ships.
  if (
    scan.triggerType !== "DEPLOY" &&
    website.muteAlertsUntil &&
    website.muteAlertsUntil > new Date()
  ) {
    logger.info("alerts muted, skipped", {
      scanId,
      websiteId: website.id,
      muteAlertsUntil: website.muteAlertsUntil.toISOString(),
    });
    return false;
  }
  const host = (() => {
    try {
      return new URL(website.url).hostname;
    } catch {
      return website.url;
    }
  })();
  const scanTime = (scan.completedAt ?? scan.createdAt).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  // Email config may be absent/disabled - chat channels still fire.
  const config = await resolveEmailConfig(website.workspaceId);

  // Failure alert (spec §27 failure alerts).
  //
  // A scan that captured every page but could not produce a verdict -
  // comparison or baseline creation fell over - alerts here too. It is not a
  // FAILED scan and its snapshots are real, but staying quiet about it would
  // be read as "nothing changed", which is exactly the reassurance MyKavo has
  // no basis to give.
  const verdictMissing =
    scan.errorCode === "COMPARISON_FAILED" ||
    scan.errorCode === "COMPARISON_INCOMPLETE" ||
    scan.errorCode === "BASELINE_FAILED";

  if (scan.status === "FAILED" || verdictMissing) {
    const reason =
      scan.errorMessage ??
      "Every monitored page failed to scan. The site may be down or blocking requests.";
    const dashboardUrl = `${dashboardBase}/dashboard/websites/${website.id}`;
    const title = verdictMissing
      ? `Scan incomplete on ${host} - changes were not checked`
      : `Scan failed on ${host}`;

    // A site that stays down is retried at least daily. The first failure
    // alerts; the retries that fail the same way stay quiet until a scan
    // succeeds again (the site-health sweep keeps reporting downtime).
    const repeatFailure = scan.status === "FAILED" && (await previousScanFailed(website.id, scan));
    if (repeatFailure) {
      logger.info("repeat failure, alert skipped", { scanId, websiteId: website.id });
      return false;
    }

    let ok = false;
    if (config?.failureAlerts) {
      const email = failureAlertEmail({
        websiteName: website.name,
        websiteHost: host,
        scanTime,
        reason,
        dashboardUrl,
        kind: verdictMissing ? "incomplete" : "failed",
      });
      const result = await sendEmail({ to: config.recipients, subject: email.subject, html: email.html, text: email.text });
      await record(website.workspaceId, website.id, scan.id, config.recipients, email.subject, result);
      logger.info("failure alert sent", {
        scanId,
        ok: result.ok,
        provider: result.provider,
        errorCode: scan.errorCode,
      });
      ok = result.ok;
    }
    await fanOutToChannels(website.workspaceId, website.id, scan.id, {
      title,
      lines: [reason, `Scanned ${scanTime}`],
      url: dashboardUrl,
      severity: verdictMissing ? "HIGH" : "CRITICAL",
    });
    await fanOutToPush(
      website.workspaceId,
      website.id,
      scan.id,
      pushFailureAlert({
        host,
        websiteId: website.id,
        reason,
        kind: verdictMissing ? "incomplete" : "failed",
      }),
    );
    return ok;
  }

  // Deploy checks ALWAYS get a verdict - a clean result is the product
  // moment ("deploy verified"), and an explicitly requested check ignores
  // the routine-alert severity threshold: the caller asked, so they hear
  // back about every change.
  if (scan.triggerType === "DEPLOY") {
    const changes = await prisma.changeEvent.findMany({
      where: { scanId, status: "NEW" },
      include: { monitoredPage: { select: { url: true } } },
      orderBy: { detectedAt: "desc" },
    });
    const highest =
      changes.length === 0
        ? null
        : changes.reduce<Severity>(
            (top, c) =>
              SEVERITY_RANK[c.severity as Severity] > SEVERITY_RANK[top]
                ? (c.severity as Severity)
                : top,
            "INFO",
          );
    // Only LOW/INFO differences: the deploy passed (see deployVerdictEmail).
    const minorOnly = highest === "LOW" || highest === "INFO";
    const lines: ChangeLine[] = changes.slice(0, 20).map((c) => ({
      severity: c.severity as Severity,
      title: c.title,
      pagePath: where(c),
    }));
    const dashboardUrl =
      changes.length > 0
        ? `${dashboardBase}/dashboard/changes?website=${website.id}`
        : `${dashboardBase}/dashboard/websites/${website.id}`;

    let ok = false;
    if (config) {
      const email = deployVerdictEmail({
        websiteName: website.name,
        websiteHost: host,
        scanTime,
        note: scan.note,
        totalChanges: changes.length,
        highestSeverity: highest,
        changes: lines,
        dashboardUrl,
      });
      const result = await sendEmail({ to: config.recipients, subject: email.subject, html: email.html, text: email.text });
      await record(website.workspaceId, website.id, scan.id, config.recipients, email.subject, result);
      logger.info("deploy verdict sent", {
        scanId,
        changes: changes.length,
        highest: highest ?? "clean",
        ok: result.ok,
        provider: result.provider,
      });
      ok = result.ok;
    }
    const releaseTag = scan.note ? ` (${scan.note})` : "";
    await fanOutToChannels(website.workspaceId, website.id, scan.id, {
      title:
        changes.length === 0
          ? `✅ Deploy verified${releaseTag} - ${host} matches its baseline`
          : minorOnly
            ? `✅ Deploy verified${releaseTag} - ${host} looks right (${changes.length} minor difference${changes.length === 1 ? "" : "s"})`
            : `Deploy check${releaseTag}: ${changes.length} change${changes.length === 1 ? "" : "s"} on ${host} - highest ${highest}`,
      lines: [
        ...lines.slice(0, 6).map((l) => `${l.severity} · ${l.title} - ${l.pagePath}`),
        ...(changes.length > 6 ? [`…and ${changes.length - 6} more`] : []),
      ],
      url: dashboardUrl,
      severity: highest ?? "INFO",
    });
    // A clean deploy is the product moment - push it too, so the person who
    // shipped gets the all-clear on their phone without opening anything.
    await fanOutToPush(
      website.workspaceId,
      website.id,
      scan.id,
      changes.length === 0 || minorOnly
        ? {
            title: `Deploy verified on ${host}`,
            body: minorOnly
              ? `${scan.note ? `${scan.note}: n` : "N"}othing important changed (${changes.length} minor difference${changes.length === 1 ? "" : "s"}).`
              : scan.note
                ? `${scan.note} matches its baseline.`
                : "Everything matches its baseline.",
            severity: "INFO",
            path: `/website/${website.id}`,
            websiteId: website.id,
            scanId: scan.id,
          }
        : pushScanAlert({
            host,
            changeCount: changes.length,
            highestSeverity: highest,
            websiteId: website.id,
            scanId: scan.id,
            ...(lines[0] ? { topChange: `${lines[0].title} - ${lines[0].pagePath}` } : {}),
          }),
    );
    return ok;
  }

  // Change summary - only NEW changes at or above the threshold.
  const minRank = SEVERITY_RANK[config?.minSeverity ?? DEFAULT_MIN_SEVERITY];
  const changes = await prisma.changeEvent.findMany({
    where: { scanId, status: "NEW" },
    include: { monitoredPage: { select: { url: true } } },
    orderBy: { detectedAt: "desc" },
  });
  const aboveThreshold = changes.filter(
    (c) => SEVERITY_RANK[c.severity as Severity] >= minRank,
  );
  // Each scan compares against the approved baseline, so an unapproved
  // change is raised again on every scan until someone acts on it. Those
  // repeats were most of what people were emailed. The dashboard still lists
  // them; the alert only goes out for conditions not already reported.
  const eligible = await withoutRepeats(website.id, scan.id, aboveThreshold);
  if (eligible.length === 0) {
    if (aboveThreshold.length > 0) {
      logger.info("scan summary skipped: only repeats", { scanId, repeats: aboveThreshold.length });
    }
    return false;
  }

  const severityRank = (s: ChangeSeverity) => SEVERITY_RANK[s as Severity];
  const highest = eligible.reduce<Severity>(
    (top, c) => (severityRank(c.severity) > SEVERITY_RANK[top] ? (c.severity as Severity) : top),
    "INFO",
  );

  const lines: ChangeLine[] = [...eligible]
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity)) // worst first: the push and the chat post show only the top
    .slice(0, 20)
    .map((c) => ({
      severity: c.severity as Severity,
      title: c.title,
      // Site-wide changes (robots.txt / sitemap) have no monitored page.
      pagePath: where(c),
    }));

  const dashboardUrl = `${dashboardBase}/dashboard/changes?website=${website.id}`;

  let ok = false;
  if (config) {
    const email = scanSummaryEmail({
      websiteName: website.name,
      websiteHost: host,
      scanTime,
      totalChanges: eligible.length,
      highestSeverity: highest,
      changes: lines,
      dashboardUrl,
      freePlanGap: await freePlanGap(website.workspaceId, website.id, scan.id, scan.createdAt),
    });
    const result = await sendEmail({ to: config.recipients, subject: email.subject, html: email.html, text: email.text });
    await record(website.workspaceId, website.id, scan.id, config.recipients, email.subject, result);
    logger.info("scan summary sent", {
      scanId,
      changes: eligible.length,
      highest,
      ok: result.ok,
      provider: result.provider,
    });
    ok = result.ok;
  }

  await fanOutToChannels(website.workspaceId, website.id, scan.id, {
    title: `${eligible.length} change${eligible.length === 1 ? "" : "s"} detected on ${host} - highest: ${highest}`,
    lines: [
      ...lines.slice(0, 6).map((l) => `${l.severity} · ${l.title} - ${l.pagePath}`),
      ...(eligible.length > 6 ? [`…and ${eligible.length - 6} more`] : []),
    ],
    url: dashboardUrl,
    severity: highest,
  });
  await fanOutToPush(
    website.workspaceId,
    website.id,
    scan.id,
    pushScanAlert({
      host,
      changeCount: eligible.length,
      highestSeverity: highest,
      websiteId: website.id,
      scanId: scan.id,
      ...(lines[0] ? { topChange: `${lines[0].title} - ${lines[0].pagePath}` } : {}),
    }),
  );
  return ok;
}

/** Where a change is: its page, "3 pages", or site-wide (robots.txt, sitemap). */
function where(c: { monitoredPage: { url: string } | null; metadata: unknown }): string {
  if (c.monitoredPage) return pagePath(c.monitoredPage.url);
  const pages = groupedPages(c.metadata).length;
  return pages > 0 ? `${pages} pages` : "Site-wide";
}

interface RepeatCandidate {
  metadata: unknown;
  monitoredPageId: string | null;
  previousSnapshotId: string | null;
  changeType: string;
  category: string;
  currentValue: string | null;
}

/** How far back a matching event still counts as "already reported". */
const REPEAT_LOOKBACK_DAYS = 30;

/**
 * Same page, same kind of change, same baseline, same new value. Visual
 * changes leave the value out: the percentage moves a little on every scan
 * even when nothing new happened.
 */
function repeatKey(c: RepeatCandidate): string {
  const value = c.category === "VISUAL" ? "" : (c.currentValue ?? "");
  return [c.monitoredPageId ?? "site", c.changeType, c.previousSnapshotId ?? "", value].join("|");
}

async function withoutRepeats<T extends RepeatCandidate>(
  websiteId: string,
  scanId: string,
  changes: T[],
): Promise<T[]> {
  if (changes.length === 0) return changes;
  try {
    const since = new Date(Date.now() - REPEAT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const earlier = await prisma.changeEvent.findMany({
      where: {
        websiteId,
        scanId: { not: scanId },
        detectedAt: { gte: since },
        changeType: { in: [...new Set(changes.map((c) => c.changeType))] },
        // It was over and is back: that is news, not a repeat.
        status: { not: "RESOLVED" },
      },
      select: {
        metadata: true,
        monitoredPageId: true,
        previousSnapshotId: true,
        changeType: true,
        category: true,
        currentValue: true,
      },
    });
    const seen = new Set(earlier.map(repeatKey));
    // A change on several pages is only stored when at least those pages are
    // new to it, and its key would not say which pages they are.
    return changes.filter((c) => groupedPages(c.metadata).length > 0 || !seen.has(repeatKey(c)));
  } catch (err) {
    // Better a repeated alert than a missed one.
    logger.warn("repeat check failed", { scanId, error: err instanceof Error ? err.message : String(err) });
    return changes;
  }
}

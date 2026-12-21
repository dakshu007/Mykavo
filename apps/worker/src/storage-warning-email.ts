/**
 * "Log in within 7 days to keep your monitoring history": the one warning an
 * inactive Free workspace gets before its stored screenshots are cleared on
 * day 60 (the clear itself is the storage cleanup, storage-audit.ts).
 *
 * Once per stretch of inactivity: "sent" is read from the email send log
 * (a SENT notification with this automation key after the last visit), so
 * nothing new is stored, and coming back then going quiet again earns a new
 * warning before a new clear.
 *
 * Optional email, like the lifecycle series: it carries an unsubscribe link
 * and nobody who opted out (or switched alerts off, or has no address) gets
 * it. For them the warning is "not deliverable" and the clear goes ahead on
 * day 60 alone (clearAllowed in @mykavo/shared). For everyone else the clear
 * waits until seven days after the warning actually went out.
 */

import {
  automationSentSince,
  inactiveFreeCandidates,
  prisma,
  workspaceClearFacts,
} from "@mykavo/database";
import { renderAutomation } from "@mykavo/email";
import {
  INACTIVE_CLEAR_DAYS,
  INACTIVE_WARN_DAYS,
  daysInactive,
  displayPersonName,
  warningDue,
} from "@mykavo/shared";
import { appBase } from "./automation-data";
import { sendAutomatedEmail } from "./automation-send";
import type { Automations } from "./automation-settings";
import { logger } from "./logger";
import { resolveEmailConfig } from "./notify";

export const INACTIVE_WARNING_KEY = "inactive_clear_warning" as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const GAP_MS = 700;
const pause = () => new Promise((resolve) => setTimeout(resolve, GAP_MS));
const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

export interface WarningRecipient {
  name: string;
  email: string;
}

/**
 * Who the warning would go to, or null when it cannot be delivered: the
 * email is switched off in Admin > Automations, the send log is missing (so
 * "sent once" could not be proven), the owner has no address, opted out of
 * optional email, or turned email alerts off for the workspace.
 */
export async function warningRecipient(workspaceId: string, a: Automations): Promise<WarningRecipient | null> {
  if (!a.ready || !a.settings[INACTIVE_WARNING_KEY].enabled) return null;
  const ws = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { owner: { select: { name: true, email: true } } },
  });
  const email = ws?.owner.email?.trim().toLowerCase();
  if (!email) return null;
  const optedOut = await prisma.emailOptOut.findUnique({ where: { email }, select: { id: true } });
  if (optedOut) return null;
  if (!(await resolveEmailConfig(workspaceId))) return null;
  return { name: displayPersonName(ws!.owner.name, email), email };
}

/** When the warning went out during this stretch of inactivity, or null. */
export function warnedSince(workspaceId: string, since: Date): Promise<Date | null> {
  return automationSentSince(prisma, workspaceId, INACTIVE_WARNING_KEY, since);
}

/** Sends the warnings that are due, up to `budget`. Returns how many went out. */
export async function sendInactiveClearWarnings(budget: number, a: Automations, now: Date = new Date()): Promise<number> {
  if (budget <= 0 || !a.ready || !a.settings[INACTIVE_WARNING_KEY].enabled) return 0;
  const candidates = await inactiveFreeCandidates(prisma, now, INACTIVE_WARN_DAYS);
  let sent = 0;
  for (const c of candidates) {
    if (sent >= budget) break;
    const days = daysInactive(c.lastActiveAt, c.createdAt, now);
    const since = c.lastActiveAt ?? c.createdAt;
    const warnedAt = await warnedSince(c.workspaceId, since);
    if (warnedAt) continue;
    const to = await warningRecipient(c.workspaceId, a);
    if (!warningDue({ days, warnedAt, deliverable: to !== null }) || !to) continue;
    // Nothing stored to clear (never baselined, or already cleared): no warning.
    const facts = await workspaceClearFacts(prisma, c.workspaceId);
    if (facts.rowsToChange === 0) continue;

    const websites = (
      await prisma.website.findMany({ where: { workspaceId: c.workspaceId }, select: { name: true }, orderBy: { createdAt: "asc" } })
    ).map((w) => w.name);
    // The clear is seven days after this email at the earliest, and never
    // before day 60.
    const clearsAt = new Date(Math.max(now.getTime() + (INACTIVE_CLEAR_DAYS - INACTIVE_WARN_DAYS) * DAY_MS, since.getTime() + INACTIVE_CLEAR_DAYS * DAY_MS));
    const result = await sendAutomatedEmail({
      workspaceId: c.workspaceId,
      to: to.email,
      key: INACTIVE_WARNING_KEY,
      unsubscribable: true,
      a,
      render: (unsubscribeUrl) =>
        renderAutomation(
          {
            key: INACTIVE_WARNING_KEY,
            data: {
              name: to.name,
              websites,
              daysInactive: days,
              clearsOn: dayFormat.format(clearsAt),
              loginUrl: `${appBase}/dashboard?from=email:${INACTIVE_WARNING_KEY}`,
              unsubscribeUrl,
            },
          },
          a.settings,
        ),
    });
    if (!result.ok) {
      logger.warn("inactive clear warning failed, stopping this run", { workspaceId: c.workspaceId, error: result.error });
      break;
    }
    logger.info("inactive clear warning sent", { workspaceId: c.workspaceId, daysInactive: days });
    sent++;
    await pause();
  }
  return sent;
}

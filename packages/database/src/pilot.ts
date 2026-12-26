/**
 * The free Pro offer in the database: approving one of the 10 spots, and
 * turning an approval into 30 days of Pro.
 *
 * An approval belongs to an email address, because people apply before they
 * have an account. Pro starts only on an account whose address is verified:
 * at approval when there is one, otherwise when the person signs up. Pro
 * itself is a workspace_trial row (source "pilot"), so the countdown, the
 * reminder email and the return to Free are the ones trials already have.
 */

import type { PrismaClient } from "@prisma/client";
import { PILOT_DAYS, PILOT_SOURCE, PILOT_SPOTS } from "@mykavo/shared";
import { isMissingTableError } from "./automations";

const DAY_MS = 24 * 60 * 60 * 1000;
/** pg advisory lock: two approvals at once must not both take the last spot. */
const PILOT_LOCK = 734_120_261;

export function normalizePilotEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** How many spots are taken. A missing table means none. */
export async function pilotApprovedCount(db: PrismaClient): Promise<number> {
  try {
    return await db.pilotApplication.count({ where: { status: "APPROVED" } });
  } catch (err) {
    if (isMissingTableError(err)) return 0;
    throw err;
  }
}

export type ApprovePilotResult = "approved" | "already" | "full" | "missing";

/** Take a spot for one application. Never goes over PILOT_SPOTS. */
export async function approvePilot(db: PrismaClient, id: string, adminUserId: string, now: Date = new Date()): Promise<ApprovePilotResult> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PILOT_LOCK})`;
    const row = await tx.pilotApplication.findUnique({ where: { id }, select: { status: true } });
    if (!row) return "missing";
    if (row.status === "APPROVED") return "already";
    if ((await tx.pilotApplication.count({ where: { status: "APPROVED" } })) >= PILOT_SPOTS) return "full";
    await tx.pilotApplication.update({
      where: { id },
      data: { status: "APPROVED", decidedAt: now, decidedByUserId: adminUserId },
    });
    return "approved";
  });
}

/**
 * Start the 30 days for an approved address on this workspace. Once only:
 * null when the address was not approved, or its 30 days already started.
 * The caller has checked that the account's email is verified.
 */
export async function grantApprovedPilot(
  db: PrismaClient,
  input: { email: string; workspaceId: string; now?: Date },
): Promise<{ endsAt: Date } | null> {
  const now = input.now ?? new Date();
  const endsAt = new Date(now.getTime() + PILOT_DAYS * DAY_MS);
  try {
    return await db.$transaction(async (tx) => {
      const taken = await tx.pilotApplication.updateMany({
        where: { email: normalizePilotEmail(input.email), status: "APPROVED", grantedAt: null },
        data: { grantedAt: now, endsAt, workspaceId: input.workspaceId },
      });
      if (taken.count === 0) return null;
      const period = {
        planId: "pro",
        startedAt: now,
        endsAt,
        source: PILOT_SOURCE,
        startedEmailAt: null,
        reminderSentAt: null,
        endedAt: null,
        endedEmailAt: null,
      };
      // An account that had the old trial has a finished row here: reuse it.
      await tx.workspaceTrial.upsert({
        where: { workspaceId: input.workspaceId },
        create: { workspaceId: input.workspaceId, ...period },
        update: period,
      });
      return { endsAt };
    });
  } catch (err) {
    if (isMissingTableError(err)) return null;
    throw err;
  }
}

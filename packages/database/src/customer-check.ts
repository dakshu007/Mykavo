/**
 * Storing "Check what customers see" results. A check is an AskProposal row
 * (kind "customer_check"), so it needs no table of its own. Starting and
 * finishing are each one transaction: a workspace runs one check at a time,
 * and a run is stored and charged exactly once or not at all.
 */

import type { AskProposal, Prisma, PrismaClient } from "@prisma/client";
import {
  CUSTOMER_CHECK_CREDITS,
  CUSTOMER_CHECK_FEATURE,
  CUSTOMER_CHECK_KIND,
  CUSTOMER_CHECK_STALE_MS,
  allUnknown,
  chargeable,
  customerCheckChargeId,
  overallVerdict,
  parseCustomerCheck,
  type CheckResult,
  type CustomerCheckPayload,
  type WatchTarget,
} from "@mykavo/shared/customer-check";

const json = (p: CustomerCheckPayload) => p as unknown as Prisma.InputJsonValue;

/** One AI credit is one US cent (CREDIT_MICRO_USD in apps/web/src/lib/ask/limits.ts). */
const CREDIT_MICRO_USD = 10_000;

type NewCheck = {
  workspaceId: string;
  conversationId: string | null;
  title: string;
  summary: string;
  payload: Pick<CustomerCheckPayload, "websiteId" | "host" | "url" | "checks">;
};

export type StartedCheck =
  | { ok: true; row: AskProposal; run: number }
  | { ok: false; reason: "busy"; runningId: string }
  | { ok: false; reason: "gone" };

/**
 * Create a check, or start the next run of an existing one. Refused while
 * another check of the workspace is still running.
 */
export async function startCustomerCheck(
  db: PrismaClient,
  input: NewCheck | { workspaceId: string; checkId: string },
  now: Date = new Date(),
): Promise<StartedCheck> {
  return db.$transaction(async (tx) => {
    // Two clicks, two tabs or two tool calls at once: the second one waits here, then sees the first.
    await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${`customer_check:${input.workspaceId}`}))`;
    const running = await tx.askProposal.findMany({
      where: { workspaceId: input.workspaceId, kind: CUSTOMER_CHECK_KIND, status: "checking" },
      select: { id: true, payload: true },
    });
    const busy = running.find((r) => !isStale(r.payload, now));
    if (busy) return { ok: false, reason: "busy", runningId: busy.id };

    const startedAt = now.toISOString();
    if ("payload" in input) {
      const row = await tx.askProposal.create({
        data: {
          workspaceId: input.workspaceId,
          conversationId: input.conversationId,
          kind: CUSTOMER_CHECK_KIND,
          title: input.title,
          summary: input.summary,
          status: "checking",
          payload: json({ ...input.payload, run: 1, startedAt }),
        },
      });
      return { ok: true, row, run: 1 };
    }
    const row = await tx.askProposal.findFirst({
      where: { id: input.checkId, workspaceId: input.workspaceId, kind: CUSTOMER_CHECK_KIND },
    });
    const old = row && parseCustomerCheck(row.payload);
    if (!row || !old) return { ok: false, reason: "gone" };
    const run = old.run + 1;
    const { websiteId, host, url, checks, watching } = old;
    const next = await tx.askProposal.update({
      where: { id: row.id },
      data: {
        status: "checking",
        payload: json({ websiteId, host, url, checks, ...(watching ? { watching } : {}), run, startedAt }),
      },
    });
    return { ok: true, row: next, run };
  });
}

function isStale(payload: unknown, now: Date): boolean {
  const p = parseCustomerCheck(payload);
  return !p || now.getTime() - new Date(p.startedAt).getTime() > CUSTOMER_CHECK_STALE_MS;
}

export interface FinishedRun {
  results: CheckResult[];
  finalUrl: string | null;
  screenshotKey: string | null;
  watch: WatchTarget[];
}

/**
 * Store one run's result and charge its credits, in the same transaction.
 * Returns the credits charged, or null when this run is not the one the row
 * is waiting for (it already finished, or a newer run started).
 */
export async function finishCustomerCheck(
  db: PrismaClient,
  id: string,
  run: number,
  done: FinishedRun,
  plan: string | null,
  now: Date = new Date(),
): Promise<number | null> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`select id from ask_proposal where id = ${id} for update`;
    const row = await tx.askProposal.findUnique({ where: { id } });
    const p = row && parseCustomerCheck(row.payload);
    if (!row || !p || row.status !== "checking" || p.run !== run) return null;
    const credits = chargeable(done.results) ? CUSTOMER_CHECK_CREDITS : 0;
    await tx.askProposal.update({
      where: { id },
      data: {
        status: "checked",
        payload: json({
          ...p,
          results: done.results,
          overall: overallVerdict(done.results),
          checkedAt: now.toISOString(),
          ...(done.finalUrl ? { finalUrl: done.finalUrl } : {}),
          screenshotKey: done.screenshotKey,
          credits,
          watch: done.watch,
        }),
      },
    });
    if (credits > 0) {
      // The id is the run's own, so a run can never be charged twice.
      await tx.aiUsage.createMany({
        data: [
          {
            id: customerCheckChargeId(id, run),
            feature: CUSTOMER_CHECK_FEATURE,
            outcome: "ok",
            workspaceId: row.workspaceId,
            websiteId: p.websiteId,
            model: "browser",
            inputTokens: 0,
            outputTokens: 0,
            costMicroUsd: credits * CREDIT_MICRO_USD,
            plan,
          },
        ],
        skipDuplicates: true,
      });
    }
    return credits;
  });
}

/** End a run that will never report back (the worker restarted) as "Could not check". Free of charge. */
export async function expireCustomerCheck(
  db: PrismaClient,
  row: Pick<AskProposal, "id" | "payload" | "status">,
  now: Date = new Date(),
): Promise<boolean> {
  const p = parseCustomerCheck(row.payload);
  if (row.status !== "checking" || !p || !isStale(row.payload, now)) return false;
  const results = allUnknown(p.checks, "The check took too long and was stopped. Please try again.");
  const done = { results, finalUrl: null, screenshotKey: null, watch: [] };
  return (await finishCustomerCheck(db, row.id, p.run, done, null, now)) !== null;
}

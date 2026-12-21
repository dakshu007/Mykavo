/**
 * Central scheduler sweep (spec §40). Runs on a pg-boss cron (no per-website
 * cron jobs). Finds ACTIVE websites whose nextScanAt has passed, claims each
 * with a guarded update (DB-level lock against concurrent sweeps), and
 * enqueues a SCHEDULED scan. Idempotent and safe to run frequently.
 *
 * A website back from an inactive spell whose screenshots were cleared
 * (REBASELINE in auto-pause.ts) gets a BASELINE scan instead, which retakes
 * the baseline it lost; scan-website.ts clears the request once it lands.
 */

import type { PgBoss } from "pg-boss";
import { prisma, failStuckScans, needsRebaseline } from "@mykavo/database";
import { SCAN_WEBSITE_QUEUE, computeNextScanAt, type ScanFrequency } from "@mykavo/shared";
import { logger } from "./logger";
import { planScanFrequency } from "./plan-sweep";

const MAX_PER_SWEEP = 50;

export async function runSchedulerSweep(boss: PgBoss): Promise<number> {
  const now = new Date();

  // Recovery first (spec §40: recover safely from failures): scans stuck in
  // QUEUED/RUNNING - e.g. after a worker outage outlived the job's retries -
  // otherwise pin "scan in progress" in the dashboard, 409 the manual-scan
  // API, and make the no-double-scan guard below skip the website forever.
  try {
    const recovered = await failStuckScans(prisma, { queueName: SCAN_WEBSITE_QUEUE, now });
    for (const scan of recovered) {
      logger.warn("stuck scan failed by recovery sweep", { ...scan });
    }
  } catch (err) {
    logger.error("stuck-scan recovery failed", {}, err);
  }

  // Same recovery for site audits: a QUEUED/RUNNING audit older than 45 min
  // is dead (job lifetime is ~35 min worst case) - fail it so the dashboard
  // card and the run button unstick. A zombie job firing later is a no-op
  // (runSiteAuditJob skips finished audits).
  try {
    const cutoff = new Date(now.getTime() - 45 * 60 * 1000);
    const stuckAudits = await prisma.siteAudit.updateMany({
      where: { status: { in: ["QUEUED", "RUNNING"] }, createdAt: { lt: cutoff } },
      data: {
        status: "FAILED",
        completedAt: now,
        errorMessage: "The audit worker was unavailable. Run the audit again.",
      },
    });
    if (stuckAudits.count > 0)
      logger.warn("stuck site audits failed by recovery sweep", { count: stuckAudits.count });
  } catch (err) {
    logger.error("stuck-audit recovery failed", {}, err);
  }

  // ERROR websites are retried too (see computeRetryAfterFailure): a site
  // whose last scan failed stays on the schedule, at most a day apart.
  const due = await prisma.website.findMany({
    where: {
      status: { in: ["ACTIVE", "ERROR"] },
      nextScanAt: { lte: now },
      monitoredPages: { some: { enabled: true } },
    },
    select: { id: true, scanFrequency: true, workspaceId: true },
    take: MAX_PER_SWEEP,
    orderBy: { nextScanAt: "asc" },
  });

  let enqueued = 0;
  // The plan decides the frequency (Free weekly, paid and trials daily).
  const frequencies = new Map<string, ScanFrequency>();
  for (const website of due) {
    let frequency = frequencies.get(website.workspaceId);
    if (!frequency) {
      frequency = await planScanFrequency(website.workspaceId).catch(() => website.scanFrequency as ScanFrequency);
      frequencies.set(website.workspaceId, frequency);
    }
    const next = computeNextScanAt(frequency, now);

    // Claim: only proceed if THIS update advances nextScanAt. Under READ
    // COMMITTED a concurrent sweep re-reads the row post-commit and its guard
    // (nextScanAt <= now) no longer matches, so exactly one sweep claims it.
    const claim = await prisma.website.updateMany({
      where: { id: website.id, status: { in: ["ACTIVE", "ERROR"] }, nextScanAt: { lte: now } },
      data: { nextScanAt: next },
    });
    if (claim.count !== 1) continue;

    // Never double-scan: skip if a scan is already queued or running.
    const active = await prisma.scan.findFirst({
      where: { websiteId: website.id, status: { in: ["QUEUED", "RUNNING"] } },
      select: { id: true },
    });
    if (active) continue;

    const rebaseline = await needsRebaseline(prisma, website.id).catch(() => false);
    const scan = await prisma.scan.create({
      data: { websiteId: website.id, triggerType: rebaseline ? "BASELINE" : "SCHEDULED", status: "QUEUED" },
    });
    await boss.send(SCAN_WEBSITE_QUEUE, { scanId: scan.id });
    enqueued++;
    logger.info("scheduled scan enqueued", {
      rebaseline,
      websiteId: website.id,
      workspaceId: website.workspaceId,
      scanId: scan.id,
      nextScanAt: next.toISOString(),
    });
  }

  if (enqueued > 0 || due.length > 0) {
    logger.info("scheduler sweep completed", { due: due.length, enqueued });
  }
  return enqueued;
}

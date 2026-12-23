/**
 * CUSTOMER_CHECK job: one run of "Check what customers see". Opens the page
 * in the shared browser pool, lets the fixed rules decide, and stores the
 * result with its credits. Whatever goes wrong here ends as "Could not
 * check", never as a pass or a fail, and is not charged.
 */

import { finishCustomerCheck, getWorkspaceEntitlement, prisma, type FinishedRun } from "@mykavo/database";
import { getDefaultStorage, runCustomerCheck, type BrowserPool } from "@mykavo/scanner";
import { isSameSite, parseSelectorList, screenshotPrefix, type CustomerCheckJob } from "@mykavo/shared";
import {
  CUSTOMER_CHECK_KIND,
  allUnknown,
  includesCustomerChecks,
  parseCustomerCheck,
} from "@mykavo/shared/customer-check";
import { logger } from "./logger";

export async function runCustomerCheckJob(job: CustomerCheckJob, pool: Pick<BrowserPool, "withBrowser">): Promise<void> {
  const row = await prisma.askProposal.findUnique({ where: { id: job.checkId } });
  const check = row && row.kind === CUSTOMER_CHECK_KIND ? parseCustomerCheck(row.payload) : null;
  if (!row || !check || row.status !== "checking" || check.run !== job.run) return;

  const nothing = (reason: string): FinishedRun => ({
    results: allUnknown(check.checks, reason),
    finalUrl: null,
    screenshotKey: null,
    watch: [],
  });
  // Checked again here: the website or the plan may have changed while the job waited.
  const [website, entitlement] = await Promise.all([
    prisma.website.findFirst({ where: { id: check.websiteId, workspaceId: row.workspaceId }, select: { url: true, ignoredSelectors: true } }),
    getWorkspaceEntitlement(prisma, row.workspaceId),
  ]);
  const planId = entitlement?.planId ?? "free";
  const startedAt = Date.now();

  let done: FinishedRun;
  if (!website || !isSameSite(new URL(check.url), new URL(website.url))) {
    done = nothing("This website is no longer in your workspace.");
  } else if (!includesCustomerChecks(planId)) {
    done = nothing("Checking what customers see is part of the Pro and Agency plans.");
  } else {
    try {
      done = await pool.withBrowser((browser) =>
        runCustomerCheck(browser, { url: check.url, siteUrl: website.url, checks: check.checks }, getDefaultStorage(), {
          screenshotPrefix: screenshotPrefix(row.workspaceId),
          ignoredSelectors: parseSelectorList(website.ignoredSelectors),
        }),
      );
    } catch (err) {
      logger.error("customer check failed", {
        checkId: row.id,
        workspaceId: row.workspaceId,
        websiteId: check.websiteId,
        error: err instanceof Error ? err.message : String(err),
      });
      done = nothing("Something went wrong on our side. Please try again.");
    }
  }
  const credits = await finishCustomerCheck(prisma, row.id, job.run, done, planId);
  logger.info("customer check finished", {
    checkId: row.id,
    workspaceId: row.workspaceId,
    websiteId: check.websiteId,
    run: job.run,
    verdicts: done.results.map((r) => r.verdict).join(","),
    credits,
    durationMs: Date.now() - startedAt,
  });
}

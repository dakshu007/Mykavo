/**
 * SCAN_WEBSITE job (spec §41): loads the scan's monitored pages, scans each
 * through the browser pool, persists snapshots, and rolls up the scan
 * status. Idempotent - pages that already have a snapshot for this scan
 * are skipped, so a retried job resumes where it stopped.
 */

import { baselineFinished, baselineStarted, changesDetected } from "./funnel-events";
import {
  prisma,
  clearRebaseline,
  createInitialBaselinesForScan,
  getWorkspaceEntitlement,
  type Prisma,
} from "@mykavo/database";
import {
  BrowserPool,
  ScanPageError,
  TagRecheckBudget,
  getDefaultStorage,
  scanPage,
  type ArtifactStorage,
} from "@mykavo/scanner";
import {
  computeNextScanAt,
  computeRetryAfterFailure,
  includesConversionMonitoring,
  pageLimitFor,
  parseSelectorList,
  resolveScanOutcome,
  scanHistoryKey,
  screenshotPrefix,
  type StageFailure,
  withDefaultAdMasks,
} from "@mykavo/shared";
import { logger } from "./logger";
import { saveSnapshotText } from "./text-store";
import { writeScanHistory } from "./scan-history-store";
import { expectedTagsLoader } from "./expected-tags";
import { planScanFrequency } from "./plan-sweep";
import { runComparisonForScan } from "./compare-scan";
import { captureSiteMeta } from "./site-meta";
import { checkLinksForScan } from "./check-links";
import { notifyForScan } from "./notify";

const PAGE_CONCURRENCY = 3;
/** A second look at a script that went missing comes this soon, not a day or a week later. */
const SECOND_LOOK_MS = 60 * 60_000;

export async function runScanWebsiteJob(
  scanId: string,
  pool: BrowserPool,
  storage: ArtifactStorage = getDefaultStorage(),
): Promise<void> {
  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    include: {
      website: {
        include: {
          monitoredPages: {
            where: { enabled: true },
            orderBy: { createdAt: "asc" },
            // Conversion elements to observe on each page (Phase 9).
            include: { monitoredElements: { where: { enabled: true } } },
          },
        },
      },
    },
  });

  if (!scan) {
    logger.warn("scan not found - dropping job", { scanId });
    return;
  }
  if (scan.status === "COMPLETED" || scan.status === "PARTIAL" || scan.status === "FAILED") {
    logger.info("scan already finished - skipping", { scanId, status: scan.status });
    return;
  }

  const { website } = scan;
  const log = {
    scanId,
    websiteId: website.id,
    workspaceId: website.workspaceId,
  };
  const enabledPages = website.monitoredPages;

  // Stabilization settings (spec §25/§36): website-level ignored selectors
  // and screenshot masks apply to every page scan. The Json? columns are
  // parsed defensively - anything that isn't a clean selector array degrades
  // to no selectors rather than failing the scan.
  const ignoredSelectors = parseSelectorList(website.ignoredSelectors);
  // Ad slots are masked whether or not anybody configured them: an ad network
  // serves a different creative every load, so an unmasked slot makes a site
  // differ on every scan forever. See packages/shared/src/ad-selectors.ts.
  const screenshotMasks = withDefaultAdMasks(parseSelectorList(website.screenshotMasks));

  // Conversion element monitoring is paid-only (spec §37). Gate here so a
  // downgraded workspace's configured elements simply stop being checked.
  const entitlement = await getWorkspaceEntitlement(prisma, website.workspaceId);
  const conversionEnabled = includesConversionMonitoring(entitlement?.planId ?? "free");
  // The plan's pages per website, oldest first. Adding pages is limited when
  // they are added; this keeps the limit after a move to a smaller plan
  // (Pro -> Starter) without deleting the pages over it.
  const pages = enabledPages.slice(0, pageLimitFor(entitlement));

  await prisma.scan.update({
    where: { id: scanId },
    data: {
      status: "RUNNING",
      startedAt: scan.startedAt ?? new Date(),
      pagesRequested: pages.length,
    },
  });
  if (scan.triggerType === "BASELINE") {
    // A website paused meanwhile (by its owner, or at a trial's end) stays
    // paused: the baseline is still recorded, and stillPaused below keeps it
    // PAUSED, so a Free workspace cannot baseline its way past the limit.
    await prisma.website.updateMany({
      where: { id: website.id, status: { not: "PAUSED" } },
      data: { status: "BASELINING" },
    });
    await baselineStarted({
      workspaceId: website.workspaceId,
      websiteId: website.id,
      pages: pages.length,
      scanCreatedAt: scan.createdAt,
    });
  }
  logger.info("scan started", { ...log, pages: pages.length });

  // Skip pages already snapshotted by a previous attempt of this job.
  const existing = await prisma.pageSnapshot.findMany({
    where: { scanId },
    select: { monitoredPageId: true },
  });
  const done = new Set(existing.map((s) => s.monitoredPageId));
  const pending = pages.filter((p) => !done.has(p.id));

  let scanned = existing.length;
  let failed = 0;

  // Analytics tags each page should have, so a missing one is looked for a
  // little longer. A baseline scan has nothing to miss.
  const expectedTags =
    scan.triggerType === "BASELINE"
      ? async () => []
      : await expectedTagsLoader({ scanId, websiteId: website.id, workspaceId: website.workspaceId, storage });
  const tagBudget = new TagRecheckBudget();

  async function scanOne(page: (typeof pages)[number]): Promise<void> {
    const artifactPrefix = `ws/${website.workspaceId}/scan/${scanId}/${page.id}`;
    const elementInputs = conversionEnabled
      ? page.monitoredElements.map((e) => ({
          id: e.id,
          name: e.name,
          selector: e.selector,
          importance: e.importance,
          expectedExistence: e.expectedExistence,
          expectedVisibility: e.expectedVisibility,
          expectedText: e.expectedText,
          expectedHref: e.expectedHref,
        }))
      : [];
    try {
      const tags = await expectedTags(page.id);
      const result = await pool.withBrowser((browser) =>
        scanPage(browser, page.url, storage, {
          artifactPrefix,
          // Content-addressed screenshots: an unchanged page is stored once
          // and referenced by every later snapshot instead of re-uploaded.
          screenshotPrefix: screenshotPrefix(website.workspaceId),
          elements: elementInputs,
          ignoredSelectors,
          screenshotMasks,
          expectedTags: tagBudget.worthChecking(tags),
        }),
      );
      tagBudget.record(result.tagRecheck);
      // Links and scripts go to object storage as one file (no database
      // egress to read them back). If the upload fails they fall back to
      // PageLink/PageScript rows, so a storage hiccup never loses a scan.
      const history = {
        links: result.links.map((l) => ({
          url: l.url.slice(0, 2048),
          normalizedUrl: l.normalizedUrl.slice(0, 2048),
          linkType: l.linkType,
          statusCode: null,
        })),
        scripts: result.scripts.map((s) => ({
          src: s.src.slice(0, 2048),
          domain: s.domain,
          isThirdParty: s.isThirdParty,
        })),
      };
      let historyStored = false;
      try {
        await writeScanHistory(
          storage,
          scanHistoryKey({ workspaceId: website.workspaceId, scanId, monitoredPageId: page.id }),
          history,
        );
        historyStored = true;
      } catch (err) {
        logger.warn("scan history upload failed - storing links and scripts in the database", {
          ...log,
          monitoredPageId: page.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      const savedSnapshot = await prisma.pageSnapshot.create({
        select: { id: true },
        data: {
          scanId,
          monitoredPageId: page.id,
          websiteId: website.id,
          url: result.url,
          finalUrl: result.finalUrl,
          httpStatus: result.httpStatus,
          responseTimeMs: result.responseTimeMs,
          htmlHash: result.htmlHash,
          domHash: result.domHash,
          textHash: result.textHash,
          screenshotStorageKey: result.screenshotStorageKey,
          screenshotHash: result.screenshotHash,
          title: result.title,
          metaDescription: result.metaDescription,
          canonicalUrl: result.canonicalUrl,
          robotsMeta: result.robotsMeta,
          h1Values: result.h1Values,
          structuredDataHash: result.structuredDataHash,
          signInScreen: result.signInScreen,
          pageWeightBytes: result.pageWeightBytes,
          requestCount: result.requestCount,
          // Stored only when the page is on a platform we can read, so a
          // non-WordPress snapshot keeps a NULL rather than a row full of
          // zeroes that later reads would have to interpret.
          platformFingerprint:
            result.platformFingerprint.platform === null
              ? undefined
              : (result.platformFingerprint as unknown as Prisma.InputJsonValue),
          technologies:
            result.technologies.length === 0
              ? undefined
              : (result.technologies as unknown as Prisma.InputJsonValue),
          ...(historyStored
            ? { linkCount: history.links.length, scriptCount: history.scripts.length }
            : {
                links: {
                  create: history.links.map(({ statusCode: _unchecked, ...l }) => l),
                },
                scripts: { create: history.scripts },
              }),
          monitoredElementResults: {
            create: result.elements.map((e) => ({
              monitoredElementId: e.id,
              name: e.name,
              selector: e.selector.slice(0, 1000),
              importance: e.importance,
              expectedExistence: e.expectedExistence,
              expectedVisibility: e.expectedVisibility,
              expectedText: e.expectedText,
              expectedHref: e.expectedHref ? e.expectedHref.slice(0, 2048) : null,
              exists: e.exists,
              visible: e.visible,
              text: e.text ? e.text.slice(0, 1000) : null,
              href: e.href ? e.href.slice(0, 2048) : null,
            })),
          },
        },
      });
      // Line-by-line text on the worker's disk, for "exact text changes".
      // Never fails the scan: without it a text change is still reported,
      // just without the lines.
      await saveSnapshotText(savedSnapshot.id, result.visibleLines);
      scanned++;
      logger.info("page scanned", {
        ...log,
        monitoredPageId: page.id,
        httpStatus: result.httpStatus,
        weightKb: Math.round(result.pageWeightBytes / 1024),
        ...(result.tagRecheck
          ? { tagsFoundLate: result.tagRecheck.found.join(", "), tagsMissing: result.tagRecheck.missing.join(", ") }
          : {}),
      });
    } catch (err) {
      failed++;
      const code = err instanceof ScanPageError ? err.code : "SCAN_FAILED";
      const message =
        err instanceof Error ? err.message.slice(0, 500) : "Unknown scan failure";
      // Persist a failed snapshot so partial results stay visible (spec §35).
      await prisma.pageSnapshot
        .create({
          data: {
            scanId,
            monitoredPageId: page.id,
            websiteId: website.id,
            url: page.url,
            errorCode: code,
            errorMessage: message,
          },
        })
        .catch(() => {});
      logger.error("page scan failed", { ...log, monitoredPageId: page.id, code }, err);
    }
  }

  // Bounded page concurrency within the job (pool also caps globally).
  const queue = [...pending];
  const runners = Array.from({ length: Math.min(PAGE_CONCURRENCY, queue.length) }, async () => {
    for (;;) {
      const page = queue.shift();
      if (!page) return;
      await scanOne(page);
    }
  });
  await Promise.all(runners);

  // Counts land immediately so the dashboard shows real progress, but the
  // TERMINAL status is deliberately withheld until the verdict stages below
  // have run. A scan stored as COMPLETED the moment its pages were captured
  // was reporting success for work it had not done yet - and if the process
  // died mid-comparison, that COMPLETED row permanently blocked the retry.
  // Left as RUNNING it stays retryable, and the stuck-scan sweep reclaims it.
  await prisma.scan.update({
    where: { id: scanId },
    data: { pagesScanned: scanned, pagesFailed: failed },
  });

  const stageFailures: StageFailure[] = [];
  let lookAgainSoon = false;

  if (scanned > 0) {
    // Site-level SEO capture (robots.txt + sitemap) - once per scan, before
    // comparison reads it. Degrades the scan; never fails it.
    try {
      await captureSiteMeta({ scanId, websiteId: website.id, websiteUrl: website.url });
    } catch (err) {
      stageFailures.push({ stage: "SITE_META", code: "SITE_META_FAILED" });
      logger.error("site meta capture failed", log, err);
    }

    // Internal link status check (spec §20) - records PageLink.statusCode so
    // comparison can report newly broken links.
    try {
      await checkLinksForScan(scanId);
    } catch (err) {
      stageFailures.push({ stage: "LINK_CHECK", code: "LINK_CHECK_FAILED" });
      logger.error("link check failed", log, err);
    }
  }

  if (scan.triggerType === "BASELINE" && scanned > 0) {
    // The first successful scan establishes baselines (spec §14): every
    // successfully-scanned page without an existing baseline gets version 1.
    // If this fails the website has no reference state, so every later scan
    // would find nothing to compare and report a clean bill of health.
    try {
      const baselines = await createInitialBaselinesForScan(prisma, scanId);
      logger.info("baselines created", { ...log, baselines });
      // Back from inactivity with cleared screenshots: the fresh baseline
      // this scan was for is taken (see auto-pause.ts REBASELINE).
      await clearRebaseline(prisma, website.id).catch((err) =>
        logger.warn("rebaseline request not cleared", { ...log, error: err instanceof Error ? err.message : String(err) }),
      );
    } catch (err) {
      stageFailures.push({ stage: "BASELINE", code: "BASELINE_FAILED" });
      logger.error("baseline creation failed", log, err);
    }
  } else if (scanned > 0) {
    // SCHEDULED / MANUAL scans compare against the approved baseline and
    // create change events (spec §24).
    try {
      const result = await runComparisonForScan(scanId);
      lookAgainSoon = result.lookAgainSoon;
      logger.info("changes detected", { ...log, ...result });
      if (result.changes > 0) {
        await changesDetected({ workspaceId: website.workspaceId, scanId });
      }
      if (result.pagesFailed > 0) {
        stageFailures.push({
          stage: "COMPARISON",
          code: result.pagesCompared === 0 ? "COMPARISON_FAILED" : "COMPARISON_INCOMPLETE",
        });
      }
    } catch (err) {
      stageFailures.push({ stage: "COMPARISON", code: "COMPARISON_FAILED" });
      logger.error("comparison failed", log, err);
    }
    // Pages added after the first baseline (dashboard, WordPress plugin) have
    // nothing to compare against yet. Their first good snapshot becomes
    // version 1 so the next scan compares them. Pages that already have a
    // baseline are untouched.
    try {
      const baselines = await createInitialBaselinesForScan(prisma, scanId);
      if (baselines > 0) logger.info("baselines created for new pages", { ...log, baselines });
    } catch (err) {
      logger.error("baseline creation for new pages failed", log, err);
    }
  }

  const outcome = resolveScanOutcome({
    pagesScanned: scanned,
    pagesFailed: failed,
    failures: stageFailures,
  });
  const finishedAt = new Date();
  await prisma.scan.update({
    where: { id: scanId },
    data: {
      status: outcome.status,
      completedAt: finishedAt,
      errorCode: outcome.errorCode,
      errorMessage: outcome.errorMessage,
    },
  });

  const nowActive = outcome.status !== "FAILED";
  // The plan decides how often (Free weekly, paid and trials daily), not the
  // stored column, which only mirrors it for display (plan-sweep.ts).
  const frequency = await planScanFrequency(website.workspaceId);
  // A website paused while this scan ran (or scanned by hand while paused)
  // stays paused: a finished scan must not quietly restart monitoring.
  const current = await prisma.website.findUnique({ where: { id: website.id }, select: { status: true } });
  const stillPaused = current?.status === "PAUSED";
  await prisma.website.update({
    where: { id: website.id },
    data: {
      lastScanAt: finishedAt,
      scanFrequency: frequency,
      // A finished scan (even partial) puts the website into ACTIVE monitoring
      // and re-arms recurring scans (spec §40). A failed one marks the site
      // ERROR but keeps trying at least daily: monitoring must never stop
      // silently because a site was down, or blocking, for one night.
      status: stillPaused ? "PAUSED" : nowActive ? "ACTIVE" : "ERROR",
      nextScanAt: nowActive
        ? lookAgainSoon
          ? new Date(finishedAt.getTime() + SECOND_LOOK_MS)
          : computeNextScanAt(frequency, finishedAt)
        : computeRetryAfterFailure(frequency, finishedAt),
    },
  });

  if (scan.triggerType === "BASELINE" && nowActive && scanned > 0) {
    await baselineFinished({
      workspaceId: website.workspaceId,
      websiteId: website.id,
      websiteCreatedAt: website.createdAt,
      pagesScanned: scanned,
      finishedAt,
      monitoringOn: !stillPaused,
      scanFrequency: frequency,
    });
  }

  // Notify - grouped summary for change-bearing scans, alert for failures
  // (spec §27). Baseline scans never notify (they create no change events),
  // but a baseline that failed to save still has to be told, because nothing
  // downstream will ever surface it.
  if (scan.triggerType !== "BASELINE" || outcome.verdictMissing) {
    try {
      await notifyForScan(scanId);
    } catch (err) {
      logger.error("notification failed", log, err);
    }
  }

  logger.info("scan finished", {
    ...log,
    status: outcome.status,
    scanned,
    failed,
    errorCode: outcome.errorCode,
  });
}

/**
 * Compare a completed scan against each page's approved baseline and persist
 * ChangeEvents (spec §24). Runs for SCHEDULED/MANUAL scans only - a BASELINE
 * scan establishes the baseline and must not create change events (spec §14).
 *
 * Idempotent: re-running deletes this scan's existing change events first, so
 * a retried job produces exactly one set.
 */

import {
  prisma,
  setSnapshotAsBaseline,
  type ChangeSeverity,
  type ChangeCategory as ChangeCategoryEnum,
} from "@mykavo/database";
import {
  applyLearning,
  compareBrokenLinks,
  compareMenuLinks,
  comparePlatform,
  compareSnapshots,
  compareScreenshots,
  describeTextDiff,
  diffTextLines,
  compareSiteMeta,
  dropEchoes,
  highestSeverity,
  changeConditionKey,
  isBotChallengeTitle,
  isBrokenLinkStatus,
  isLoginUrl,
  bothSignInScreens,
  isPageRedesign,
  isKnown,
  isOver,
  KNOWN_CHANGE_STATUSES,
  learnFrom,
  scoreChange,
  selectAlerts,
  siteMetaRecovered,
  siteRedesignSignal,
  type AlertChange,
  type ComparableSnapshot,
  type LinkObservation,
  type PageAlerts,
  type PageLinkObservations,
  type ScoredChange,
  type Severity,
  type ChangeCategory,
  type SiteMetaComparable,
} from "@mykavo/comparison-engine";
import {
  diffKey,
  identifyScriptService,
  isVitalScriptService,
  normalizeUrl,
  parseFingerprint,
  probeLinkStatus,
} from "@mykavo/shared";
import { compressDiffPng, getDefaultStorage, type ArtifactStorage } from "@mykavo/scanner";
import { loadAlertHistory, type AlertHistory, type OpenEvent } from "./alert-history";
import { loadSnapshotHistory } from "./scan-history-store";
import { logger } from "./logger";
import { loadSnapshotText, saveSnapshotText } from "./text-store";

// `satisfies` makes this exhaustive: adding a category to the severity engine
// without mapping it here is a compile error, not a runtime crash mid-scan.
const CATEGORY_TO_ENUM = {
  AVAILABILITY: "AVAILABILITY",
  VISUAL: "VISUAL",
  SEO: "SEO",
  CONTENT: "CONTENT",
  LINKS: "LINKS",
  SCRIPT: "SCRIPT",
  PERFORMANCE: "PERFORMANCE",
  CONVERSION: "CONVERSION",
  PLATFORM: "PLATFORM",
} as const satisfies Record<ChangeCategory, ChangeCategoryEnum>;

interface SnapshotRow {
  id: string;
  createdAt: Date;
  scanId: string;
  monitoredPageId: string;
  linkCount: number | null;
  url: string;
  httpStatus: number | null;
  finalUrl: string | null;
  domHash: string | null;
  textHash: string | null;
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  h1Values: unknown;
  pageWeightBytes: number | null;
  requestCount: number | null;
  signInScreen: boolean | null;
  responseTimeMs: number | null;
  screenshotStorageKey: string | null;
  platformFingerprint: unknown;
  errorCode: string | null;
}

/** The columns SnapshotRow needs. */
const SNAPSHOT_SELECT = {
  id: true,
  createdAt: true,
  scanId: true,
  monitoredPageId: true,
  linkCount: true,
  url: true,
  httpStatus: true,
  finalUrl: true,
  domHash: true,
  textHash: true,
  title: true,
  metaDescription: true,
  canonicalUrl: true,
  robotsMeta: true,
  h1Values: true,
  pageWeightBytes: true,
  requestCount: true,
  signInScreen: true,
  platformFingerprint: true,
  responseTimeMs: true,
  screenshotStorageKey: true,
  errorCode: true,
} as const;

/**
 * Changes that are often a one-scan blip rather than a real change: a
 * tracking script that loads late (consent banners, tag managers), a plugin
 * whose files were not read once, a single slow answer. Production: "Meta
 * Pixel removed" HIGH emails for scripts that were back on the next scan.
 * These are raised only when the previous scan of the page saw them too.
 */
const NEEDS_CONFIRMATION: ReadonlySet<string> = new Set([
  "script_removed",
  "platform_components_removed",
  "response_time_increased",
]);

/** On bigger websites a whole extra scan costs more than waiting for the next one. */
const SECOND_LOOK_MAX_PAGES = 50;

/** The same change, as far as confirmation goes: type and what was there before. */
function confirmationKey(change: ScoredChange): string {
  return `${change.changeType}|${change.previousValue ?? ""}`;
}

/**
 * A page that answered with an error: ask it again now, some seconds after
 * the browser did. "gone": it works after all (a restart, a deploy in
 * progress). "confirmed": still broken. "unclear": no answer to go by.
 */
async function recheckPage(url: string): Promise<"confirmed" | "gone" | "unclear"> {
  const { status } = await probeLinkStatus(url, { getOnly: true });
  if (status === null) return "unclear";
  return status === 0 || status >= 400 ? "confirmed" : "gone";
}

/**
 * "Page content changed" with the actual words: lines removed and added
 * since the baseline, from the text the scanner left on the worker's disk
 * (text-store.ts). Goes on the event's metadata and description only -
 * previousValue/currentValue stay empty so the condition key, and with it
 * duplicate suppression, behaves exactly as before.
 */
async function addTextDiff(
  change: ScoredChange & { metadata?: Record<string, unknown> },
  baselineSnapshotId: string,
  currentSnapshotId: string,
): Promise<void> {
  const before = await loadSnapshotText(baselineSnapshotId);
  const after = before ? await loadSnapshotText(currentSnapshotId) : null;
  if (!before || !after) return;
  const textDiff = diffTextLines(before, after);
  change.description = describeTextDiff(textDiff);
  change.metadata = { ...change.metadata, textDiff };
}

async function adoptBaselineText(baselineSnapshotId: string, currentSnapshotId: string): Promise<void> {
  if (await loadSnapshotText(baselineSnapshotId)) return;
  const lines = await loadSnapshotText(currentSnapshotId);
  if (lines) await saveSnapshotText(baselineSnapshotId, lines);
}

/** Where a comparison reads snapshot links and scripts from (see scan-history-store). */
interface HistorySource {
  storage: ArtifactStorage;
  workspaceId: string;
}

async function toComparable(
  snapshot: SnapshotRow,
  source: HistorySource,
): Promise<{ comparable: ComparableSnapshot; links: LinkObservation[] }> {
  const [history, elements] = await Promise.all([
    loadSnapshotHistory(source.storage, source.workspaceId, snapshot),
    // Conversion-element observations (Phase 9). Orphaned results (config
    // deleted) are dropped - they can't be matched against the baseline.
    prisma.monitoredElementResult.findMany({
      where: { pageSnapshotId: snapshot.id, monitoredElementId: { not: null } },
      select: {
        monitoredElementId: true,
        name: true,
        importance: true,
        expectedExistence: true,
        expectedVisibility: true,
        expectedText: true,
        expectedHref: true,
        exists: true,
        visible: true,
        text: true,
        href: true,
      },
    }),
  ]);

  const links: LinkObservation[] = history.links.map((l) => ({
    normalizedUrl: l.normalizedUrl,
    linkType: l.linkType,
    statusCode: l.statusCode,
  }));
  const comparable: ComparableSnapshot = {
    httpStatus: snapshot.httpStatus,
    finalUrl: snapshot.finalUrl,
    redirectCount: 0, // redirect chain isn't persisted per-snapshot yet
    domHash: snapshot.domHash,
    textHash: snapshot.textHash,
    title: snapshot.title,
    metaDescription: snapshot.metaDescription,
    canonicalUrl: snapshot.canonicalUrl,
    robotsMeta: snapshot.robotsMeta,
    h1Values: Array.isArray(snapshot.h1Values) ? (snapshot.h1Values as string[]) : [],
    pageWeightBytes: snapshot.pageWeightBytes,
    requestCount: snapshot.requestCount,
    responseTimeMs: snapshot.responseTimeMs,
    signInScreen: snapshot.signInScreen,
    // null when the page is not on a readable platform, or predates the
    // feature. comparePlatform treats that as "we do not know" and stays quiet.
    platformFingerprint: parseFingerprint(snapshot.platformFingerprint),
    links,
    scripts: history.scripts.map((s) => {
      const service = identifyScriptService(s.src);
      return { domain: s.domain, isThirdParty: s.isThirdParty, service, vital: isVitalScriptService(service) };
    }),
    elements: elements.map((e) => ({
      monitoredElementId: e.monitoredElementId as string,
      name: e.name,
      importance: e.importance,
      expectedExistence: e.expectedExistence,
      expectedVisibility: e.expectedVisibility,
      expectedText: e.expectedText,
      expectedHref: e.expectedHref,
      exists: e.exists,
      visible: e.visible,
      text: e.text,
      href: e.href,
    })),
  };
  return { comparable, links };
}

/**
 * Outcome of a comparison run. `pagesFailed` is the number of pages whose
 * comparison threw: those pages contribute no change events, so a caller that
 * ignored this count would report a clean scan for a page nobody checked.
 */
export interface ComparisonResult {
  changes: number;
  highest: ChangeSeverity | null;
  pagesCompared: number;
  pagesFailed: number;
  /**
   * Analytics or a payment script is missing, and only a second scan can tell
   * whether it is really gone: worth scanning again soon. One extra scan at
   * most, since by then it is either confirmed and reported, or over.
   */
  lookAgainSoon: boolean;
}

export async function runComparisonForScan(
  scanId: string,
  storage: ArtifactStorage = getDefaultStorage(),
): Promise<ComparisonResult> {
  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    select: {
      id: true,
      websiteId: true,
      triggerType: true,
      // workspaceId scopes the diff key, so the retention sweep can rebuild
      // exactly the same key months later instead of guessing at it.
      website: {
        select: {
          workspaceId: true,
          healthIncidents: { where: { kind: "DOWN", resolvedAt: null }, select: { id: true }, take: 1 },
        },
      },
    },
  });
  if (!scan || scan.triggerType === "BASELINE")
    return { changes: 0, highest: null, pagesCompared: 0, pagesFailed: 0, lookAgainSoon: false };

  const historySource: HistorySource = { storage, workspaceId: scan.website.workspaceId };

  // Idempotency: clear any prior change events for this scan.
  await prisma.changeEvent.deleteMany({ where: { scanId } });

  const snapshots = (await prisma.pageSnapshot.findMany({
    where: { scanId, errorCode: null },
    select: SNAPSHOT_SELECT,
  })) as SnapshotRow[];

  const history = await loadAlertHistory({ websiteId: scan.websiteId, scanId });
  // The uptime check already told them, minutes ago, with its own email.
  const downReported = scan.website.healthIncidents.length > 0;

  const severities: Severity[] = [];
  let totalChanges = 0;
  /** What each page's comparison came to; turned into events after the loop. */
  const compared: ComparedPage[] = [];

  /** Store one event. A failure costs that event, not the rest of the scan's. */
  const store = async (
    change: AlertChange,
    on: { monitoredPageId: string; previousSnapshotId: string; currentSnapshotId: string } | null,
  ): Promise<void> => {
    try {
      await prisma.changeEvent.create({
        data: {
          websiteId: scan.websiteId,
          monitoredPageId: null,
          ...on,
          scanId,
          category: CATEGORY_TO_ENUM[change.category],
          changeType: change.changeType,
          severity: change.severity as ChangeSeverity,
          title: change.title,
          description: change.description,
          previousValue: change.previousValue,
          currentValue: change.currentValue,
          metadata: (change.metadata ?? undefined) as never,
          status: "NEW",
        },
      });
      severities.push(change.severity);
      totalChanges++;
    } catch (err) {
      logger.error("change event not stored", { scanId, changeType: change.changeType }, err);
    }
  };
  let pagesCompared = 0;
  let pagesFailed = 0;
  /** An important change was held back until a second scan sees it too. */
  let waiting = false;

  // Per-page link observations feed one grouped site-wide broken-links
  // comparison after the loop (spec §20). Monitored pages' own URLs are
  // excluded there - a broken page already raises an AVAILABILITY event.
  const baselineLinkPages: PageLinkObservations[] = [];
  const currentLinkPages: PageLinkObservations[] = [];
  const monitoredPageUrls = new Set<string>();
  for (const s of snapshots) {
    for (const raw of [s.url, s.finalUrl]) {
      if (!raw) continue;
      try {
        monitoredPageUrls.add(normalizeUrl(raw));
      } catch {
        // unparseable URL - nothing to exclude
      }
    }
  }

  for (const snapshot of snapshots) {
    // One page failing to compare must not discard the whole scan's
    // verdict. Losing a database connection mid-loop used to throw all
    // the way out, after the prior change events had already been
    // deleted - so every page silently reported no changes.
    try {
      const baseline = await prisma.baseline.findFirst({
        where: { monitoredPageId: snapshot.monitoredPageId, status: "ACTIVE" },
        include: {
          pageSnapshot: { select: SNAPSHOT_SELECT },
        },
      });
      // No baseline yet (e.g. page added after the baseline scan) - nothing to
      // compare against. Establish one so the next scan can compare.
      if (!baseline) continue;

      const baselineSnap = baseline.pageSnapshot as SnapshotRow;
      // Sequential, not Promise.all: each call opens three queries, and
      // running both at once doubled the peak connection count against a
      // pooler with a hard session cap.
      const base = await toComparable(baselineSnap, historySource);
      const curr = await toComparable(snapshot, historySource);
      baselineLinkPages.push({ pageUrl: snapshot.url, links: base.links });
      currentLinkPages.push({ pageUrl: snapshot.url, links: curr.links });

      const previous = (await prisma.pageSnapshot.findFirst({
        where: {
          monitoredPageId: snapshot.monitoredPageId,
          scanId: { not: scanId },
          errorCode: null,
          id: { not: baselineSnap.id },
          createdAt: { gt: baseline.createdAt, lt: snapshot.createdAt },
        },
        orderBy: { createdAt: "desc" },
        select: SNAPSHOT_SELECT,
      })) as SnapshotRow | null;

      let changes: AlertChange[] = compareSnapshots(base.comparable, curr.comparable);

      // Updates are measured from the previous scan. From the baseline, every
      // plugin updated since it was approved came back each week as "updated".
      const previousFingerprint = previous ? parseFingerprint(previous.platformFingerprint) : null;
      if (previousFingerprint && previousFingerprint.platform !== null && previousFingerprint.assetsVersioned > 0) {
        const updates = comparePlatform(previousFingerprint, curr.comparable.platformFingerprint)
          .filter((signal) => signal.kind === "platform_updates")
          .map(scoreChange)
          .filter((c): c is ScoredChange => c !== null);
        changes = [...changes.filter((c) => c.changeType !== "platform_updates"), ...updates];
      }
      /** False when no screenshot comparison was made: then nothing visual may be called over. */
      let looked = false;

      // Baselines approved before page text was kept have none on disk. When
      // this scan's text matches the baseline's hash, this scan's lines ARE
      // the baseline's lines - adopt them, so existing sites get exact text
      // changes without anyone re-approving a baseline.
      if (baselineSnap.textHash !== null && baselineSnap.textHash === snapshot.textHash) {
        await adoptBaselineText(baselineSnap.id, snapshot.id);
      }

      // Visual diff (skipped when the page is broken - screenshot is unreliable).
      // Also skipped when the baseline was an error page or either capture
      // is a bot challenge: the screenshots show different things, so the
      // diff says nothing about the page itself.
      const currentBroken = (snapshot.httpStatus ?? 0) >= 400;
      const baselineBroken = (baselineSnap.httpStatus ?? 0) >= 400;
      const challenged =
        isBotChallengeTitle(snapshot.title) ||
        isBotChallengeTitle(baselineSnap.title) ||
        // A login wall replaces the page's other diffs (compareSnapshots).
        (isLoginUrl(snapshot.finalUrl) && !isLoginUrl(baselineSnap.finalUrl)) ||
        // Both captures are a sign-in screen: the screenshots show a login
        // page, never the page itself (bothSignInScreens).
        bothSignInScreens(base.comparable, curr.comparable);
      if (!currentBroken && !baselineBroken && !challenged && baselineSnap.screenshotStorageKey && snapshot.screenshotStorageKey) {
        try {
          const [baseImg, currImg] = await Promise.all([
            storage.get(baselineSnap.screenshotStorageKey),
            storage.get(snapshot.screenshotStorageKey),
          ]);
          if (baseImg && currImg) {
            const visual = compareScreenshots(baseImg, currImg);
            if (visual) {
              looked = true;
              await prisma.pageSnapshot.update({
                where: { id: snapshot.id },
                data: { visualDifferencePercentage: visual.differencePercentage },
              });
              // Severity scores on the CONTENT difference, not the raw pixel
              // count: inserting one paragraph shifts every row below it, which
              // a positional pixel diff reports as most of the page changing.
              // The raw number is still stored and shown next to the diff image.
              // Look, words and structure all changed together: a redesign or
              // a replaced page, never scored below HIGH.
              const redesign = isPageRedesign({
                contentPercentage: visual.contentDifferencePercentage,
                pixelPercentage: visual.differencePercentage,
                textChanged:
                  baselineSnap.textHash !== null &&
                  snapshot.textHash !== null &&
                  baselineSnap.textHash !== snapshot.textHash,
                domChanged:
                  baselineSnap.domHash !== null &&
                  snapshot.domHash !== null &&
                  baselineSnap.domHash !== snapshot.domHash,
              });
              const scored = scoreChange({
                kind: "visual_diff",
                percentage: visual.contentDifferencePercentage,
                pixelPercentage: visual.differencePercentage,
                redesign,
              });
              if (scored) {
                // Derived from ids, NOT by rewriting the screenshot key: that
                // key is now a content hash shared between scans, so a diff
                // named after it would be overwritten by the next page that
                // happened to look identical.
                const key = diffKey({
                  workspaceId: scan.website.workspaceId,
                  scanId,
                  monitoredPageId: snapshot.monitoredPageId,
                });
                // Palette PNG at display width: same key and type, a
                // fraction of the bytes (compressDiffPng in @mykavo/scanner).
                await storage.put(key, await compressDiffPng(visual.diffPng), "image/png");
                changes.push({
                  ...scored,
                  metadata: {
                    diffStorageKey: key,
                    pixelDifferencePercentage: visual.differencePercentage,
                    contentDifferencePercentage: visual.contentDifferencePercentage,
                  },
                });
              }
            }
          }
        } catch (err) {
          logger.warn("visual diff failed", {
            scanId,
            snapshotId: snapshot.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      // Everything this page differs in, before anything is held back: what
      // decides whether an earlier alert is over.
      const found = [...changes];

      // An error page is asked again right now, so real breakage is reported
      // on this scan and a restart is not reported at all.
      const broken = changes.find((c) => c.changeType === "http_status_changed");
      let needsPrevious = changes.some((c) => NEEDS_CONFIRMATION.has(c.changeType));
      let unclearError = false;
      if (broken) {
        const verdict = downReported ? "gone" : await recheckPage(snapshot.url);
        if (verdict === "gone") {
          changes = changes.filter((c) => c !== broken);
          logger.info("page error not reported", { scanId, snapshotId: snapshot.id, status: snapshot.httpStatus, downReported });
        }
        // A 404 is an answer; a 5xx nobody could confirm waits for the next scan.
        unclearError = verdict === "unclear" && Number(broken.currentValue) >= 500;
        needsPrevious ||= unclearError;
      }
      if (needsPrevious) {
        const seenBefore = new Set(
          previous
            ? compareSnapshots(base.comparable, (await toComparable(previous, historySource)).comparable).map(confirmationKey)
            : [],
        );
        const known = history.knownByPage.get(snapshot.monitoredPageId) ?? [];
        changes = changes.filter((c) => {
          if (!NEEDS_CONFIRMATION.has(c.changeType) && !(unclearError && c === broken)) return true;
          if (seenBefore.has(confirmationKey(c))) return true;
          waiting ||= (c.severity === "HIGH" || c.severity === "CRITICAL") && !isKnown(c, known);
          return false;
        });
      }

      const textChange = changes.find((c) => c.changeType === "text_changed");
      if (textChange) await addTextDiff(textChange, baselineSnap.id, snapshot.id);

      compared.push({
        alerts: {
          pageId: snapshot.monitoredPageId,
          url: snapshot.url,
          baselineSnapshotId: baselineSnap.id,
          currentSnapshotId: snapshot.id,
          changes: dropEchoes(changes),
        },
        found,
        looked,
      });
      // The baseline was captured while the page was an error (404/500) and
      // the page works now: comparing against the error page would flag the
      // whole working page on every scan. The working page becomes the
      // baseline; the LOW "reachable again" event above says so.
      const baselineWasError = (baselineSnap.httpStatus ?? 0) >= 400;
      const nowWorking = snapshot.httpStatus !== null && snapshot.httpStatus < 400;
      if (baselineWasError && nowWorking && !isBotChallengeTitle(snapshot.title) && !isLoginUrl(snapshot.finalUrl)) {
        await setSnapshotAsBaseline(prisma, {
          websiteId: scan.websiteId,
          monitoredPageId: snapshot.monitoredPageId,
          pageSnapshotId: snapshot.id,
          approvedByUserId: null,
        });
        logger.info("baseline replaced: page recovered from an error", {
          scanId,
          monitoredPageId: snapshot.monitoredPageId,
          from: baselineSnap.httpStatus,
          to: snapshot.httpStatus,
        });
      }
      pagesCompared++;
    } catch (err) {
      pagesFailed++;
      logger.error(
        "page comparison failed",
        { scanId, snapshotId: snapshot.id, monitoredPageId: snapshot.monitoredPageId },
        err,
      );
    }
  }

  const knownSite = history.siteKeys;
  const pagesRedesigned = compared.filter((p) => p.found.some((c) => c.changeType === "page_redesigned")).length;

  // Site-wide redesign headline: when most pages were rebuilt together, lead
  // with one CRITICAL event that says so, rather than leaving the owner to
  // piece it together from a page-by-page list. Once: as long as it is open,
  // one page more or less being different is the same redesign.
  const redesign = siteRedesignSignal(pagesRedesigned, pagesCompared);
  const redesignReported = history.open.some((e) => e.changeType === "site_redesigned");
  if (redesign && !redesignReported) {
    const scored = scoreChange(redesign);
    if (scored && !knownSite.has(changeConditionKey(scored))) {
      await store({ ...scored, metadata: { pagesRedesigned, pagesCompared } }, null);
    }
  }

  // The pages' own changes: what is new, one line per real event.
  for (const stored of selectAlerts({
    pages: compared.map((p) => p.alerts),
    known: history.knownByPage,
    past: history.past,
    siteRedesigned: redesign !== null,
  })) {
    await store(
      stored.change,
      stored.page && {
        monitoredPageId: stored.page.pageId,
        previousSnapshotId: stored.page.baselineSnapshotId,
        currentSnapshotId: stored.page.currentSnapshotId,
      },
    );
  }

  // Broken internal links (spec §20): one grouped site-wide event per scan -
  // the same dead link often appears on many pages, and per-page events would
  // flood the changes feed.
  const brokenNow = new Set<string>();
  let linksChecked = false;
  try {
    for (const page of currentLinkPages) {
      for (const link of page.links) {
        if (link.linkType !== "INTERNAL" || link.statusCode === null) continue;
        linksChecked = true;
        if (isBrokenLinkStatus(link.statusCode)) brokenNow.add(link.normalizedUrl);
      }
    }
    const brokenBefore = brokenNow.size > 0 ? await brokenLastScan(scan.websiteId, scanId) : new Set<string>();
    const stillApproved = [...history.approvedBrokenLinks].filter((url) => brokenBefore.has(url));
    const signal = compareBrokenLinks(baselineLinkPages, confirmedLinks(currentLinkPages, brokenBefore), {
      excludeUrls: new Set([...monitoredPageUrls, ...history.reportedBrokenLinks, ...stillApproved]),
      maxSamples: MAX_BROKEN_LINKS_KEPT,
    });
    const scored = signal ? scoreChange(signal) : null;
    if (signal && scored) {
      await store(
        {
          ...scored,
          metadata: {
            brokenLinks: signal.samples.slice(0, 50),
            brokenUrls: signal.samples.map((l) => l.url),
            totalChecked: signal.totalChecked,
          },
        },
        null,
      );
    }
  } catch (err) {
    logger.error("broken link comparison failed", { scanId }, err);
  }

  // A menu or footer entry gone from every page. Not while the site is being
  // rebuilt (a new menu is the point), and only when every page was read.
  const menuSignal = redesign || pagesFailed > 0 ? null : compareMenuLinks(baselineLinkPages, currentLinkPages);
  const menuChange = menuSignal ? scoreChange(menuSignal) : null;
  if (menuChange && !history.siteKeysWithApproved.has(changeConditionKey(menuChange))) await store(menuChange, null);

  // Site-level robots.txt / sitemap / llms.txt regressions (website-wide - no
  // page). Compared against the earlier captures: site meta has no
  // user-approved baseline concept. First capture produces no events.
  let currentMeta: SiteMetaComparable | null = null;
  try {
    const captures = await loadSiteMeta(scan.websiteId, scanId);
    if (captures) {
      currentMeta = captures.current;
      const siteDown =
        downReported || !(await prisma.pageSnapshot.findFirst({ where: { scanId, httpStatus: { lt: 400 } }, select: { id: true } }));
      for (const change of compareSiteMeta(captures.earlier, captures.current, { siteDown })) {
        if (knownSite.has(changeConditionKey(change))) continue;
        await store(applyLearning(change, learnFrom(change, [], history.past)), null);
      }
    }
  } catch (err) {
    logger.error("site meta comparison failed", { scanId }, err);
  }

  let closed = 0;
  try {
    closed = await closeWhatIsOver(history, {
      pages: new Map(compared.map((p) => [p.alerts.pageId, p])),
      redesignOver: pagesCompared > 0 && pagesRedesigned === 0,
      menuOver: pagesFailed === 0 && pagesCompared === snapshots.length && pagesCompared >= 3 && menuSignal === null && !redesign,
      linksChecked,
      brokenNow,
      currentMeta,
    });
  } catch (err) {
    logger.error("closing finished changes failed", { scanId }, err);
  }

  const highest = highestSeverity(severities) as ChangeSeverity | null;
  await prisma.scan.update({
    where: { id: scanId },
    data: { changesDetected: totalChanges, highestSeverity: highest },
  });

  logger.info("comparison completed", {
    scanId,
    changes: totalChanges,
    highest,
    pagesCompared,
    pagesFailed,
    pagesRedesigned,
    closed,
  });
  return { changes: totalChanges, highest, pagesCompared, pagesFailed, lookAgainSoon: waiting && snapshots.length <= SECOND_LOOK_MAX_PAGES };
}

/** One page after its comparison. */
interface ComparedPage {
  alerts: PageAlerts;
  found: AlertChange[];
  looked: boolean;
}

/** More than the link check probes in one scan (MAX_LINK_CHECKS_PER_SCAN). */
const MAX_BROKEN_LINKS_KEPT = 200;

/** Links the previous scan found broken. */
async function brokenLastScan(websiteId: string, scanId: string): Promise<Set<string>> {
  const previousScan = await prisma.scan.findFirst({
    where: { websiteId, id: { not: scanId }, status: { in: ["COMPLETED", "PARTIAL"] } },
    orderBy: { createdAt: "desc" },
    select: { snapshots: { select: { brokenLinks: true } } },
  });
  const urls = new Set<string>();
  for (const { brokenLinks } of previousScan?.snapshots ?? []) {
    if (!Array.isArray(brokenLinks)) continue;
    for (const link of brokenLinks) {
      const url = (link as { normalizedUrl?: unknown } | null)?.normalizedUrl;
      if (typeof url === "string") urls.add(url);
    }
  }
  return urls;
}

/**
 * A missing page (404, 410) is an answer. "No answer" and server errors are
 * often the moment's: they count once the previous scan saw them too.
 */
function confirmedLinks(pages: PageLinkObservations[], brokenBefore: ReadonlySet<string>): PageLinkObservations[] {
  const unsure = (status: number | null) => isBrokenLinkStatus(status) && status !== 404 && status !== 410;
  return pages.map((p) => ({
    ...p,
    links: p.links.map((l) => (unsure(l.statusCode) && !brokenBefore.has(l.normalizedUrl) ? { ...l, statusCode: null } : l)),
  }));
}

/** How many earlier captures of robots.txt and the sitemap to look back on. */
const META_HISTORY = 12;

async function loadSiteMeta(
  websiteId: string,
  scanId: string,
): Promise<{ current: SiteMetaComparable; earlier: SiteMetaComparable[] } | null> {
  // Explicit columns: the llms.txt ones are read separately below, so a
  // database without them still compares robots.txt and sitemaps.
  const select = {
    id: true,
    createdAt: true,
    robotsTxtStatus: true,
    robotsTxtContent: true,
    robotsTxtHash: true,
    sitemapUrl: true,
    sitemapStatus: true,
    sitemapUrlCount: true,
    sitemapHash: true,
  } as const;
  const current = await prisma.siteMetaSnapshot.findUnique({ where: { scanId }, select });
  if (!current) return null;
  const earlier = await prisma.siteMetaSnapshot.findMany({
    where: { websiteId, scanId: { not: scanId }, createdAt: { lt: current.createdAt } },
    orderBy: { createdAt: "desc" },
    take: META_HISTORY,
    select,
  });
  const llms = await prisma.siteMetaSnapshot
    .findMany({
      where: { id: { in: [current.id, ...earlier.map((m) => m.id)] } },
      select: { id: true, llmsTxtStatus: true, llmsTxtHash: true },
    })
    .catch(() => []);
  // A capture that never looked for llms.txt has no row values at all
  // (status AND hash null) - leave it undefined so it is not compared.
  const withLlms = (m: typeof current): SiteMetaComparable => {
    const row = llms.find((l) => l.id === m.id);
    const looked = row && (row.llmsTxtStatus !== null || row.llmsTxtHash !== null);
    return looked ? { ...m, llmsTxtStatus: row.llmsTxtStatus, llmsTxtHash: row.llmsTxtHash } : m;
  };
  return { current: withLlms(current), earlier: earlier.map(withLlms) };
}

/**
 * Close the open changes that are no longer there, so the list shows what is
 * wrong now. Until this existed nothing ever closed: a page that was down
 * for an hour in spring was still an open CRITICAL in winter.
 */
async function closeWhatIsOver(
  history: AlertHistory,
  now: {
    pages: ReadonlyMap<string, ComparedPage>;
    redesignOver: boolean;
    menuOver: boolean;
    linksChecked: boolean;
    brokenNow: ReadonlySet<string>;
    currentMeta: SiteMetaComparable | null;
  },
): Promise<number> {
  const LOOKS = ["visual_difference", "page_redesigned"];
  const overOnPage = (e: OpenEvent, pageId: string, baseline: string | null, currentValue: string | null, previousValue: string | null) => {
    const page = now.pages.get(pageId);
    if (!page) return !history.livePages.has(pageId); // not scanned this time, or no longer monitored
    // A new baseline was approved since: that difference was accepted.
    if (page.alerts.baselineSnapshotId !== baseline) return true;
    if (LOOKS.includes(e.changeType) && !page.looked) return false;
    return isOver({ ...e, currentValue, previousValue }, page.found);
  };
  const over = history.open.filter((e) => {
    if (e.monitoredPageId) {
      return overOnPage(e, e.monitoredPageId, e.previousSnapshotId, e.currentValue, e.previousValue);
    }
    if (e.pages.length > 0) {
      return e.pages.every((p) => overOnPage(e, p.pageId, p.baseline, p.current, p.previous));
    }
    if (e.changeType === "site_redesigned") return now.redesignOver;
    if (e.changeType === "menu_links_removed") return now.menuOver;
    if (e.changeType === "internal_links_broken") {
      return now.linksChecked && e.brokenUrls.length > 0 && !e.brokenUrls.some((url) => now.brokenNow.has(url));
    }
    return now.currentMeta !== null && siteMetaRecovered(e.changeType, e.previousValue, now.currentMeta);
  });
  const resolvedAt = new Date();
  const plain = over.filter((e) => e.status !== "REVIEWED").map((e) => e.id);
  if (plain.length > 0) {
    await prisma.changeEvent.updateMany({
      where: { id: { in: plain }, status: "NEW" },
      data: { status: "RESOLVED", resolvedAt },
    });
  }
  // "Mark reviewed" said this one matters: remember that past its closing.
  for (const e of over.filter((x) => x.status === "REVIEWED")) {
    await prisma.changeEvent.update({
      where: { id: e.id },
      data: { status: "RESOLVED", resolvedAt, metadata: { ...e.metadata, keepAlerting: true } as never },
    });
  }
  return over.length;
}

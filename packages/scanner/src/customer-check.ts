/**
 * "Check what customers see": open one page the way a new visitor would, read
 * it, and let the fixed rules in @mykavo/shared/customer-check decide.
 *
 * It is a normal scanPage run (clean browser with no cookies, the same SSRF
 * checks, limits, timeouts and screenshot storage) with one extra look at the
 * page. It never clicks, types, submits or signs in. Whatever stops us from
 * seeing the page becomes "Could not check" with a plain reason.
 */

import type { Browser, Page } from "playwright";
import {
  findPhrase,
  allUnknown,
  canWatch,
  evaluateChecks,
  plainText,
  selectorFor,
  type CheckResult,
  type CustomerCheck,
  type Evaluation,
  type PageView,
  type WatchTarget,
} from "@mykavo/shared/customer-check";
import { findMoney, parseExpectedPrice, sameMoney } from "@mykavo/shared/money";
import { isAllowed, parseRobotsTxt, robotsPath, robotsStatusEffect, robotsTxtUrl } from "@mykavo/shared/robots-txt";
import { isBotChallengeTitle, isLoginUrl, isSameSite, probeLinkStatus, safeFetch } from "@mykavo/shared";
import { readPageView, scrollThrough } from "./page-view";
import { observeElements, scanPage } from "./scan-page";
import type { ArtifactStorage } from "./storage";
import { ScanPageError, type PageScanResult } from "./types";

/** The name robots.txt files address us by. */
const ROBOT = "MyKavoBot";
const ROBOT_UA = "MyKavoBot/0.1 (+https://mykavo.app/bot)";
const ROBOTS_TIMEOUT_MS = 6_000;
const ROBOTS_MAX_BYTES = 512 * 1024;
const NAVIGATION_TIMEOUT_MS = 20_000;
/** All link following for one page, together. */
const FOLLOW_TIMEOUT_MS = 12_000;
/** The second look, for content that arrives late. */
const SECOND_LOOK_MS = 2_500;
/** Everything, start to finish. */
const TOTAL_TIMEOUT_MS = 60_000;

export interface CustomerCheckRun {
  results: CheckResult[];
  finalUrl: string | null;
  screenshotKey: string | null;
  /** What "Keep watching this" can follow, checked against the page with the scan's own code. */
  watch: WatchTarget[];
}

type RobotsAnswer = "allowed" | "disallowed" | "unreachable";

/** Whether robots.txt lets us open this address. One fetch per site for the whole run. */
export function createRobotsGate(): (url: string) => Promise<RobotsAnswer> {
  const files = new Map<string, Promise<ReturnType<typeof parseRobotsTxt> | "allow-all" | "unreachable">>();
  const load = async (url: URL) => {
    try {
      const res = await safeFetch(robotsTxtUrl(url), {
        timeoutMs: ROBOTS_TIMEOUT_MS,
        maxBytes: ROBOTS_MAX_BYTES,
        truncate: true,
        userAgent: ROBOT_UA,
      });
      const effect = robotsStatusEffect(res.status);
      // A server error says nothing about the rules, so nothing is opened.
      if (effect === "disallow-all") return "unreachable";
      return effect === "parse" ? parseRobotsTxt(res.body) : "allow-all";
    } catch {
      return "unreachable";
    }
  };
  return async (href) => {
    const url = new URL(href);
    let file = files.get(url.origin);
    if (!file) files.set(url.origin, (file = load(url)));
    const rules = await file;
    if (rules === "unreachable") return "unreachable";
    if (rules === "allow-all") return "allowed";
    return isAllowed(rules, ROBOT, robotsPath(url)).allowed ? "allowed" : "disallowed";
  };
}

/** Why what we opened is not the page a customer sees; null when it is. */
export function unreadableReason(
  page: Pick<PageScanResult, "httpStatus" | "title" | "finalUrl" | "signInScreen">,
  askedUrl: string,
  siteUrl: string,
): string | null {
  if (isBotChallengeTitle(page.title)) return "The website asked us to prove we are human, so we could not see the page.";
  const s = page.httpStatus;
  if (s === 404 || s === 410) return `The page does not exist (error ${s}).`;
  if (s === 401 || s === 403 || s === 429) return `The website blocked our visit (error ${s}).`;
  if (s >= 400) return `The website answered with an error (${s}).`;
  if (!isSameSite(new URL(page.finalUrl), new URL(siteUrl))) return `The page forwarded us to another website (${new URL(page.finalUrl).hostname}).`;
  // Somebody may well be checking their own sign-in or sign-up page.
  const askedForForm = isLoginUrl(askedUrl) || /\/(sign-?up|register|join|create-account|get-started|trial|start)(\/|\.|$)/i.test(new URL(askedUrl).pathname);
  if (!askedForForm && (page.signInScreen || isLoginUrl(page.finalUrl))) return "The page asked us to sign in, and we only check pages everyone can see.";
  return null;
}

function failureReason(err: unknown): string {
  if (!(err instanceof ScanPageError)) return "Something went wrong on our side. Please try again.";
  switch (err.code) {
    case "UNSAFE_URL":
      return "This address is private or local, so we do not open it.";
    case "DNS_FAILURE":
      return "The website's address could not be found.";
    case "NAVIGATION_TIMEOUT":
      return "The page took too long to load.";
    case "NAVIGATION_FAILED":
      return "The page did not open. The website may be slow or down.";
    default:
      return "Something went wrong on our side. Please try again.";
  }
}

const within = <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<T>((done) => (timer = setTimeout(() => done(fallback), ms)))]).finally(() => clearTimeout(timer));
};

/** Where each link ends. Every redirect is checked again before it is followed (probeLinkStatus). */
async function followLinks(links: readonly string[], robots: ReturnType<typeof createRobotsGate>): Promise<Map<string, string | null>> {
  const ends = new Map<string, string | null>(links.map((l) => [l, null]));
  await within(
    Promise.all(
      links.map(async (link) => {
        const probe = await probeLinkStatus(link, {
          timeoutMs: 5_000,
          maxRedirects: 5,
          userAgent: ROBOT_UA,
          mayOpen: async (url) => (await robots(url)) === "allowed",
        });
        ends.set(link, probe.finalUrl ?? null);
      }),
    ).then(() => {}),
    FOLLOW_TIMEOUT_MS,
    undefined,
  );
  return ends;
}

/** Selectors for what passed, kept only when a scheduled scan would find the same thing there. */
async function watchTargets(page: Page, view: PageView, checks: readonly CustomerCheck[], evaluations: readonly Evaluation[]): Promise<WatchTarget[]> {
  const candidates = evaluations.flatMap((ev, check) => {
    if (ev.element === null || !canWatch(ev.type)) return [];
    const selector = selectorFor(view, ev.element);
    return selector ? [{ id: String(check), selector }] : [];
  });
  if (candidates.length === 0) return [];
  const seen = await observeElements(page, candidates).catch(() => []);
  return seen.flatMap((o) => {
    const check = Number(o.id);
    const asked = checks[check]!;
    if (!o.exists || !o.visible) return [];
    if (asked.type === "text_visible") {
      const text = plainText(o.text ?? "");
      const price = parseExpectedPrice(plainText(asked.text));
      const there = price ? findMoney(text).some((m) => sameMoney(price, m)) : findPhrase(text, asked.text).length > 0;
      // 500 is where the scan cuts an element's text: a longer one cannot be compared in full.
      if (!there || (o.text ?? "").length >= 500) return [];
    }
    if (asked.type === "button_goes_to" && !o.href) return [];
    return [{ check, selector: candidates.find((c) => c.id === o.id)!.selector, text: o.text, href: o.href }];
  });
}

export async function runCustomerCheck(
  browser: Browser,
  input: { url: string; siteUrl: string; checks: readonly CustomerCheck[] },
  storage: ArtifactStorage,
  options: { screenshotPrefix: string; ignoredSelectors?: readonly string[] },
): Promise<CustomerCheckRun> {
  const { url, siteUrl, checks } = input;
  const nothing = (reason: string, seen?: Pick<PageScanResult, "finalUrl" | "screenshotStorageKey">): CustomerCheckRun => ({
    results: allUnknown(checks, reason),
    finalUrl: seen?.finalUrl ?? null,
    screenshotKey: seen?.screenshotStorageKey ?? null,
    watch: [],
  });

  let open: Page | null = null;
  const work = async (): Promise<CustomerCheckRun> => {
    const robots = createRobotsGate();
    const allowed = await robots(url);
    if (allowed === "disallowed") return nothing("The website's robots.txt asks us not to open this page.");

    if (allowed === "unreachable") return nothing("We could not read the website's robots.txt, so we did not open the page. Please try again later.");

    let evaluations: Evaluation[] | null = null;
    let watch: WatchTarget[] = [];
    const inspect = async (page: Page, context: { incomplete: boolean }) => {
      open = page;
      const look = async () => {
        const view = await readPageView(page, options.ignoredSelectors);
        view.truncated ||= context.incomplete;
        return { view, evaluations: evaluateChecks(view, checks, siteUrl) };
      };
      await scrollThrough(page);
      let seen = await look();
      if (seen.evaluations.some((e) => e.verdict !== "pass" && e.follow.length === 0)) {
        await page.waitForTimeout(SECOND_LOOK_MS);
        seen = await look();
      }
      const follow = [...new Set(seen.evaluations.flatMap((e) => e.follow))];
      if (follow.length > 0) seen.evaluations = evaluateChecks(seen.view, checks, siteUrl, await followLinks(follow, robots));
      evaluations = seen.evaluations;
      watch = await watchTargets(page, seen.view, checks, seen.evaluations);
    };

    let page: PageScanResult;
    try {
      page = await scanPage(browser, url, storage, {
        artifactPrefix: options.screenshotPrefix,
        screenshotPrefix: options.screenshotPrefix,
        timeoutMs: NAVIGATION_TIMEOUT_MS,
        inspect,
      });
    } catch (err) {
      return nothing(failureReason(err));
    }
    // A redirect may land on a page robots.txt closes to us.
    if (page.finalUrl !== url && (await robots(page.finalUrl)) === "disallowed") {
      return nothing("The website's robots.txt asks us not to open the page this address forwards to.");
    }
    const reason = unreadableReason(page, url, siteUrl);
    if (reason || !evaluations) return nothing(reason ?? "Something went wrong on our side. Please try again.", page);
    return {
      results: (evaluations as Evaluation[]).map(({ type, verdict, label, expected, actual }) => ({ type, verdict, label, expected, actual })),
      finalUrl: page.finalUrl,
      screenshotKey: page.screenshotStorageKey,
      watch,
    };
  };
  const running = work();
  const done = await within<CustomerCheckRun | null>(running, TOTAL_TIMEOUT_MS, null);
  if (done) return done;
  // Close the page before handing the browser slot back, so a stuck page can
  // never run beside the next job.
  await (open as Page | null)?.context().close().catch(() => {});
  await within(running.then(() => {}), 10_000, undefined);
  return nothing("The page took too long to load.");
}

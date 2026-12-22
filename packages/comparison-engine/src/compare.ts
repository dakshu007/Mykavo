/**
 * Deterministic snapshot comparison (spec §19-§22, §24). Consumes a baseline
 * and a current snapshot (plus their links/scripts) and emits scored changes
 * via the centralized severity engine. No severity logic lives here - this
 * module only decides *what* differs; the severity engine decides *how much
 * it matters*. Related changes are grouped (e.g. "17 internal links removed").
 */

import { scoreChange, type ScoredChange, type ChangeSignal } from "@mykavo/severity-engine";
import type { PlatformFingerprint } from "@mykavo/shared";
import { comparePlatform } from "./platform";

export interface SnapshotLink {
  normalizedUrl: string;
  linkType: "INTERNAL" | "EXTERNAL";
}

export interface SnapshotScript {
  domain: string;
  isThirdParty: boolean;
  /** Known service name (e.g. "Google Analytics") if recognized, else null. */
  service: string | null;
  /** False for a known service whose loss breaks nothing important (a video embed, an ad helper). */
  vital?: boolean;
}

/** Observed state of a monitored conversion element (spec §23, Phase 9). */
export interface ComparableElement {
  monitoredElementId: string;
  name: string;
  importance: "NORMAL" | "IMPORTANT" | "CRITICAL";
  expectedExistence: boolean;
  expectedVisibility: boolean;
  expectedText: string | null;
  expectedHref: string | null;
  exists: boolean;
  visible: boolean;
  text: string | null;
  href: string | null;
}

export interface ComparableSnapshot {
  httpStatus: number | null;
  finalUrl: string | null;
  redirectCount: number;
  domHash: string | null;
  textHash: string | null;
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  h1Values: string[];
  pageWeightBytes: number | null;
  requestCount: number | null;
  responseTimeMs: number | null;
  links: SnapshotLink[];
  scripts: SnapshotScript[];
  /** Plugins/theme/core read off this page's assets; null when never captured. */
  platformFingerprint: PlatformFingerprint | null;
  elements: ComparableElement[];
  /**
   * The capture showed a sign-in form and little else. null/absent when it
   * was taken before the scanner recorded this.
   */
  signInScreen?: boolean | null;
}

/**
 * Titles of bot-protection interstitials served instead of the real page.
 * Matched only when the BASELINE did not carry the same title, so a site that
 * genuinely uses one of these words as its title is never affected.
 */
const BOT_CHALLENGE_TITLES: RegExp[] = [
  /^just a moment\.*$/i, // Cloudflare managed challenge
  /^attention required!? \| cloudflare$/i, // Cloudflare block page
  /^checking your browser/i,
  /^ddos-guard$/i,
  /^please wait while we verify/i,
  /^verifying you are human/i,
  /^human verification$/i,
  /^access denied \| .*cloudflare/i,
];

/** True when a page title is a known bot-protection challenge, not page content. */
export function isBotChallengeTitle(title: string | null): boolean {
  const t = (title ?? "").trim();
  return t !== "" && BOT_CHALLENGE_TITLES.some((re) => re.test(t));
}

/**
 * Sign-in pages a site sends logged-out visitors to: a path segment like
 * /login, /signin, /sign-in, /auth, /sso, /checkpoint or /wp-login.php, or a
 * host like login.example.com / accounts.example.com.
 */
const LOGIN_PATH = /\/(log-?in|sign-?in|signin|auth|sso|checkpoint|wp-login\.php)(\/|\.|$)/i;
const LOGIN_HOST = /^(login|signin|auth|accounts|sso|id)\./i;

/** True when a URL is a sign-in page. */
export function isLoginUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return LOGIN_PATH.test(u.pathname) || LOGIN_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** True when this capture is a sign-in screen: a login URL or a login form. */
function showsSignIn(s: Pick<ComparableSnapshot, "finalUrl" | "signInScreen">): boolean {
  return s.signInScreen === true || isLoginUrl(s.finalUrl);
}

/**
 * Both captures are sign-in screens, so neither shows the page's content.
 * The scanner never signs in: on facebook.com it only ever saw the logged-out
 * login page, which Facebook rebuilds between visits, and every scan raised a
 * CRITICAL "page redesigned" and a HIGH "page weight +98%" (production, Oct
 * 24-27). Layout, text, links and weight of a login screen say nothing about
 * the page behind it, so those comparisons are skipped; status, SEO tags,
 * scripts and monitored elements still are compared.
 *
 * A baseline taken before sign-in screens were recorded (signInScreen null)
 * counts as one when its title matches the current sign-in screen's.
 */
export function bothSignInScreens(
  baseline: Pick<ComparableSnapshot, "finalUrl" | "signInScreen" | "title">,
  current: Pick<ComparableSnapshot, "finalUrl" | "signInScreen" | "title">,
): boolean {
  if (!showsSignIn(current)) return false;
  if (showsSignIn(baseline)) return true;
  return baseline.signInScreen == null && (baseline.title ?? "") === (current.title ?? "");
}

/** Known-service detection so script identity survives cache-busting query strings. */
function scriptKey(s: SnapshotScript): string {
  return s.service ? `service:${s.service}` : `domain:${s.domain}`;
}

/**
 * Compare a current snapshot against its approved baseline. Returns scored,
 * meaningful changes only (signals below threshold are dropped by the
 * severity engine). Availability failures short-circuit the rest - if a page
 * is 4xx/5xx, its SEO/DOM/etc. diffs are noise.
 */
export function compareSnapshots(
  baseline: ComparableSnapshot,
  current: ComparableSnapshot,
): ScoredChange[] {
  const signals: ChangeSignal[] = [];

  // --- Bot protection: the scanner saw a challenge page, not the site. Every
  // other diff would compare the real page against an interstitial, so this
  // one MEDIUM signal replaces them all.
  if (isBotChallengeTitle(current.title) && !isBotChallengeTitle(baseline.title)) {
    const challenge = scoreChange({
      kind: "bot_challenge",
      title: current.title,
      httpStatus: current.httpStatus,
    });
    return challenge ? [challenge] : [];
  }

  // --- Login wall: the page now lands on a sign-in screen it didn't before.
  // Canonical, final URL, headings, links and the screenshot would all
  // describe the login screen (five HIGH alerts per scan in production), so
  // this one signal replaces them. A page whose baseline already landed on a
  // sign-in screen (a monitored login page) is compared normally.
  if (isLoginUrl(current.finalUrl) && !isLoginUrl(baseline.finalUrl)) {
    const wall = scoreChange({ kind: "login_wall", previous: baseline.finalUrl, current: current.finalUrl! });
    return wall ? [wall] : [];
  }

  const signInOnly = bothSignInScreens(baseline, current);

  // --- Availability (spec §19) ---
  const statusChanged =
    baseline.httpStatus !== null &&
    current.httpStatus !== null &&
    baseline.httpStatus !== current.httpStatus;
  if (statusChanged) {
    signals.push({
      kind: "http_status",
      previous: baseline.httpStatus!,
      current: current.httpStatus!,
    });
  }

  const currentBroken = (current.httpStatus ?? 0) >= 400;
  // A baseline captured while the page was an error has nothing meaningful to
  // compare a working page against: its "title", links and canonical belong
  // to an error page. Report the recovery and nothing else.
  const baselineBroken = (baseline.httpStatus ?? 0) >= 400;

  // When the page is now an error, only availability matters - skip the rest.
  if (!currentBroken && !baselineBroken) {
    if (
      baseline.finalUrl &&
      current.finalUrl &&
      // Query strings are ignored here: a redirect that lands on the same
      // page with a fresh session/state token (login?state=<uuid>) was a
      // HIGH "Final URL changed" alert on every scan.
      withoutQuery(baseline.finalUrl) !== withoutQuery(current.finalUrl)
    ) {
      signals.push({ kind: "final_url", previous: baseline.finalUrl, current: current.finalUrl });
    } else if (baseline.redirectCount === 0 && current.redirectCount > 0) {
      signals.push({ kind: "redirect_appeared", hops: current.redirectCount });
    }

    // --- SEO (spec §19) ---
    if (!sameWords(baseline.title, current.title)) {
      signals.push({ kind: "title", previous: baseline.title, current: current.title });
    }
    if (!sameWords(baseline.metaDescription, current.metaDescription)) {
      signals.push({
        kind: "meta_description",
        previous: baseline.metaDescription,
        current: current.metaDescription,
      });
    }
    if ((baseline.canonicalUrl ?? "") !== (current.canonicalUrl ?? "")) {
      signals.push({
        kind: "canonical",
        previous: baseline.canonicalUrl,
        current: current.canonicalUrl,
        matchesPage:
          !!current.canonicalUrl &&
          !!current.finalUrl &&
          normalizeForCompare(current.canonicalUrl) === normalizeForCompare(current.finalUrl),
      });
    }
    if ((baseline.robotsMeta ?? "") !== (current.robotsMeta ?? "")) {
      signals.push({ kind: "robots", previous: baseline.robotsMeta, current: current.robotsMeta });
    }
    if (!sameWords(headingKey(baseline.h1Values), headingKey(current.h1Values))) {
      signals.push({ kind: "h1", previous: baseline.h1Values, current: current.h1Values });
    }

    // --- Content (DOM / text hashes) ---
    const textChanged =
      baseline.textHash !== null &&
      current.textHash !== null &&
      baseline.textHash !== current.textHash;
    const domChanged =
      baseline.domHash !== null &&
      current.domHash !== null &&
      baseline.domHash !== current.domHash;
    // A login screen's text and markup are not the page's (bothSignInScreens).
    if (signInOnly) {
      // nothing to compare
    } else if (textChanged) {
      signals.push({ kind: "content_text" });
    } else if (domChanged) {
      signals.push({ kind: "content_dom" });
    }

    // --- Links (spec §20): grouped set difference on internal links ---
    const baselineInternal = new Set(
      baseline.links.filter((l) => l.linkType === "INTERNAL").map((l) => l.normalizedUrl),
    );
    const currentInternal = new Set(
      current.links.filter((l) => l.linkType === "INTERNAL").map((l) => l.normalizedUrl),
    );
    const removed = [...baselineInternal].filter((u) => !currentInternal.has(u));
    const added = [...currentInternal].filter((u) => !baselineInternal.has(u));
    if (removed.length > 0 && !signInOnly) {
      signals.push({
        kind: "internal_links_removed",
        count: removed.length,
        total: baselineInternal.size,
        added: added.length,
      });
    }
    if (added.length > 0 && !signInOnly) {
      signals.push({ kind: "internal_links_added", count: added.length });
    }

    // --- Scripts (spec §21): each add/remove is individually meaningful ---
    const baselineScripts = new Map(baseline.scripts.map((s) => [scriptKey(s), s]));
    const currentScripts = new Map(current.scripts.map((s) => [scriptKey(s), s]));
    for (const [key, s] of baselineScripts) {
      if (!currentScripts.has(key)) {
        signals.push({ kind: "script_removed", domain: s.domain, service: s.service, vital: s.vital });
      }
    }
    for (const [key, s] of currentScripts) {
      if (!baselineScripts.has(key)) {
        signals.push({
          kind: "script_added",
          domain: s.domain,
          service: s.service,
          isThirdParty: s.isThirdParty,
        });
      }
    }

    // --- Platform: which plugin or theme update explains the rest ---------
    signals.push(...comparePlatform(baseline.platformFingerprint, current.platformFingerprint));

    // --- Performance (spec §22). A login screen's weight is not the page's.
    if (!signInOnly && baseline.pageWeightBytes && current.pageWeightBytes) {
      signals.push({
        kind: "page_weight",
        previousBytes: baseline.pageWeightBytes,
        currentBytes: current.pageWeightBytes,
      });
    }
    if (!signInOnly && baseline.requestCount && current.requestCount) {
      signals.push({
        kind: "request_count",
        previous: baseline.requestCount,
        current: current.requestCount,
      });
    }
    if (!signInOnly && baseline.responseTimeMs && current.responseTimeMs) {
      signals.push({
        kind: "response_time",
        previousMs: baseline.responseTimeMs,
        currentMs: current.responseTimeMs,
      });
    }

    // --- Conversion elements (spec §23): diff each element's observed state
    // against the baseline, matched by monitored-element id. ---
    const baselineElements = new Map(
      baseline.elements.map((e) => [e.monitoredElementId, e]),
    );
    for (const c of current.elements) {
      const b = baselineElements.get(c.monitoredElementId);
      if (!b) continue; // no baseline observation yet (element added post-baseline)

      if (c.expectedExistence) {
        // Element should be present. Flag only a real regression: present at
        // baseline, gone now.
        if (b.exists && !c.exists) {
          signals.push({ kind: "element_missing", name: c.name, importance: c.importance });
          continue; // gone → don't also diff its visibility/text/href
        }
        if (!c.exists) continue; // absent in both - no change to report

        if (c.expectedVisibility && b.visible && !c.visible) {
          signals.push({ kind: "element_hidden", name: c.name, importance: c.importance });
        }
        // Text/href: compare against the pinned expected value when the user set
        // one, otherwise against the baseline observation.
        const textRef = c.expectedText ?? b.text;
        if (textRef !== null && normalizeText(textRef) !== normalizeText(c.text)) {
          signals.push({
            kind: "element_text_changed",
            name: c.name,
            importance: c.importance,
            previous: textRef,
            current: c.text,
          });
        }
        const hrefRef = c.expectedHref ?? b.href;
        if (hrefRef !== null && hrefRef !== c.href) {
          signals.push({
            kind: "element_href_changed",
            name: c.name,
            importance: c.importance,
            previous: hrefRef,
            current: c.href,
          });
        }
      } else if (!b.exists && c.exists) {
        // Element is expected to be ABSENT - flag when it appears.
        signals.push({ kind: "element_appeared", name: c.name, importance: c.importance });
      }
    }
  }

  const scored = signals
    .map(scoreChange)
    .filter((c): c is ScoredChange => c !== null);

  const order = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];
  return scored.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
}

/**
 * The same words, whatever the spacing. How "that<br>pays" is read ("that
 * pays" or "thatpays") depends on the markup around it, not on the words:
 * three MEDIUM "H1 changed" alerts in production were only that.
 */
function sameWords(a: string | null, b: string | null): boolean {
  const key = (v: string | null) => (v ?? "").normalize("NFKC").replace(/[\s\u200b\ufeff\u00ad]+/g, "");
  return key(a) === key(b);
}

/** H1s as a set in a fixed order: a slider starting on another slide is the same page. */
function headingKey(values: string[]): string {
  return [...new Set(values.map((v) => v.replace(/\s+/g, "")))].sort().join("|");
}

function normalizeText(v: string | null): string {
  return (v ?? "").replace(/\s+/g, " ").trim();
}

/** Origin + path only, normalized - for comparing redirect destinations. */
function withoutQuery(url: string): string {
  try {
    const u = new URL(url);
    u.search = "";
    return normalizeForCompare(u.href);
  } catch {
    return url;
  }
}

function normalizeForCompare(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    if (u.pathname !== "/" && u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/\/+$/, "");
    return u.href;
  } catch {
    return url;
  }
}

/**
 * Centralized, rules-based severity engine (spec §19, §26).
 *
 * Comparators emit a semantic `ChangeSignal`; this module is the single place
 * that decides the resulting severity, category, user-facing title and
 * description, and notification eligibility. Every rule lives here so they
 * stay consistent and testable - no severity logic anywhere else.
 */

export type Severity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ChangeCategory =
  | "AVAILABILITY"
  | "VISUAL"
  | "SEO"
  | "CONTENT"
  | "LINKS"
  | "SCRIPT"
  | "PERFORMANCE"
  | "CONVERSION"
  | "PLATFORM";

export type ElementImportance = "NORMAL" | "IMPORTANT" | "CRITICAL";

/** Mirrors ComponentKind in @mykavo/shared; duplicated to keep this package dependency-free. */
export type PlatformComponentKind = "core" | "plugin" | "theme";

const SEVERITY_ORDER: Severity[] = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"];

/** Returns the most severe of the given severities, or null if empty. */
export function highestSeverity(severities: Severity[]): Severity | null {
  let highest: Severity | null = null;
  for (const s of severities) {
    if (highest === null || SEVERITY_ORDER.indexOf(s) > SEVERITY_ORDER.indexOf(highest)) {
      highest = s;
    }
  }
  return highest;
}

export function compareSeverity(a: Severity, b: Severity): number {
  return SEVERITY_ORDER.indexOf(a) - SEVERITY_ORDER.indexOf(b);
}

/** Semantic signals produced by the comparison engine. */
export type ChangeSignal =
  | { kind: "http_status"; previous: number; current: number }
  /**
   * The scanner was served a bot-protection / challenge page (e.g. Cloudflare
   * "Just a moment...") instead of the page itself. Says nothing about what
   * real visitors see, so it replaces the page's other diffs.
   */
  | { kind: "bot_challenge"; title: string | null; httpStatus: number | null }
  /**
   * The page now sends visitors to a sign-in page it didn't before. Its other
   * diffs (canonical, final URL, headings, links, screenshot) all describe the
   * login screen, so this one signal replaces them.
   */
  | { kind: "login_wall"; previous: string | null; current: string }
  | { kind: "final_url"; previous: string; current: string }
  | { kind: "redirect_appeared"; hops: number }
  | { kind: "title"; previous: string | null; current: string | null }
  | { kind: "meta_description"; previous: string | null; current: string | null }
  | {
      kind: "canonical";
      previous: string | null;
      current: string | null;
      /**
       * The new canonical points at the page itself (self-referencing). That
       * is the normal, healthy state, so arriving at it is good news, not a
       * HIGH alert. Optional so older callers keep the previous behaviour.
       */
      matchesPage?: boolean;
    }
  | { kind: "robots"; previous: string | null; current: string | null }
  | { kind: "h1"; previous: string[]; current: string[] }
  | { kind: "content_text" }
  | { kind: "content_dom" }
  /** `added`: new internal links on the same page. A list that swapped its links has not lost any. */
  | { kind: "internal_links_removed"; count: number; total: number; added?: number }
  /** Links that were on every monitored page and are now on none: a menu or footer entry. */
  | { kind: "menu_links_removed"; urls: string[]; pages: number }
  | { kind: "internal_links_added"; count: number }
  // Site-wide grouped broken-link report (spec §20): the resulting change
  // event carries no monitored page - the same link may break on many pages.
  | {
      kind: "broken_links";
      count: number;
      /** Unique internal links whose status was actually checked this scan. */
      totalChecked: number;
      /** Worst offenders first: {url, status (0 = unreachable), pages linking to it}. */
      samples: Array<{ url: string; status: number; pages: number }>;
    }
  /** `vital`: losing it costs data or money (analytics, pixels, payments). Known services default to true. */
  | { kind: "script_removed"; domain: string; service: string | null; vital?: boolean }
  | { kind: "script_added"; domain: string; service: string | null; isThirdParty: boolean }
  | { kind: "page_weight"; previousBytes: number; currentBytes: number }
  | { kind: "request_count"; previous: number; current: number }
  | { kind: "response_time"; previousMs: number; currentMs: number }
  | {
      kind: "visual_diff";
      percentage: number;
      /**
       * Raw positional pixel difference, when the caller has it. Under 1% of
       * pixels changed in place means the page looks the same; whatever the
       * content score says is an artefact, so severity is capped at LOW.
       */
      pixelPercentage?: number;
      /**
       * The page was redesigned, not edited: the screenshot, the visible text
       * and the markup all changed at once (see isPageRedesign in
       * @mykavo/comparison-engine). Never scored below HIGH.
       */
      redesign?: boolean;
    }
  /** Most of the compared pages were redesigned in one go - one headline event. */
  | { kind: "site_redesign"; pages: number; total: number }
  // Site-level robots.txt / sitemap regressions (spec §19 family). These are
  // website-wide signals - the resulting change events carry no monitored page.
  | { kind: "robots_txt_removed"; previousStatus: number; currentStatus: number | null }
  | {
      kind: "robots_txt_changed";
      /** True when there was no readable robots.txt before (appeared vs changed). */
      appeared: boolean;
      /** True when the NEW content blocks all crawlers and the old one did not. */
      newlyBlocksAll: boolean;
      previous: string | null;
      current: string | null;
    }
  | {
      kind: "ai_crawlers_blocked";
      /** Newly blocked crawlers, e.g. "GPTBot (OpenAI)". */
      crawlers: string[];
      /** True when a crawler that feeds AI answers people see is among them. */
      highImpact: boolean;
    }
  | { kind: "ai_crawlers_unblocked"; crawlers: string[] }
  | { kind: "llms_txt_removed"; currentStatus: number | null }
  | { kind: "llms_txt_appeared" }
  | { kind: "llms_txt_changed" }
  | { kind: "sitemap_removed"; sitemapUrl: string; currentStatus: number | null }
  | { kind: "sitemap_url_count"; previous: number; current: number; sitemapUrl: string }
  | { kind: "sitemap_content_changed"; sitemapUrl: string }
  // Platform (plugin/theme/core) attribution. Grouped on purpose: a site with
  // twenty auto-updating plugins would otherwise produce twenty events every
  // week, and the point of these is to explain other changes, not to become
  // noise of their own.
  | {
      kind: "platform_updates";
      components: Array<{ name: string; kind: PlatformComponentKind; previous: string; current: string }>;
    }
  | {
      kind: "platform_components_added";
      components: Array<{ name: string; kind: PlatformComponentKind; version: string }>;
    }
  | {
      kind: "platform_components_removed";
      components: Array<{ name: string; kind: PlatformComponentKind; version: string }>;
    }
  | { kind: "platform_theme_switched"; previous: string; current: string }
  // Conversion elements (spec §23, Phase 9)
  | { kind: "element_missing"; name: string; importance: ElementImportance }
  | { kind: "element_hidden"; name: string; importance: ElementImportance }
  | { kind: "element_appeared"; name: string; importance: ElementImportance }
  | {
      kind: "element_text_changed";
      name: string;
      importance: ElementImportance;
      previous: string | null;
      current: string | null;
    }
  | {
      kind: "element_href_changed";
      name: string;
      importance: ElementImportance;
      previous: string | null;
      current: string | null;
    };

export interface ScoredChange {
  category: ChangeCategory;
  changeType: string;
  severity: Severity;
  title: string;
  description: string;
  previousValue: string | null;
  currentValue: string | null;
  /** Whether this change should trigger an immediate notification (spec §27). */
  notify: boolean;
}

function fmt(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return "-";
  return String(v);
}

/**
 * The robots meta directives that hold something back from search engines.
 * "index", "follow", "max-snippet:-1", "max-image-preview:large" and the like
 * only spell out the default, so adding or removing them changes nothing.
 */
function robotsLimits(v: string | null): Set<string> {
  const out = new Set<string>();
  for (const raw of (v ?? "").toLowerCase().split(",")) {
    const d = raw.replace(/\s+/g, "");
    if (d === "none") out.add("noindex").add("nofollow");
    else if (/^(noindex|nofollow|nosnippet|noarchive|noimageindex|max-snippet:0|max-image-preview:none|unavailable_after:.+)$/.test(d)) out.add(d);
  }
  return out;
}

function pctDelta(previous: number, current: number): number {
  if (previous <= 0) return current > 0 ? Infinity : 0;
  return ((current - previous) / previous) * 100;
}

/**
 * Resolve a signal into a scored change, or `null` when the signal is below
 * the meaningful threshold (e.g. a tiny performance wobble). Immediate
 * notification is reserved for CRITICAL and HIGH (spec §27).
 */
export function scoreChange(signal: ChangeSignal): ScoredChange | null {
  switch (signal.kind) {
    case "http_status": {
      const wasOk = signal.previous >= 200 && signal.previous < 400;
      const nowError = signal.current >= 400;
      const recovered = signal.previous >= 400 && signal.current >= 200 && signal.current < 400;
      if (recovered) {
        // Good news, and only ever seen against a baseline captured while the
        // page was broken - which re-raised this as HIGH on every scan until
        // someone re-approved. Recorded, never emailed.
        return finalize({
          category: "AVAILABILITY",
          changeType: "http_status_recovered",
          severity: "LOW",
          title: `Page is reachable again (HTTP ${signal.previous} → ${signal.current})`,
          description: `The approved baseline was captured while this page returned HTTP ${signal.previous}; it now loads normally. MyKavo has made the working page its new baseline, so from now on changes are compared against it. Nothing to do unless the page looks wrong.`,
          previousValue: fmt(signal.previous),
          currentValue: fmt(signal.current),
        });
      }
      const severity: Severity = wasOk && nowError ? "CRITICAL" : "HIGH";
      return finalize({
        category: "AVAILABILITY",
        changeType: "http_status_changed",
        severity,
        title: `HTTP status changed ${signal.previous} → ${signal.current}`,
        description:
          nowError && wasOk
            ? `The page now returns HTTP ${signal.current}. Visitors and crawlers can no longer load it.`
            : `The HTTP status changed from ${signal.previous} to ${signal.current}.`,
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });
    }

    case "bot_challenge":
      return finalize({
        category: "AVAILABILITY",
        changeType: "bot_challenge",
        severity: "MEDIUM",
        title: "Scan was blocked by bot protection",
        description: `MyKavo was shown a bot-protection check${signal.title ? ` ("${signal.title}")` : ""} instead of the page, so this page could not be compared this time. Real visitors usually pass it automatically. If this repeats, allow MyKavo's scanner in your firewall or CDN bot settings.`,
        previousValue: "Page",
        currentValue: signal.httpStatus === null ? "Challenge page" : `Challenge page (HTTP ${signal.httpStatus})`,
      });

    case "login_wall":
      return finalize({
        category: "AVAILABILITY",
        changeType: "login_wall",
        severity: "HIGH",
        title: "Page now redirects to a sign-in page",
        description:
          "Visitors who aren't signed in are sent to a login screen instead of this page. If the page should be public, check its access settings or membership plugin. If it was always meant to be private, remove it from monitoring.",
        previousValue: signal.previous ?? "Page",
        currentValue: signal.current,
      });

    case "final_url":
      return finalize({
        category: "AVAILABILITY",
        changeType: "final_url_changed",
        severity: "HIGH",
        title: "Final URL changed",
        description:
          "After following redirects, this page now resolves to a different URL. A redirect may have been added or changed.",
        previousValue: signal.previous,
        currentValue: signal.current,
      });

    case "redirect_appeared":
      return finalize({
        category: "AVAILABILITY",
        changeType: "redirect_appeared",
        severity: "MEDIUM",
        title: "New redirect detected",
        description: `The page now redirects (${signal.hops} hop${signal.hops === 1 ? "" : "s"}) before resolving.`,
        previousValue: "No redirect",
        currentValue: `${signal.hops} redirect${signal.hops === 1 ? "" : "s"}`,
      });

    case "title": {
      const removed = !signal.current && !!signal.previous;
      return finalize({
        category: "SEO",
        changeType: removed ? "title_removed" : "title_changed",
        severity: removed ? "HIGH" : "MEDIUM",
        title: removed ? "Title tag removed" : "Title tag changed",
        description: removed
          ? "The page no longer has a title tag. This hurts search visibility."
          : "The page title changed. Confirm this was intentional - titles affect rankings and click-through.",
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });
    }

    case "meta_description": {
      const removed = !signal.current && !!signal.previous;
      return finalize({
        category: "SEO",
        changeType: removed ? "meta_description_removed" : "meta_description_changed",
        severity: removed ? "MEDIUM" : "LOW",
        title: removed ? "Meta description removed" : "Meta description changed",
        description: removed
          ? "The meta description was removed. Search engines will generate their own snippet."
          : "The meta description changed.",
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });
    }

    case "canonical": {
      const removed = !signal.current && !!signal.previous;
      const added = !signal.previous && !!signal.current;
      if (added || (!removed && signal.matchesPage)) {
        return finalize({
          category: "SEO",
          changeType: added ? "canonical_added" : "canonical_now_self",
          severity: signal.matchesPage ? "LOW" : "MEDIUM",
          title: added
            ? "Canonical URL added"
            : "Canonical URL now points at this page",
          description: signal.matchesPage
            ? "The page now declares itself as its canonical URL - the standard, healthy setup."
            : "The page now declares a canonical URL where it had none. Check it points at the right page.",
          previousValue: fmt(signal.previous),
          currentValue: fmt(signal.current),
        });
      }
      return finalize({
        category: "SEO",
        changeType: removed ? "canonical_removed" : "canonical_changed",
        severity: "HIGH",
        title: removed ? "Canonical URL removed" : "Canonical URL changed",
        description: removed
          ? "The canonical link was removed. This can cause duplicate-content issues."
          : "The canonical URL changed, which can redirect ranking signals to a different page.",
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });
    }

    case "robots": {
      const before = robotsLimits(signal.previous);
      const after = robotsLimits(signal.current);
      if (before.size === after.size && [...before].every((d) => after.has(d))) return null;
      const becameNoindex = !before.has("noindex") && after.has("noindex");
      const leftNoindex = before.has("noindex") && !after.has("noindex");
      return finalize({
        category: "SEO",
        changeType: becameNoindex ? "robots_noindex" : "robots_changed",
        severity: becameNoindex ? "CRITICAL" : "MEDIUM",
        title: becameNoindex
          ? "Page changed to noindex"
          : leftNoindex
            ? "Page is indexable again"
            : "Robots meta changed",
        description: becameNoindex
          ? "The robots meta now contains noindex. Search engines will drop this page from their index."
          : "The robots meta directive changed.",
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });
    }

    case "h1": {
      const removed = signal.current.length === 0 && signal.previous.length > 0;
      return finalize({
        category: "SEO",
        changeType: removed ? "h1_removed" : "h1_changed",
        severity: removed ? "HIGH" : "MEDIUM",
        title: removed ? "H1 heading removed" : "H1 heading changed",
        description: removed
          ? "The page no longer has an H1 heading."
          : "The main H1 heading text changed.",
        previousValue: signal.previous.join(" · ") || "-",
        currentValue: signal.current.join(" · ") || "-",
      });
    }

    case "content_text":
      return finalize({
        category: "CONTENT",
        changeType: "text_changed",
        severity: "LOW",
        title: "Page content changed",
        description: "The visible text content of the page changed.",
        previousValue: null,
        currentValue: null,
      });

    // Markup that moved while every word stayed the same. Nobody could act on
    // it: a visible layout change is reported by the screenshot comparison.
    case "content_dom":
      return null;

    case "internal_links_removed": {
      // What matters is links LOST. A "latest posts" or product list swaps its
      // links all the time: in production one page was HIGH eleven times in a
      // week while its number of links had gone up from 42 to 76.
      const lost = signal.count - (signal.added ?? 0);
      const share = signal.total > 0 ? lost / signal.total : 0;
      if (lost < 5 || share < 0.1) return null;
      const severity: Severity = lost >= 20 || (lost >= 10 && share > 0.3) ? "HIGH" : "MEDIUM";
      return finalize({
        category: "LINKS",
        changeType: "internal_links_removed",
        severity,
        title: `${lost} fewer internal links`,
        description: `The page had ${signal.total} internal links and now has ${signal.total - lost}. Navigation or content links may have been removed.`,
        previousValue: `${signal.total} internal links`,
        currentValue: `${signal.total - lost} internal links`,
      });
    }

    case "menu_links_removed": {
      if (signal.urls.length === 0) return null;
      const paths = signal.urls.map(linkPath);
      const one = paths.length === 1;
      return finalize({
        category: "LINKS",
        changeType: "menu_links_removed",
        severity: "MEDIUM",
        title: one ? `${paths[0]} is no longer linked from any page` : `${paths.length} links gone from every page`,
        description: `${one ? `The link to ${paths[0]} was` : `Links to ${paths.slice(0, 5).join(", ")}${paths.length > 5 ? ` and ${paths.length - 5} more` : ""} were`} on all ${signal.pages} monitored pages and ${one ? "is" : "are"} now on none of them. This usually means a menu or footer entry was removed.`,
        previousValue: `On all ${signal.pages} pages`,
        currentValue: paths.join(", "),
      });
    }

    case "broken_links": {
      const severity: Severity = signal.count >= 5 ? "HIGH" : "MEDIUM";
      const plural = signal.count === 1 ? "" : "s";
      const examples = signal.samples
        .slice(0, 3)
        .map((s) => `${linkPath(s.url)} (${s.status === 0 ? "unreachable" : `HTTP ${s.status}`})`)
        .join(", ");
      return finalize({
        category: "LINKS",
        changeType: "internal_links_broken",
        severity,
        title: `${signal.count} broken internal link${plural} detected`,
        description: `${signal.count} internal link${plural} now return${signal.count === 1 ? "s" : ""} an error (${signal.totalChecked} unique link${signal.totalChecked === 1 ? "" : "s"} checked)${examples ? `: ${examples}` : ""}. Visitors following ${signal.count === 1 ? "it" : "them"} hit a dead end.`,
        previousValue: "No broken links in baseline",
        currentValue: `${signal.count} broken link${plural}`,
      });
    }

    // New links are what publishing looks like. This was the most common
    // event in production (259 in 60 days) and nobody ever acted on one.
    case "internal_links_added":
      return null;

    case "script_removed": {
      const important = signal.service !== null && signal.vital !== false;
      return finalize({
        category: "SCRIPT",
        changeType: "script_removed",
        severity: important ? "HIGH" : "LOW",
        title: signal.service
          ? `${signal.service} script disappeared`
          : "Third-party script removed",
        description: signal.service
          ? `The ${signal.service} script is no longer loaded.${important ? " If unintended, this can break analytics, payments, or tracking." : ""}`
          : `A script from ${signal.domain} is no longer loaded.`,
        previousValue: signal.service ?? signal.domain,
        currentValue: "-",
      });
    }

    case "script_added": {
      const unknownThirdParty = signal.isThirdParty && !signal.service;
      return finalize({
        category: "SCRIPT",
        changeType: "script_added",
        severity: unknownThirdParty ? "MEDIUM" : "LOW",
        title: signal.service
          ? `${signal.service} script added`
          : unknownThirdParty
            ? "Unknown third-party script added"
            : "Script added",
        description: unknownThirdParty
          ? `A new third-party script from ${signal.domain} was added. Verify it is expected - unexpected scripts can indicate a compromise.`
          : `A new script${signal.service ? ` (${signal.service})` : ""} from ${signal.domain} was added.`,
        previousValue: "-",
        currentValue: signal.service ?? signal.domain,
      });
    }

    case "page_weight": {
      const delta = pctDelta(signal.previousBytes, signal.currentBytes);
      if (delta <= 20) return null; // only regressions beyond +20% matter (spec §22)
      // Percentages alone over-alert on light pages: 25 KB -> 55 KB is +120%
      // and was a HIGH alert, yet 30 KB is noise on any connection. The
      // spec's bands still apply, but only above an absolute floor.
      const grewBy = signal.currentBytes - signal.previousBytes;
      const severity: Severity =
        grewBy < PAGE_WEIGHT_MEDIUM_MIN_BYTES
          ? "LOW"
          : delta > 50 && grewBy >= PAGE_WEIGHT_HIGH_MIN_BYTES
            ? "HIGH"
            : "MEDIUM";
      return finalize({
        category: "PERFORMANCE",
        changeType: "page_weight_increased",
        severity,
        title: `Page weight increased ${Math.round(delta)}%`,
        description: `The total weight of the page and the resources it loads grew from ${kb(signal.previousBytes)} to ${kb(signal.currentBytes)}.`,
        previousValue: kb(signal.previousBytes),
        currentValue: kb(signal.currentBytes),
      });
    }

    case "request_count": {
      const delta = pctDelta(signal.previous, signal.current);
      if (delta <= 25) return null; // spec §22
      return finalize({
        category: "PERFORMANCE",
        changeType: "request_count_increased",
        severity: "MEDIUM",
        title: `Request count increased ${Math.round(delta)}%`,
        description: `The page now makes ${signal.current} requests, up from ${signal.previous}.`,
        previousValue: String(signal.previous),
        currentValue: String(signal.current),
      });
    }

    case "response_time": {
      const delta = pctDelta(signal.previousMs, signal.currentMs);
      // Single-scan response time is noisy; only flag large, absolute jumps.
      if (delta <= 50 || signal.currentMs < 1000) return null;
      return finalize({
        category: "PERFORMANCE",
        changeType: "response_time_increased",
        severity: "LOW",
        title: `Response time increased ${Math.round(delta)}%`,
        description: `Server response time rose from ${signal.previousMs}ms to ${signal.currentMs}ms. Confirm across multiple scans before acting.`,
        previousValue: `${signal.previousMs}ms`,
        currentValue: `${signal.currentMs}ms`,
      });
    }

    case "visual_diff": {
      // Severity follows the SMALLER of the two measures. The content score
      // overstates a narrow change (a sidebar, an ad slot or a video thumbnail
      // marks every row it crosses as changed); the pixel score overstates a
      // shift (one new paragraph moves every pixel below it). A real redesign
      // is large on both. Production: CRITICAL alerts with 1.7% of pixels
      // changed, all from the content score alone.
      const p =
        signal.pixelPercentage === undefined
          ? signal.percentage
          : Math.min(signal.percentage, signal.pixelPercentage);
      if (signal.redesign) {
        return finalize({
          category: "VISUAL",
          changeType: "page_redesigned",
          // A redesign always reaches the inbox. Deliberate or not, the page a
          // client approved is gone, and that is exactly what MyKavo is for.
          severity: p >= 30 ? "CRITICAL" : "HIGH",
          title: `Page redesigned - ${p.toFixed(0)}% of the page changed`,
          description:
            "The layout, the visible text and the page structure all changed at once. This page no longer looks like its approved baseline. If the redesign was intended, approve it as the new baseline; if not, something replaced the page.",
          previousValue: "Baseline design",
          currentValue: `${p.toFixed(1)}% changed`,
        });
      }
      if (p < 1) return null; // 0-1% ignored (spec §18)
      // HIGH starts at 20% (spec §26). At 15% it emailed people about an edited
      // section: 17 of 20 HIGH visual alerts in production were 15-20%, each
      // on a page whose text had been edited in the same scan.
      const severity: Severity =
        p >= 30 ? "CRITICAL" : p >= 20 ? "HIGH" : p >= 5 ? "MEDIUM" : "LOW";
      return finalize({
        category: "VISUAL",
        changeType: "visual_difference",
        severity,
        title: `Visual difference of ${p.toFixed(1)}% detected`,
        description: `The page screenshot differs from the baseline by ${p.toFixed(1)}% of pixels.`,
        previousValue: "Baseline screenshot",
        currentValue: `${p.toFixed(1)}% changed`,
      });
    }

    case "site_redesign":
      return finalize({
        category: "VISUAL",
        changeType: "site_redesigned",
        severity: "CRITICAL",
        title: `Website redesigned - ${signal.pages} of ${signal.total} pages look completely different`,
        description: `${signal.pages} of the ${signal.total} monitored pages changed layout, text and structure in the same scan. This looks like a new theme, a rebuild or a replaced site. Review the pages below, then approve the new design as the baseline or roll back.`,
        previousValue: "Approved design",
        currentValue: `${signal.pages} of ${signal.total} pages redesigned`,
      });

    case "robots_txt_removed":
      return finalize({
        category: "SEO",
        changeType: "robots_txt_removed",
        severity: "MEDIUM",
        title: "robots.txt no longer reachable",
        description: `robots.txt previously returned HTTP ${signal.previousStatus} but is now ${
          signal.currentStatus === null
            ? "unreachable"
            : signal.currentStatus < 300
              ? "returning a web page instead of the file"
              : `returning HTTP ${signal.currentStatus}`
        }. Crawlers fall back to crawling everything, and declared sitemaps are no longer advertised.`,
        previousValue: `HTTP ${signal.previousStatus}`,
        currentValue: signal.currentStatus === null ? "Unreachable" : `HTTP ${signal.currentStatus}`,
      });

    case "ai_crawlers_blocked": {
      const list = signal.crawlers.join(", ");
      const many = signal.crawlers.length > 1;
      return finalize({
        category: "SEO",
        changeType: "ai_crawlers_blocked",
        severity: signal.highImpact ? "HIGH" : "MEDIUM",
        title: `robots.txt now blocks AI crawler${many ? "s" : ""}: ${list}`,
        description: `robots.txt changed and now keeps ${list} out of the whole site. ${
          signal.highImpact
            ? "These are the crawlers ChatGPT, Claude and Perplexity use to read pages for their answers, so the site will stop being found and cited there."
            : "These collect data for AI models; blocking them is sometimes deliberate, so check it was intended."
        } This often happens by accident - a security plugin, a CDN "block AI bots" setting or a theme update rewriting robots.txt.`,
        previousValue: "Allowed",
        currentValue: `Blocked: ${list}`,
      });
    }

    case "ai_crawlers_unblocked": {
      const list = signal.crawlers.join(", ");
      return finalize({
        category: "SEO",
        changeType: "ai_crawlers_unblocked",
        severity: "LOW",
        title: `robots.txt now allows AI crawler${signal.crawlers.length > 1 ? "s" : ""}: ${list}`,
        description: `${list} can read the site again, so it can appear in AI answers once they revisit.`,
        previousValue: `Blocked: ${list}`,
        currentValue: "Allowed",
      });
    }

    case "llms_txt_removed":
      return finalize({
        category: "SEO",
        changeType: "llms_txt_removed",
        severity: "MEDIUM",
        title: "llms.txt is no longer reachable",
        description: `/llms.txt used to answer, but now ${
          signal.currentStatus === null
            ? "does not respond"
            : signal.currentStatus >= 200 && signal.currentStatus < 300
              ? "returns a web page instead of the file"
              : `returns HTTP ${signal.currentStatus}`
        }. AI assistants lose the curated summary of the site they were reading.`,
        previousValue: "Available",
        currentValue: signal.currentStatus === null ? "No response" : `HTTP ${signal.currentStatus}`,
      });

    case "llms_txt_appeared":
      return finalize({
        category: "SEO",
        changeType: "llms_txt_appeared",
        severity: "INFO",
        title: "llms.txt added",
        description: "The site now publishes /llms.txt, a summary written for AI assistants.",
        previousValue: "Missing",
        currentValue: "Available",
      });

    case "llms_txt_changed":
      return null; // An edited file, still there: nothing to act on.

    case "robots_txt_changed": {
      if (signal.newlyBlocksAll) {
        return finalize({
          category: "SEO",
          changeType: "robots_txt_blocks_all",
          severity: "CRITICAL",
          title: "robots.txt now blocks all crawlers",
          description:
            "The robots.txt file now contains a `User-agent: *` group with `Disallow: /`. Every search engine crawler is blocked from the entire site - pages will drop out of search results.",
          previousValue: clip(signal.previous),
          currentValue: clip(signal.current),
        });
      }
      return finalize({
        category: "SEO",
        changeType: signal.appeared ? "robots_txt_appeared" : "robots_txt_changed",
        severity: signal.appeared ? "LOW" : "MEDIUM",
        title: signal.appeared ? "robots.txt appeared" : "robots.txt content changed",
        description: signal.appeared
          ? "A robots.txt file is now being served where there was none before. Review its rules - it controls what search engines may crawl."
          : "The robots.txt content changed. Review the new rules - crawl directives affect what search engines index.",
        previousValue: clip(signal.previous),
        currentValue: clip(signal.current),
      });
    }

    case "sitemap_removed":
      return finalize({
        category: "SEO",
        changeType: "sitemap_removed",
        severity: "HIGH",
        title: "Sitemap no longer reachable",
        description: `The sitemap at ${signal.sitemapUrl} previously returned HTTP 200 but is now ${
          signal.currentStatus === null ? "unreachable" : `returning HTTP ${signal.currentStatus}`
        }. Search engines lose their index of the site's pages.`,
        previousValue: "HTTP 200",
        currentValue: signal.currentStatus === null ? "Unreachable" : `HTTP ${signal.currentStatus}`,
      });

    case "sitemap_url_count": {
      const shrank =
        signal.previous >= 10 &&
        signal.current < signal.previous &&
        (signal.previous - signal.current) / signal.previous > 0.5;
      if (shrank) {
        return finalize({
          category: "SEO",
          changeType: "sitemap_shrank",
          severity: "HIGH",
          title: `Sitemap shrank from ${signal.previous} to ${signal.current} URLs`,
          description: `The sitemap at ${signal.sitemapUrl} lost more than half of its URLs. If unintended, a deploy or CMS change may have dropped pages from the sitemap.`,
          previousValue: `${signal.previous} URLs`,
          currentValue: `${signal.current} URLs`,
        });
      }
      return null; // Sitemaps grow and shrink a little all the time.
    }

    case "sitemap_content_changed":
      return null; // Every new post changes it.

    // --- Platform: plugin, theme and core updates ---------------------------
    //
    // Deliberately low severity and never notified on their own. An update is
    // not a problem; it is the EXPLANATION for a problem. Alerting on every
    // plugin bump would train people to ignore MyKavo's email, and the value
    // here is that when a title vanishes in the same scan, the cause is sitting
    // right next to it in the change list.
    case "platform_updates": {
      if (signal.components.length === 0) return null;
      const list = signal.components
        .map((c) => `${c.name} ${c.previous} → ${c.current}`)
        .join(", ");
      const first = signal.components[0];
      const title =
        signal.components.length === 1
          ? `${first.name} updated ${first.previous} → ${first.current}`
          : `${signal.components.length} plugin and theme updates`;
      return finalize({
        category: "PLATFORM",
        changeType: "platform_updates",
        severity: "LOW",
        title,
        description:
          `Detected from the versions on this page's asset URLs: ${list}. ` +
          "If anything else changed in this scan, an update is the most likely cause - check those changes first.",
        previousValue: signal.components.map((c) => `${c.name} ${c.previous}`).join(", "),
        currentValue: signal.components.map((c) => `${c.name} ${c.current}`).join(", "),
      });
    }

    case "platform_components_added": {
      if (signal.components.length === 0) return null;
      const list = signal.components.map((c) => `${c.name} ${c.version}`).join(", ");
      return finalize({
        category: "PLATFORM",
        changeType: "platform_components_added",
        severity: "LOW",
        title:
          signal.components.length === 1
            ? `${signal.components[0].name} is now active on this page`
            : `${signal.components.length} plugins or themes now active on this page`,
        description: `Newly loading assets on this page: ${list}. A plugin was activated, or its assets now load here for the first time.`,
        previousValue: "Not present",
        currentValue: list,
      });
    }

    // A plugin whose assets stopped loading usually means it was deactivated,
    // and whatever it did for the page has stopped happening - a form, a
    // cookie banner, a payment button. MEDIUM, because that is a real change in
    // behaviour rather than a version bump, but not HIGH: it is also what a
    // caching or asset-combining plugin looks like when it is switched on.
    case "platform_components_removed": {
      if (signal.components.length === 0) return null;
      const list = signal.components.map((c) => `${c.name} ${c.version}`).join(", ");
      return finalize({
        category: "PLATFORM",
        changeType: "platform_components_removed",
        severity: "MEDIUM",
        title:
          signal.components.length === 1
            ? `${signal.components[0].name} is no longer loading on this page`
            : `${signal.components.length} plugins or themes no longer loading`,
        description:
          `These stopped loading assets on this page: ${list}. They may have been deactivated - ` +
          "check that whatever they provided (forms, banners, checkout) still works. " +
          "Enabling an asset-combining or caching plugin can also hide them from detection.",
        previousValue: list,
        currentValue: "Not present",
      });
    }

    // A different theme directory is a redesign or a serious accident, and
    // either way nobody should find out about it from a customer.
    case "platform_theme_switched":
      return finalize({
        category: "PLATFORM",
        changeType: "platform_theme_switched",
        severity: "HIGH",
        title: `Theme changed from ${signal.previous} to ${signal.current}`,
        description:
          "This page is being rendered by a different theme than the baseline. " +
          "That is either an intended redesign or an accidental theme switch - the latter usually breaks layout site-wide.",
        previousValue: signal.previous,
        currentValue: signal.current,
      });

    case "element_missing":
      return finalize({
        category: "CONVERSION",
        changeType: "conversion_element_missing",
        severity: byImportance(signal.importance),
        title: `"${signal.name}" is missing`,
        description: `The monitored conversion element "${signal.name}" is no longer on the page. Visitors can't see or use it - this can directly cost signups or sales.`,
        previousValue: "Present",
        currentValue: "Missing",
      });

    case "element_hidden":
      return finalize({
        category: "CONVERSION",
        changeType: "conversion_element_hidden",
        severity: byImportance(signal.importance),
        title: `"${signal.name}" is no longer visible`,
        description: `The monitored conversion element "${signal.name}" is still in the page but hidden from visitors (display, visibility, opacity, or zero size).`,
        previousValue: "Visible",
        currentValue: "Hidden",
      });

    case "element_appeared":
      return finalize({
        category: "CONVERSION",
        changeType: "conversion_element_appeared",
        severity: signal.importance === "CRITICAL" ? "HIGH" : "MEDIUM",
        title: `"${signal.name}" appeared unexpectedly`,
        description: `The monitored element "${signal.name}" was expected to be absent but is now present on the page.`,
        previousValue: "Absent",
        currentValue: "Present",
      });

    case "element_text_changed":
      return finalize({
        category: "CONVERSION",
        changeType: "conversion_element_text_changed",
        severity: signal.importance === "CRITICAL" ? "HIGH" : "MEDIUM",
        title: `"${signal.name}" text changed`,
        description: `The text of the monitored conversion element "${signal.name}" changed. Confirm the call-to-action still reads correctly.`,
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });

    case "element_href_changed":
      return finalize({
        category: "CONVERSION",
        changeType: "conversion_element_href_changed",
        severity: byImportance(signal.importance),
        title: `"${signal.name}" link destination changed`,
        description: `The link target of the monitored conversion element "${signal.name}" changed. A wrong destination can silently break conversions.`,
        previousValue: fmt(signal.previous),
        currentValue: fmt(signal.current),
      });
  }
}

/** Conversion-element severity scaled by the user's declared importance. */
function byImportance(importance: ElementImportance): Severity {
  return importance === "CRITICAL"
    ? "CRITICAL"
    : importance === "IMPORTANT"
      ? "HIGH"
      : "MEDIUM";
}

/** Page-weight growth below this is LOW whatever the percentage (spec §22 noise floor). */
const PAGE_WEIGHT_MEDIUM_MIN_BYTES = 50 * 1024;
/** HIGH needs both >50% and at least this much absolute growth. */
const PAGE_WEIGHT_HIGH_MIN_BYTES = 250 * 1024;

function kb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

/** Compact path form for link URLs in user-facing copy. */
function linkPath(url: string): string {
  try {
    const u = new URL(url);
    return (u.pathname + u.search) || "/";
  } catch {
    return url;
  }
}

/**
 * Clip long text (e.g. robots.txt bodies) for the compact previous/current
 * value fields. Full content travels in the change event's metadata.
 */
function clip(v: string | null, max = 400): string {
  if (v === null || v === "") return "-";
  return v.length > max ? `${v.slice(0, max)}…` : v;
}

/** Attach notification eligibility: immediate for CRITICAL/HIGH (spec §27). */
function finalize(c: Omit<ScoredChange, "notify">): ScoredChange {
  return { ...c, notify: c.severity === "CRITICAL" || c.severity === "HIGH" };
}

import type { Page } from "playwright";
import type { PlatformFingerprint, TechEntry } from "@mykavo/shared";
import type { TagRecheck } from "./delayed-tags";

export type ElementImportance = "NORMAL" | "IMPORTANT" | "CRITICAL";

/** A conversion element to observe on the page (Phase 9). */
export interface MonitoredElementInput {
  /** The MonitoredElement id - used to match baseline vs current results. */
  id: string;
  name: string;
  selector: string;
  importance: ElementImportance;
  expectedExistence: boolean;
  expectedVisibility: boolean;
  expectedText: string | null;
  expectedHref: string | null;
}

/** The observed state of a monitored element on a single scan (Phase 9). */
export interface MonitoredElementCheck extends MonitoredElementInput {
  exists: boolean;
  visible: boolean;
  text: string | null;
  href: string | null;
}

/** What an `inspect` step is told about the page it gets. */
export interface InspectContext {
  /** Requests were cut off by the page budget, so parts of the page may be missing. */
  incomplete: boolean;
}

export interface ScanPageOptions {
  /** Navigation timeout in ms. Default 30_000. */
  timeoutMs?: number;
  /** Post-load settle delay in ms after network quiet. Default 1_000. */
  postLoadDelayMs?: number;
  /** Storage key prefix for artifacts (e.g. "ws/<workspaceId>/scan/<scanId>"). */
  artifactPrefix: string;
  /**
   * Prefix for CONTENT-ADDRESSED screenshots, e.g. "ws/<workspaceId>/shot".
   * The object is stored at `<prefix>/<sha256>.jpg`, so a page that looks
   * identical from one scan to the next is stored once and referenced by
   * every snapshot rather than re-uploaded daily. Omit to keep the legacy
   * one-object-per-scan key under `artifactPrefix`.
   */
  screenshotPrefix?: string;
  /**
   * Looks at the settled page before the screenshot is taken ("Check what
   * customers see"). It must only look: no clicks, typing or navigation.
   */
  inspect?: (page: Page, context: InspectContext) => Promise<void>;
  /** Conversion elements to check on this page (Phase 9). */
  elements?: MonitoredElementInput[];
  /**
   * CSS selectors removed from the DOM before hashing/extraction and absent
   * from the screenshot - excluded from comparison entirely (spec §25).
   * Re-normalized defensively; invalid selectors are skipped per-selector.
   */
  ignoredSelectors?: string[];
  /**
   * CSS selectors covered with a solid block in the screenshot only - * content is still compared (spec §25). Invalid selectors are skipped.
   */
  screenshotMasks?: string[];
  /**
   * Analytics services the page's baseline had, e.g. "Google Analytics". Only
   * when one of them is missing does the scan interact with the page once and
   * wait a bounded time for it (delayed-tags.ts). Omit or leave empty to never.
   */
  expectedTags?: string[];
  /** Longest wait for a missing expected tag, in ms. Default TAG_RECHECK_MS. */
  tagRecheckMs?: number;
}

/** Which per-page budget stopped further requests (scan-page.ts). */
export type PageResourceLimit = "REQUESTS" | "BYTES";

export interface ScannedLink {
  url: string;
  normalizedUrl: string;
  linkType: "INTERNAL" | "EXTERNAL";
}

export interface ScannedScript {
  src: string;
  domain: string;
  isThirdParty: boolean;
}

export interface PageScanResult {
  url: string;
  finalUrl: string;
  httpStatus: number;
  responseTimeMs: number;
  htmlHash: string;
  domHash: string;
  textHash: string;
  /** Visible text line by line (see extract.ts). Kept out of the database. */
  visibleLines: string[];
  screenshotStorageKey: string | null;
  screenshotHash: string | null;
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  h1Values: string[];
  structuredDataHash: string | null;
  /** The page showed a sign-in form and little else (extract.ts). */
  signInScreen: boolean;
  pageWeightBytes: number;
  requestCount: number;
  /**
   * Set when the page hit the request or byte budget and later requests
   * were aborted; the snapshot is then of a partially loaded page. null for
   * every normal page.
   */
  resourceLimit: PageResourceLimit | null;
  links: ScannedLink[];
  scripts: ScannedScript[];
  /** Set only when expected tags were missing and the page was watched for them. */
  tagRecheck: TagRecheck | null;
  /**
   * Plugins, theme and core version read off the page's asset URLs, so an
   * update can be named as the cause of a change. `platform: null` when the
   * page shows no sign of a platform we can read - which is a legitimate,
   * common answer, not a failure.
   */
  platformFingerprint: PlatformFingerprint;
  /**
   * What this page is built with - CMS, framework, host, analytics, payments,
   * support tooling. Unlike platformFingerprint this says something on every
   * site, not only WordPress ones.
   */
  technologies: TechEntry[];
  /** Observed state of each requested monitored element (Phase 9). */
  elements: MonitoredElementCheck[];
}

export class ScanPageError extends Error {
  constructor(
    public readonly code:
      | "UNSAFE_URL"
      | "DNS_FAILURE"
      | "NAVIGATION_TIMEOUT"
      | "NAVIGATION_FAILED"
      | "BROWSER_CRASH"
      | "SCREENSHOT_FAILED"
      | "STORAGE_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "ScanPageError";
  }
}

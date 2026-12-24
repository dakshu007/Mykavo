/**
 * Analytics tags that load late (spec §25: false positives).
 *
 * Many sites hold gtag.js, Tag Manager or a pixel back until the visitor
 * first interacts, or until some seconds after load, so the page is usable
 * sooner. A normal scan never interacts and does not wait that long: it saw
 * no tag and reported "Google Analytics script disappeared" on sites whose
 * analytics worked.
 *
 * So when a tag the page's baseline had is missing, and only then, the page
 * that is already open gets one harmless interaction and a bounded wait.
 *
 * A queued dataLayer / gtag("config") is deliberately NOT accepted as proof:
 * the inline snippet often survives when the loader script is deleted, and
 * then nothing is measured, which is exactly what must still be reported.
 * What counts is the script itself turning up.
 */

import type { Page } from "playwright";
import { identifyScriptService } from "@mykavo/shared";

/** Longest a page is watched for a missing tag. Ends early once all are there. */
export const TAG_RECHECK_MS = 6_000;
const POLL_MS = 250;

/** What came of looking again for missing analytics tags. */
export interface TagRecheck {
  found: string[];
  missing: string[];
}

/** Same document, ignoring the fragment (scrolling can change that). */
function withoutHash(url: string): string {
  return url.split("#", 1)[0] ?? url;
}

/**
 * Watches the open page for the `missing` services and returns the script
 * URLs that turned up for them. Never throws and never outlasts `waitMs`,
 * even when the page has stopped responding. Requests made meanwhile pass
 * the same route handler and egress proxy as the rest of the scan.
 */
export async function waitForDelayedTags(page: Page, missing: readonly string[], waitMs = TAG_RECHECK_MS): Promise<string[]> {
  const startUrl = withoutHash(page.url());
  const found = new Map<string, string>();
  let over = false;

  const watch = async (): Promise<void> => {
    await page.mouse.move(400, 300);
    await page.mouse.move(420, 320);
    await page.mouse.wheel(0, 120);
    while (!over) {
      const seen = await page.evaluate(() => ({
        url: location.href,
        scripts: Array.from(document.querySelectorAll("script[src]"), (s) => (s as HTMLScriptElement).src),
      }));
      // The page moved on by itself: another page's tags say nothing about this one.
      if (over || withoutHash(seen.url) !== startUrl) return;
      for (const src of seen.scripts) {
        const service = identifyScriptService(src);
        if (service !== null && missing.includes(service)) found.set(src, service);
      }
      const services = new Set(found.values());
      if (missing.every((service) => services.has(service))) return;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  };

  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  await Promise.race([watch().catch(() => {}), deadline]);
  over = true;
  clearTimeout(timer);
  return [...found.keys()];
}

/** Pages that may wait in vain for a tag no page of this scan has shown. */
const MAX_VAIN_WAITS = 5;
/** The same, for a tag that did turn up late on another page of this scan. */
const MAX_VAIN_WAITS_ONCE_SEEN = 40;

/**
 * Keeps rechecks cheap within one scan. A tag removed from a whole website is
 * missing on every page, and waiting on all of 500 pages would take the scan
 * past its time limit to learn the same thing. After a few pages waited in
 * vain the rest are taken as scanned.
 */
export class TagRecheckBudget {
  private readonly seen = new Set<string>();
  private readonly vain = new Map<string, number>();

  /** The services still worth waiting for on the next page. */
  worthChecking(services: readonly string[]): string[] {
    return services.filter(
      (s) => (this.vain.get(s) ?? 0) < (this.seen.has(s) ? MAX_VAIN_WAITS_ONCE_SEEN : MAX_VAIN_WAITS),
    );
  }

  record(recheck: TagRecheck | null): void {
    for (const s of recheck?.found ?? []) this.seen.add(s);
    for (const s of recheck?.missing ?? []) this.vain.set(s, (this.vain.get(s) ?? 0) + 1);
  }
}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SafeFetchOptions, SafeFetchResult } from "@mykavo/shared/ssrf";

// Every request the crawler makes must go through safeFetch. The mock serves
// a tiny site and records each call; global fetch is stubbed to fail loudly
// so any unguarded request breaks the test.
const site = vi.hoisted(() => ({
  calls: [] as Array<{ url: string; options: SafeFetchOptions | undefined }>,
  pages: new Map<string, { status: number; body: string; contentType?: string; location?: string }>(),
  blocked: new Set<string>(),
  /** Followed inside safeFetch, as the real one does: address -> where it lands. */
  redirects: new Map<string, string>(),
}));

vi.mock("@mykavo/shared/ssrf", async () => {
  const actual = await vi.importActual<typeof import("@mykavo/shared/ssrf")>("@mykavo/shared/ssrf");
  return {
    ...actual,
    safeFetch: vi.fn(async (url: string, options?: SafeFetchOptions): Promise<SafeFetchResult> => {
      site.calls.push({ url, options });
      if (site.blocked.has(url)) throw new actual.UnsafeUrlError("BLOCKED_IP", "This host resolves to a blocked address.");
      const landed = site.redirects.get(url) ?? url;
      const page = site.pages.get(landed) ?? { status: 404, body: "" };
      const headers = new Headers({ "content-type": page.contentType ?? "text/html" });
      if (page.location) headers.set("location", page.location);
      const wantBody = options?.readBody ? options.readBody(page.status, headers) : true;
      return {
        finalUrl: landed,
        status: page.status,
        headers,
        body: wantBody ? page.body : "",
        bodyBytes: wantBody ? page.body.length : 0,
        redirectChain: [],
        responseTimeMs: 1,
      };
    }),
  };
});

import { runSiteAudit, DEFAULT_LIMITS } from "./crawl";

const ORIGIN = "https://site.example.com";

beforeEach(() => {
  site.calls.length = 0;
  site.pages.clear();
  site.blocked.clear();
  site.redirects.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("unguarded fetch");
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("runSiteAudit egress", () => {
  it("sends robots.txt, sitemaps, llms.txt, pages and probes through safeFetch only", async () => {
    site.pages.set(`${ORIGIN}/robots.txt`, {
      status: 200,
      contentType: "text/plain",
      body: "User-agent: *\nDisallow:\nSitemap: https://site.example.com/sitemap.xml\n",
    });
    site.pages.set(`${ORIGIN}/sitemap.xml`, {
      status: 200,
      contentType: "application/xml",
      body: "<urlset><url><loc>https://site.example.com/about</loc></url></urlset>",
    });
    site.pages.set(`${ORIGIN}/`, {
      status: 200,
      body: '<html><head><title>Home</title></head><body><a href="/about">About</a><a href="https://other.example.org/x">x</a></body></html>',
    });
    site.pages.set(`${ORIGIN}/about`, { status: 200, body: "<html><head><title>About</title></head><body></body></html>" });

    await runSiteAudit(`${ORIGIN}/`, { ...DEFAULT_LIMITS, maxPages: 5, concurrency: 2 });

    const urls = site.calls.map((c) => c.url);
    expect(urls).toContain(`${ORIGIN}/robots.txt`);
    expect(urls).toContain(`${ORIGIN}/sitemap.xml`);
    expect(urls).toContain(`${ORIGIN}/llms.txt`);
    expect(urls).toContain(`${ORIGIN}/`);
    expect(urls).toContain(`${ORIGIN}/about`);
    expect(urls).toContain("https://other.example.org/x");
    expect(fetch).not.toHaveBeenCalled();

    // Every call carries a size cap or skips the body entirely.
    for (const { options } of site.calls) {
      expect(options?.maxBytes !== undefined || options?.readBody !== undefined).toBe(true);
    }
    // Status probes never download bodies and never follow redirects.
    const probe = site.calls.find((c) => c.url === "https://other.example.org/x");
    expect(probe?.options?.followRedirects).toBe(false);
    expect(probe?.options?.readBody?.(200, new Headers())).toBe(false);
  });

  it("reports a page the guard refuses as a fetch error instead of fetching it", async () => {
    site.blocked.add(`${ORIGIN}/`);
    const result = await runSiteAudit(`${ORIGIN}/`, { ...DEFAULT_LIMITS, maxPages: 2 });
    const fetchErrors = result.issues.find((g) => g.checkId === "http-fetch-error");
    expect(fetchErrors?.urls[0]?.url).toBe(`${ORIGIN}/`);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports how far it has got while it crawls", async () => {
    site.pages.set(`${ORIGIN}/`, { status: 200, body: '<html><head><title>Home</title></head><body><a href="/about">About</a></body></html>' });
    site.pages.set(`${ORIGIN}/about`, { status: 200, body: "<html><head><title>About</title></head><body></body></html>" });
    const seen: { pagesCrawled: number; urlsDiscovered: number }[] = [];
    await runSiteAudit(`${ORIGIN}/`, { ...DEFAULT_LIMITS, maxPages: 5, concurrency: 1 }, (p) => seen.push(p));
    expect(seen[0]).toEqual({ pagesCrawled: 0, urlsDiscovered: expect.any(Number) });
    expect(seen.at(-1)).toEqual({ pagesCrawled: 1, urlsDiscovered: 2 });
  });

  const found = (r: Awaited<ReturnType<typeof runSiteAudit>>, checkId: string) =>
    r.issues.find((g) => g.checkId === checkId)?.urls.map((u) => u.url);
  const html = (title: string, body: string) => `<html><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;

  it("counts a page once when a redirect also leads to it", async () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    site.pages.set(`${ORIGIN}/`, { status: 200, body: html("Home", '<a href="/old">Old</a> <a href="/prices">Prices</a>') });
    site.pages.set(`${ORIGIN}/prices`, { status: 200, body: html("Prices", long) });
    site.redirects.set(`${ORIGIN}/old`, `${ORIGIN}/prices`);
    const result = await runSiteAudit(`${ORIGIN}/`, { ...DEFAULT_LIMITS, concurrency: 1 });
    expect(found(result, "http-redirect")).toEqual([`${ORIGIN}/old`]);
    for (const id of ["title-duplicate", "h1-duplicate", "content-duplicate"]) expect(found(result, id)).toBeUndefined();
  });

  it("reports sitemap pages that robots.txt blocks, unless an Allow covers them", async () => {
    site.pages.set(`${ORIGIN}/robots.txt`, { status: 200, contentType: "text/plain", body: "User-agent: *\nDisallow: /journal\nAllow: /journal/open\n" });
    site.pages.set(`${ORIGIN}/sitemap.xml`, {
      status: 200,
      contentType: "application/xml",
      body: ["/", "/journal/secret", "/journal/open"].map((p) => `<url><loc>${ORIGIN}${p}</loc></url>`).join(""),
    });
    site.pages.set(`${ORIGIN}/`, { status: 200, body: html("Home", "") });
    const result = await runSiteAudit(`${ORIGIN}/`, { ...DEFAULT_LIMITS, concurrency: 1 });
    expect(found(result, "sitemap-robots-blocked")).toEqual([`${ORIGIN}/journal/secret`]);
  });
});

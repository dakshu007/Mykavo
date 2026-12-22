import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  pages: {} as Record<string, { status: number; body: string }>,
  statuses: {} as Record<string, { status: number | null; redirectCount?: number; finalUrl?: string; error?: string }>,
}));

vi.mock("@/lib/ask/tools", () => ({
  ok: (v: unknown) => ({ content: JSON.stringify(v), isError: false }),
  fail: (m: string) => ({ content: m, isError: true }),
}));
vi.mock("@/lib/security/ssrf", () => {
  class UnsafeUrlError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    UnsafeUrlError,
    safeFetch: async (url: string) => {
      if (url.includes("10.0.0.1")) throw new UnsafeUrlError("PRIVATE_ADDRESS");
      const page = h.pages[url];
      return { status: page?.status ?? 404, body: page?.body ?? "", finalUrl: url, headers: {} };
    },
  };
});
vi.mock("@/lib/tools/status-check", () => ({
  checkUrlStatus: async (url: string) => Object.assign({ status: 200, finalUrl: url, redirectCount: 0, error: null }, h.statuses[url]),
}));

import { countSections, newestLastmod, runSiteCheckTool, sectionOf, spread } from "@/lib/ask/site-check-tools";

const sitemap = (urls: string[]) =>
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${u}</loc><lastmod>2026-12-0${(u.length % 8) + 1}</lastmod></url>`).join("")}</urlset>`;

beforeEach(() => {
  h.pages = {};
  h.statuses = {};
});

describe("check_sitemap", () => {
  it("counts what the sitemap lists now, following an index, and finds the asked page", async () => {
    h.pages = {
      "https://acme.test/robots.txt": { status: 200, body: "User-agent: *\nSitemap: https://acme.test/index.xml" },
      "https://acme.test/index.xml": { status: 200, body: "<sitemapindex><sitemap><loc>https://acme.test/a.xml</loc></sitemap><sitemap><loc>https://acme.test/b.xml</loc></sitemap></sitemapindex>" },
      "https://acme.test/a.xml": { status: 200, body: sitemap(["https://acme.test/", "https://acme.test/blog/one", "https://acme.test/blog/two"]) },
      "https://acme.test/b.xml": { status: 200, body: sitemap(["https://acme.test/tools/x"]) },
    };
    const r = await runSiteCheckTool("check_sitemap", { url: "https://acme.test/blog/one" });
    expect(r.isError).toBe(false);
    const v = JSON.parse(r.content) as Record<string, unknown>;
    expect(v).toMatchObject({ declaredInRobots: true, totalUrls: 4, complete: true, page: { inSitemap: true } });
    expect(v.sections).toContainEqual({ section: "/blog", urls: 2 });
  });

  it("says so when part of it could not be read", async () => {
    h.pages = {
      "https://acme.test/sitemap.xml": { status: 200, body: "<sitemapindex><sitemap><loc>https://acme.test/gone.xml</loc></sitemap></sitemapindex>" },
    };
    const v = JSON.parse((await runSiteCheckTool("check_sitemap", { url: "https://acme.test/" })).content) as Record<string, unknown>;
    expect(v).toMatchObject({ declaredInRobots: false, totalUrls: 0, complete: false });
  });
});

describe("check_page_links", () => {
  it("reports broken and redirecting links with their text", async () => {
    h.pages["https://acme.test/"] = { status: 200, body: '<a href="/ok">Fine</a><a href="/gone">Old offer</a><a href="/moved">Moved</a>' };
    h.statuses["https://acme.test/gone"] = { status: 404 };
    h.statuses["https://acme.test/moved"] = { status: 200, redirectCount: 1, finalUrl: "https://acme.test/new" };
    const v = JSON.parse((await runSiteCheckTool("check_page_links", { url: "https://acme.test/" })).content) as { counts: unknown; broken: { text: string }[] };
    expect(v.counts).toMatchObject({ working: 1, broken: 1, redirecting: 1 });
    expect(v.broken[0]).toMatchObject({ text: "Old offer" });
  });
});

describe("safety", () => {
  it("refuses addresses that are not public, and empty input", async () => {
    expect((await runSiteCheckTool("check_page_links", { url: "http://10.0.0.1/" })).isError).toBe(true);
    expect((await runSiteCheckTool("check_page_links", {})).isError).toBe(true);
  });
});

describe("helpers", () => {
  it("sorts pages into sections and sums up the tail", () => {
    expect(sectionOf("https://a.test/blog/post")).toBe("/blog");
    expect(sectionOf("https://a.test/pricing")).toBe("top level");
    expect(countSections(["https://a.test/a/1", "https://a.test/a/2", "https://a.test/b/1", "https://a.test/c/1"], 1)).toEqual([
      { section: "/a", urls: 2 },
      { section: "2 other sections", urls: 2 },
    ]);
  });
  it("finds the newest date and ignores ones it cannot read", () => {
    expect(newestLastmod("<lastmod>2026-01-02</lastmod><lastmod>2026-12-20</lastmod><lastmod>soon</lastmod>")).toBe("2026-12-20T00:00:00.000Z");
    expect(newestLastmod("<urlset/>")).toBeNull();
  });
  it("spreads a sample over the whole list", () => {
    expect(spread([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5)).toEqual([0, 2, 4, 6, 8]);
    expect(spread([1, 2], 5)).toEqual([1, 2]);
  });
});

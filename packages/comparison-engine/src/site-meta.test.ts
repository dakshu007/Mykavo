import { describe, expect, it } from "vitest";
import {
  compareSiteMeta,
  siteMetaRecovered,
  parseSitemap,
  robotsBlocksAll,
  type SiteMetaComparable,
} from "./site-meta";

describe("robotsBlocksAll", () => {
  it("detects a full block for all crawlers", () => {
    expect(robotsBlocksAll("User-agent: *\nDisallow: /")).toBe(true);
  });

  it("is case-insensitive and tolerates whitespace/comments", () => {
    // Lenient like real-world parsers: whitespace around ":" still counts.
    expect(
      robotsBlocksAll("# maintenance\nUSER-AGENT:   *   \n DISALLOW :  / # todo"),
    ).toBe(true);
    expect(robotsBlocksAll("# lockdown\nuser-agent: *\ndisallow: /")).toBe(true);
  });

  it("does not flag normal partial disallows", () => {
    expect(robotsBlocksAll("User-agent: *\nDisallow: /admin/\nDisallow: /tmp/")).toBe(false);
    expect(robotsBlocksAll("User-agent: *\nDisallow:")).toBe(false);
  });

  it("does not flag agent-specific blocks", () => {
    expect(robotsBlocksAll("User-agent: BadBot\nDisallow: /")).toBe(false);
  });

  it("handles stacked user-agent lines forming one group", () => {
    expect(robotsBlocksAll("User-agent: BadBot\nUser-agent: *\nDisallow: /")).toBe(true);
  });

  it("respects Allow: / softening the block", () => {
    expect(robotsBlocksAll("User-agent: *\nDisallow: /\nAllow: /")).toBe(false);
  });

  it("finds the block in any group among several", () => {
    const content = "User-agent: Googlebot\nDisallow: /private/\n\nUser-agent: *\nDisallow: /";
    expect(robotsBlocksAll(content)).toBe(true);
  });

  it("returns false for empty or comment-only files", () => {
    expect(robotsBlocksAll("")).toBe(false);
    expect(robotsBlocksAll("# nothing here")).toBe(false);
  });
});

describe("parseSitemap", () => {
  it("counts urlset locs", () => {
    const xml = `<?xml version="1.0"?><urlset xmlns="x"><url><loc>https://a/1</loc></url><url><loc> https://a/2 </loc></url></urlset>`;
    expect(parseSitemap(xml)).toEqual({ kind: "urlset", count: 2 });
  });

  it("lists index children", () => {
    const xml = `<sitemapindex><sitemap><loc>https://a/s1.xml</loc></sitemap><sitemap><loc>https://a/s2.xml</loc></sitemap></sitemapindex>`;
    expect(parseSitemap(xml)).toEqual({
      kind: "index",
      children: ["https://a/s1.xml", "https://a/s2.xml"],
    });
  });

  it("marks non-sitemap content invalid", () => {
    expect(parseSitemap("<html><body>404</body></html>")).toEqual({ kind: "invalid" });
  });
});

function meta(overrides: Partial<SiteMetaComparable>): SiteMetaComparable {
  return {
    robotsTxtStatus: 200,
    robotsTxtContent: "User-agent: *\nDisallow: /admin/",
    robotsTxtHash: "hash-a",
    sitemapUrl: "https://example.com/sitemap.xml",
    sitemapStatus: 200,
    sitemapUrlCount: 100,
    sitemapHash: "map-a",
    ...overrides,
  };
}

describe("compareSiteMeta", () => {
  it("produces nothing on the first capture (no previous)", () => {
    expect(compareSiteMeta([], meta({}))).toEqual([]);
  });

  it("produces nothing when nothing changed", () => {
    expect(compareSiteMeta([meta({})], meta({}))).toEqual([]);
  });

  it("flags robots.txt disappearing", () => {
    const changes = compareSiteMeta([meta({})], meta({ robotsTxtStatus: 404, robotsTxtContent: null, robotsTxtHash: null }));
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("robots_txt_removed");
  });

  it("flags a robots.txt that newly blocks all crawlers as CRITICAL", () => {
    const changes = compareSiteMeta(
      [meta({})],
      meta({ robotsTxtContent: "User-agent: *\nDisallow: /", robotsTxtHash: "hash-b" }),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("robots_txt_blocks_all");
    expect(changes[0].severity).toBe("CRITICAL");
  });

  it("flags ordinary robots.txt edits at lower severity", () => {
    const changes = compareSiteMeta(
      [meta({})],
      meta({ robotsTxtContent: "User-agent: *\nDisallow: /tmp/", robotsTxtHash: "hash-b" }),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("robots_txt_changed");
    expect(changes[0].severity).not.toBe("CRITICAL");
  });

  it("does not re-alert when robots.txt already blocked everything", () => {
    const blocking = "User-agent: *\nDisallow: /";
    const changes = compareSiteMeta(
      [meta({ robotsTxtContent: blocking, robotsTxtHash: "hash-b" })],
      meta({ robotsTxtContent: blocking + "\nDisallow: /tmp/", robotsTxtHash: "hash-c" }),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("robots_txt_changed"); // changed, not blocks_all
  });

  it("flags a vanished sitemap", () => {
    const changes = compareSiteMeta([meta({})], meta({ sitemapStatus: 404, sitemapUrlCount: null, sitemapHash: null }));
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("sitemap_removed");
  });

  it("flags a >50% sitemap shrink when previously substantial", () => {
    const changes = compareSiteMeta([meta({})], meta({ sitemapUrlCount: 12, sitemapHash: "map-b" }));
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("sitemap_shrank");
  });

  it("says nothing about small sitemaps and mild churn", () => {
    const small = compareSiteMeta(
      [meta({ sitemapUrlCount: 4 })],
      meta({ sitemapUrlCount: 1, sitemapHash: "map-b" }),
    );
    expect(small).toEqual([]);
    expect(compareSiteMeta([meta({})], meta({ sitemapUrlCount: 80, sitemapHash: "map-b" }))).toEqual([]);
  });
});

describe("compareSiteMeta - AI crawlers", () => {
  const blockAi = "User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/";

  it("raises HIGH when robots.txt starts blocking ChatGPT and Claude crawlers", () => {
    const changes = compareSiteMeta([meta({})], meta({ robotsTxtContent: blockAi, robotsTxtHash: "hash-b" }));
    const ai = changes.find((c) => c.changeType === "ai_crawlers_blocked");
    expect(ai?.severity).toBe("HIGH");
    expect(ai?.title).toContain("GPTBot (OpenAI)");
    expect(ai?.title).toContain("ClaudeBot (Anthropic)");
    expect(ai?.notify).toBe(true);
  });

  it("is only MEDIUM when just training crawlers are blocked", () => {
    const changes = compareSiteMeta(
      [meta({})],
      meta({ robotsTxtContent: "User-agent: CCBot\nDisallow: /", robotsTxtHash: "hash-b" }),
    );
    expect(changes.find((c) => c.changeType === "ai_crawlers_blocked")?.severity).toBe("MEDIUM");
  });

  it("reports crawlers being let back in, quietly", () => {
    const changes = compareSiteMeta([meta({ robotsTxtContent: blockAi })], meta({ robotsTxtHash: "hash-b" }));
    expect(changes.find((c) => c.changeType === "ai_crawlers_unblocked")?.severity).toBe("LOW");
  });

  it("leaves a full block to the existing CRITICAL alert, without doubling it", () => {
    const changes = compareSiteMeta(
      [meta({})],
      meta({ robotsTxtContent: "User-agent: *\nDisallow: /", robotsTxtHash: "hash-b" }),
    );
    expect(changes.some((c) => c.changeType === "robots_txt_blocks_all")).toBe(true);
    expect(changes.some((c) => c.changeType === "ai_crawlers_blocked")).toBe(false);
  });

  it("counts a robots.txt that disappeared as allowing everyone", () => {
    const changes = compareSiteMeta(
      [meta({ robotsTxtContent: blockAi })],
      meta({ robotsTxtStatus: 404, robotsTxtContent: null, robotsTxtHash: null }),
    );
    expect(changes.some((c) => c.changeType === "ai_crawlers_unblocked")).toBe(true);
  });
});

describe("compareSiteMeta - llms.txt", () => {
  it("raises MEDIUM when llms.txt disappears", () => {
    const changes = compareSiteMeta(
      [meta({ llmsTxtStatus: 200, llmsTxtHash: "l1" })],
      meta({ llmsTxtStatus: 404, llmsTxtHash: null }),
    );
    expect(changes.find((c) => c.changeType === "llms_txt_removed")?.severity).toBe("MEDIUM");
  });

  it("treats an HTML page served at /llms.txt as missing", () => {
    const changes = compareSiteMeta(
      [meta({ llmsTxtStatus: 200, llmsTxtHash: "l1" })],
      meta({ llmsTxtStatus: 200, llmsTxtHash: null }),
    );
    expect(changes.find((c) => c.changeType === "llms_txt_removed")?.description).toContain("web page");
  });

  it("notes a new llms.txt and says nothing about an edited one", () => {
    expect(
      compareSiteMeta([meta({ llmsTxtStatus: 404, llmsTxtHash: null })], meta({ llmsTxtStatus: 200, llmsTxtHash: "l1" }))[0]
        ?.changeType,
    ).toBe("llms_txt_appeared");
    expect(
      compareSiteMeta([meta({ llmsTxtStatus: 200, llmsTxtHash: "l1" })], meta({ llmsTxtStatus: 200, llmsTxtHash: "l2" })),
    ).toEqual([]);
  });

  it("compares nothing when the earlier capture predates llms.txt monitoring", () => {
    expect(compareSiteMeta([meta({})], meta({ llmsTxtStatus: 404, llmsTxtHash: null }))).toEqual([]);
  });
});

describe("compareSiteMeta - answers that say nothing", () => {
  const down = (status: number | null) =>
    meta({ robotsTxtStatus: status, robotsTxtContent: null, robotsTxtHash: null, sitemapStatus: status, sitemapUrlCount: null, sitemapHash: null });

  it("does not believe one failed capture, and reports the second exactly once", () => {
    for (const status of [402, 403, 429, 500, null]) {
      expect(compareSiteMeta([meta({})], down(status))).toEqual([]);
      const second = compareSiteMeta([down(status), meta({})], down(status)).map((c) => c.changeType);
      expect(second.sort()).toEqual(["robots_txt_removed", "sitemap_removed"]);
      expect(compareSiteMeta([down(status), down(status), meta({})], down(status))).toEqual([]);
    }
  });

  it("compares with the last good capture, not with the outage", () => {
    expect(compareSiteMeta([down(503), meta({})], meta({}))).toEqual([]);
    const shrunk = compareSiteMeta([down(503), meta({})], meta({ sitemapUrlCount: 5, sitemapHash: "b" }));
    expect(shrunk.map((c) => c.changeType)).toEqual(["sitemap_shrank"]);
  });

  it("never reads an uncounted sitemap as an empty one", () => {
    const uncounted = meta({ sitemapUrlCount: null, sitemapHash: "b" });
    expect(compareSiteMeta([meta({})], uncounted)).toEqual([]);
    expect(compareSiteMeta([uncounted, meta({})], meta({ sitemapUrlCount: 12, sitemapHash: "c" }))[0]?.changeType).toBe("sitemap_shrank");
  });

  it("says nothing when the whole site is down", () => {
    expect(compareSiteMeta([meta({})], down(404), { siteDown: true })).toEqual([]);
  });

  it("ignores comments and spacing, and does not take a web page for a robots.txt", () => {
    const before = meta({ robotsTxtContent: "User-agent: *\nDisallow: /admin/" });
    expect(compareSiteMeta([before], meta({ robotsTxtContent: "# hello\r\nuser-agent:*\r\n\r\nDisallow:   /admin/ # x\r\n" }))).toEqual([]);
    const page = meta({ robotsTxtContent: "<!DOCTYPE html><html></html>" });
    expect(compareSiteMeta([before], page).map((c) => c.changeType)).toEqual(["robots_txt_removed"]);
    expect(compareSiteMeta([page], { ...page, robotsTxtContent: "<!doctype html><html><b></html>" })).toEqual([]);
  });
});

describe("siteMetaRecovered", () => {
  it("closes a loss only on a clear answer", () => {
    expect(siteMetaRecovered("sitemap_removed", "HTTP 200", meta({}))).toBe(true);
    expect(siteMetaRecovered("sitemap_removed", "HTTP 200", meta({ sitemapStatus: 500 }))).toBe(false);
    expect(siteMetaRecovered("robots_txt_blocks_all", null, meta({}))).toBe(true);
    expect(siteMetaRecovered("robots_txt_blocks_all", null, meta({ robotsTxtContent: "User-agent: *\nDisallow: /" }))).toBe(false);
    expect(siteMetaRecovered("sitemap_shrank", "333 URLs", meta({ sitemapUrlCount: 320 }))).toBe(true);
    expect(siteMetaRecovered("sitemap_shrank", "333 URLs", meta({ sitemapUrlCount: 114 }))).toBe(false);
    expect(siteMetaRecovered("robots_txt_changed", null, meta({}))).toBe(false);
  });
});

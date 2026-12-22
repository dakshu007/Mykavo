import { describe, expect, it } from "vitest";
import { buildKeywordGroups, coverageOf, pageKey, visibleText, type QueryPeriodRow } from "./keyword-board";
import { improvePrompt, pagePath, postPrompt } from "./ui-keywords";

const SITE = "https://www.acme-tools.com";
const row = (query: string, position: number, impressions: number, clicks: number, page = `${SITE}/p`) => ({
  query, page, position, impressions, clicks, ctr: clicks / impressions,
});
const period = (query: string, p: QueryPeriodRow["period"], clicks: number, position: number, impressions = 200): QueryPeriodRow => ({ query, period: p, clicks, impressions, position });

describe("buildKeywordGroups", () => {
  it("puts each search where its fix is", () => {
    const g = buildKeywordGroups(
      [
        row("garden hose reel", 11.2, 900, 6),
        row("hose reel price", 3, 1000, 5),
        row("best hose", 2, 1000, 200),
        row("acme tools", 9, 5000, 4),
        row("acme tools login", 2, 5000, 1),
        row("rare thing", 3, 20, 0),
      ],
      [],
      SITE,
    );
    expect(g.close.map((k) => k.query)).toEqual(["garden hose reel"]);
    // Brand searches, healthy CTR and tiny samples stay out.
    expect(g.unclicked.map((k) => k.query)).toEqual(["hose reel price"]);
    expect(g.unclicked[0]).toMatchObject({ ctrPercent: 0.5, position: 3 });
    expect(g.unclicked[0]!.extraClicks).toBeGreaterThan(0);
  });

  it("finds real drops, not noise, and only searches seen in both periods", () => {
    const rows = ["a big", "b small", "c place", "d new", "e steady"].map((q) => row(q, 5, 200, 20));
    const g = buildKeywordGroups(
      rows,
      [
        period("a big", "PREVIOUS", 40, 3), period("a big", "CURRENT", 10, 5.04),
        period("b small", "PREVIOUS", 3, 3), period("b small", "CURRENT", 1, 3),
        period("c place", "PREVIOUS", 0, 6), period("c place", "CURRENT", 0, 12),
        period("d new", "CURRENT", 9, 3),
        period("e steady", "PREVIOUS", 100, 3), period("e steady", "CURRENT", 90, 3),
      ],
      SITE,
    );
    expect(g.slipping.map((k) => k.query)).toEqual(["a big", "c place"]);
    expect(g.slipping[0]).toMatchObject({ clicks: 10, position: 5, before: { clicks: 40, position: 3 }, extraClicks: null });
    expect(g.slipping[0]).not.toHaveProperty("lost");
  });

  it("counts a search once, on its main page, and names the others", () => {
    const g = buildKeywordGroups([row("hose guide", 3, 800, 2, `${SITE}/a`), row("Hose Guide", 5, 100, 0, `${SITE}/b`)], [], SITE);
    expect(g.unclicked).toHaveLength(1);
    expect(g.unclicked[0]).toMatchObject({ page: `${SITE}/a`, alsoRanking: [`${SITE}/b`] });
  });
});

describe("coverageOf", () => {
  const page = {
    title: "Website monitoring for agencies",
    description: null,
    h1: ["Monitor every site"],
    headings: ["How monitoring works", "Pricing for agencies"],
    body: "We monitor websites for an agency team.",
  };
  it("says where a search's words appear, whatever their ending", () => {
    expect(coverageOf("website monitors", page)).toMatchObject({ title: "all words", h1: "some words", description: "none", missingFromPage: [] });
  });
  it("lists the words the page never uses, ignoring filler", () => {
    expect(coverageOf("how to monitor a shopify website", page).missingFromPage).toEqual(["shopify"]);
  });
  it("wants the words in one heading, not spread over several", () => {
    expect(coverageOf("agencies works", page).aHeading).toBe("some words");
  });
});

describe("pages", () => {
  it("matches a page however it is written", () => {
    expect(pageKey("https://www.acme.com/pricing/")).toBe(pageKey("acme.com/pricing#plans"));
    expect(pageKey("https://acme.com/a")).not.toBe(pageKey("https://acme.com/b"));
    expect(pageKey("http://[bad")).toBeNull();
  });
  it("shows a path, and never throws on a broken escape", () => {
    expect(pagePath("https://acme.com/")).toBe("/");
    expect(pagePath("https://acme.com/a?b=1")).toBe("/a?b=1");
    expect(() => pagePath("https://acme.com/%E0%A4%A")).not.toThrow();
  });
  it("keeps only the words a visitor reads", () => {
    expect(visibleText("<head><title>T</title></head><p>Hi&nbsp;<b>there</b></p><script>var x=1</script><!-- no -->")).toBe("Hi there");
  });
});

describe("questions sent to Kavo", () => {
  const pick = { query: "hose reel", page: `${SITE}/p`, position: 11, impressions: 1200, clicks: 4, ctrPercent: 0.3, extraClicks: 30, alsoRanking: [] };
  it("name the page, the search and the numbers, with no long dashes", () => {
    for (const kind of ["close", "unclicked", "slipping"] as const) {
      const q = improvePrompt({ ...pick, kind, before: { clicks: 40, position: 6 } });
      expect(q).toContain(`${SITE}/p`);
      expect(q).toContain('"hose reel"');
      expect(q).not.toMatch(/[–—]/);
      expect(q.length).toBeLessThan(4000);
    }
    expect(postPrompt(pick, "acme-tools.com")).toContain(`${SITE}/p`);
  });
});

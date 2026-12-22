import { describe, expect, it } from "vitest";
import { buildSeoPlan, comparable, trafficByPage, type AuditForPlan } from "@/lib/ask/seo-plan";
import { fixPrompt, planPrompt, reachLine, scoreLine, sinceLine } from "@/lib/ask/ui-seo";

const audit = (issues: unknown, extra: Partial<AuditForPlan> = {}): AuditForPlan => ({ issues, pagesCrawled: 100, stoppedReason: "completed", ...extra });
const group = (checkId: string, count: number, urls: string[] = []) => ({ checkId, count, urls: urls.map((url) => ({ url })) });
const none = new Map<string, { clicks: number; impressions: number }>();
const order = (issues: unknown, traffic = none) => buildSeoPlan(audit(issues), null, traffic).fixes.map((f) => f.checkId);

describe("the plan's order", () => {
  it("puts errors before warnings before notices, whatever the counts", () => {
    expect(order([group("http-redirect", 100), group("desc-missing", 90), group("title-missing", 1)])).toEqual([
      "title-missing",
      "desc-missing",
      "http-redirect",
    ]);
  });

  it("raises an issue on the pages that bring the visitors", () => {
    const traffic = trafficByPage([
      { page: "https://www.acme.com/pricing/", clicks: 900, impressions: 9000 },
      { page: "https://acme.com/blog/a", clicks: 10, impressions: 100 },
    ]);
    const a = group("title-duplicate", 1, ["https://acme.com/blog/a"]);
    const b = group("desc-missing", 1, ["https://acme.com/pricing"]);
    expect(buildSeoPlan(audit([a, b]), null, traffic).fixes.find((f) => f.checkId === "desc-missing")).toMatchObject({ clicks: 900, impressions: 9000 });
    // Same kind of severity: the busy page wins.
    const warnings = buildSeoPlan(audit([group("h1-missing", 1, ["https://acme.com/blog/a"]), b]), null, traffic).fixes;
    expect(warnings[0]!.checkId).toBe("desc-missing");
  });

  it("never lets a notice outrank an error, even with all the traffic", () => {
    const traffic = trafficByPage([{ page: "https://acme.com/", clicks: 5000, impressions: 50000 }]);
    expect(order([group("http-redirect", 100, ["https://acme.com/"]), group("title-missing", 1)], traffic)[0]).toBe("title-missing");
  });

  it("plays down our own failed requests", () => {
    expect(order([group("http-fetch-error", 40), group("http-4xx", 2)])).toEqual(["http-4xx", "http-fetch-error"]);
  });

  it("counts a page listed twice once, and shows the busiest pages first", () => {
    const traffic = trafficByPage([
      { page: "https://acme.com/a", clicks: 5, impressions: 50 },
      { page: "https://acme.com/b", clicks: 20, impressions: 90 },
    ]);
    const plan = buildSeoPlan(audit([group("title-missing", 3, ["https://acme.com/a", "https://acme.com/a/", "https://acme.com/b"])]), null, traffic);
    expect(plan.fixes[0]).toMatchObject({ clicks: 25, impressions: 140 });
    expect(plan.fixes[0]!.examples[0]!.url).toBe("https://acme.com/b");
  });

  it("is the same for any order of the same issues", () => {
    const issues = [group("title-missing", 3), group("http-4xx", 3), group("desc-missing", 3), group("http-redirect", 3)];
    expect(order(issues)).toEqual(order([...issues].reverse()));
  });

  it("ignores unknown checks and a malformed column", () => {
    expect(order([group("no-such-check", 9), null, { checkId: "http-4xx" }])).toEqual(["http-4xx"]);
    expect(order({ not: "a list" })).toEqual([]);
  });
});

describe("what changed since the audit before", () => {
  const before = audit([group("title-missing", 5), group("http-4xx", 4), group("desc-missing", 2)]);

  it("says what is gone, new, better and worse", () => {
    const plan = buildSeoPlan(audit([group("http-4xx", 6), group("desc-missing", 1), group("h1-missing", 2)]), before, none);
    expect(plan.fixed.map((f) => f.checkId)).toEqual(["title-missing"]);
    const since = Object.fromEntries(plan.fixes.map((f) => [f.checkId, f.since]));
    expect(since).toEqual({ "http-4xx": "worse", "desc-missing": "better", "h1-missing": "new" });
    expect(plan.fixes.find((f) => f.checkId === "http-4xx")!.pagesBefore).toBe(4);
  });

  it("claims nothing when the crawl was blocked or reached far fewer pages", () => {
    for (const now of [audit([], { stoppedReason: "blocked" }), audit([], { pagesCrawled: 60 })]) {
      expect(comparable(now, before)).toBe(false);
      expect(buildSeoPlan(now, before, none).fixed).toEqual([]);
    }
    expect(buildSeoPlan(audit([group("http-4xx", 1)]), null, none).fixes[0]!.since).toBeNull();
  });

  it("does not call a request of ours that worked this time a repair", () => {
    expect(buildSeoPlan(audit([]), audit([group("http-fetch-error", 3)]), none).fixed).toEqual([]);
  });
});

describe("wording", () => {
  const fix = buildSeoPlan(audit([group("title-missing", 1200, ["https://acme.com/a"])]), null, none).fixes[0]!;
  it("reads naturally for one and many", () => {
    expect(reachLine({ pages: 1, clicks: 0, impressions: 0 })).toBe("1 page");
    expect(reachLine({ pages: 12, clicks: 1340, impressions: 9 })).toBe("12 pages with 1,340 Google clicks");
    expect(reachLine({ pages: 2, clicks: 0, impressions: 1 })).toBe("2 pages seen 1 time on Google");
    expect(sinceLine({ since: "better", pages: 1, pagesBefore: 4 })).toBe("Down from 4 pages");
    expect(sinceLine({ since: "same", pages: 1, pagesBefore: 1 })).toBeNull();
    expect(scoreLine(100, 0)).toContain("No errors");
    expect(scoreLine(100, 0, 0)).toBe("Every check passed.");
  });
  it("names the audit and the site in every question, without dashes", () => {
    for (const q of [fixPrompt("acme.com", fix), planPrompt("acme.com")]) {
      expect(q).toContain("MyKavo site audit");
      expect(q).toContain("acme.com");
      expect(q).not.toMatch(/[\u2013\u2014]/);
      expect(q.length).toBeLessThan(2000);
    }
  });
});

import { describe, expect, it } from "vitest";
import { buildBriefing, byUrgency, firstName } from "./briefing";
import type { ChangeListItem, OverviewResponse, OverviewWebsite } from "./types";

const site = (over: Partial<OverviewWebsite> = {}) =>
  ({ id: "w1", name: "Acme", url: "https://acme.test", status: "ACTIVE", health: "up", openChanges: 0, highestOpenSeverity: null, scanInProgress: false, ...over }) as OverviewWebsite;

const change = (over: Partial<ChangeListItem> = {}): ChangeListItem => ({
  id: "c1",
  title: "Title changed",
  severity: "MEDIUM",
  category: "SEO",
  status: "NEW",
  detectedAt: "2026-12-20T10:00:00.000Z",
  websiteId: "w1",
  websiteName: "Acme",
  pagePath: "/",
  ...over,
});

const overview = (websites: OverviewWebsite[], recentChanges: ChangeListItem[] = []) =>
  ({
    workspace: { id: "ws", name: "Agency", role: "OWNER", plan: "pro" },
    stats: { websites: websites.length, pages: 3, baselinedPages: 3, openChanges: websites.reduce((n, w) => n + w.openChanges, 0) },
    websites,
    recentChanges,
  }) as OverviewResponse;

describe("buildBriefing", () => {
  it("invites a new account to add a website", () => {
    const b = buildBriefing(overview([]), "Sam Lee");
    expect(b.greeting).toBe("Hey, Sam!");
    expect(b.summary).toContain("Add your first website");
    expect(b.points).toEqual([]);
  });

  it("says so when nothing needs you", () => {
    expect(buildBriefing(overview([site()]), "Sam").summary).toBe("All quiet. Your website looks stable and nothing needs you.");
    expect(buildBriefing(overview([site(), site({ id: "w2" })]), "").summary).toContain("Your 2 websites look stable");
  });

  it("puts the most serious things first, at most three", () => {
    const b = buildBriefing(
      overview(
        [site({ openChanges: 4 }), site({ id: "w2", name: "North", health: "down" })],
        [change({ id: "a" }), change({ id: "b", severity: "CRITICAL" }), change({ id: "c", severity: "HIGH" }), change({ id: "d", severity: "LOW" })],
      ),
      "Sam",
    );
    expect(b.points.map((p) => p.key)).toEqual(["down:w2", "b", "c"]);
    expect(b.points[0].target).toEqual({ kind: "website", id: "w2" });
    expect(b.summary).toBe("4 changes are waiting on 1 of your 2 websites. Start with these.");
  });

  it("uses the singular for one change on one website", () => {
    expect(buildBriefing(overview([site({ openChanges: 1 })], [change()]), "Sam").summary).toBe("1 change is waiting on your website.");
  });

  it("never uses a long dash", () => {
    const b = buildBriefing(overview([site({ openChanges: 1, health: "down" })], [change({ category: "LINKS" })]), "Sam");
    expect(JSON.stringify(b)).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("helpers", () => {
  it("takes the first name", () => {
    expect(firstName("  Sam   Lee ")).toBe("Sam");
    expect(firstName(undefined)).toBe("");
  });
  it("sorts by severity, then newest", () => {
    const list = [change({ id: "old", severity: "HIGH", detectedAt: "2026-01-01T00:00:00Z" }), change({ id: "new", severity: "HIGH" }), change({ id: "crit", severity: "CRITICAL" })];
    expect([...list].sort(byUrgency).map((c) => c.id)).toEqual(["crit", "new", "old"]);
  });
});

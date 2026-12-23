import { describe, expect, it } from "vitest";
import { buildBriefing, MAX_SITES } from "./briefing";

const site = (id: string, status: "ACTIVE" | "PAUSED" | "ERROR" = "ACTIVE", scanned = true) => ({
  id,
  url: `https://www.${id}.test/`,
  status,
  lastScanAt: scanned ? new Date("2026-12-22T00:00:00Z") : null,
});

describe("buildBriefing", () => {
  it("puts what needs attention first and explains each site's state", () => {
    const b = buildBriefing({
      websites: [site("fine"), site("fresh", "ACTIVE", false), site("busy"), site("broken"), site("offline"), site("asleep", "PAUSED")],
      openChanges: [
        { websiteId: "busy", severity: "MEDIUM", count: 4 },
        { websiteId: "broken", severity: "CRITICAL", count: 1 },
        { websiteId: "broken", severity: "HIGH", count: 2 },
      ],
      downWebsiteIds: ["offline"],
      topChanges: [
        { id: "c1", websiteId: "broken", title: "Page now returns 404", severity: "CRITICAL", detectedAt: new Date(0) },
        { id: "c2", websiteId: "gone", title: "Orphan", severity: "HIGH", detectedAt: new Date(0) },
        { id: "c3", websiteId: "busy", title: "Title changed", severity: "MEDIUM", detectedAt: new Date(0) },
      ],
    });
    expect(b.sites.map((s) => [s.host, s.state, s.open])).toEqual([
      ["offline.test", "down", 0],
      ["broken.test", "critical", 3],
      ["busy.test", "attention", 4],
      ["fresh.test", "waiting", 0],
      ["fine.test", "ok", 0],
      ["asleep.test", "paused", 0],
    ]);
    expect(b).toMatchObject({ totalSites: 6, needAttention: 3 });
    // Each site carries its own worst change, and only that.
    expect(b.sites.map((s) => s.top?.id)).toEqual([undefined, "c1", "c3", undefined, undefined, undefined]);
  });

  it("lists a few sites and counts them all", () => {
    const b = buildBriefing({ websites: Array.from({ length: 20 }, (_, i) => site(`s${i}`)), openChanges: [], downWebsiteIds: [], topChanges: [] });
    expect(b.sites).toHaveLength(MAX_SITES);
    expect(b.totalSites).toBe(20);
  });

  it("carries each site's audit score, and nothing before a first audit", () => {
    const b = buildBriefing({
      websites: [site("scored"), site("zero"), site("unfinished"), site("never")],
      openChanges: [],
      downWebsiteIds: [],
      topChanges: [],
      audits: [
        { websiteId: "scored", healthScore: 82 },
        { websiteId: "zero", healthScore: 0 },
        { websiteId: "unfinished", healthScore: null },
        { websiteId: "someone-else", healthScore: 99 },
      ],
      canApprove: true,
    });
    expect(Object.fromEntries(b.sites.map((s) => [s.id, s.seoScore]))).toEqual({ scored: 82, zero: 0, unfinished: undefined, never: undefined });
    expect(b.canApprove).toBe(true);
    // Nobody can approve unless the route says so.
    expect(buildBriefing({ websites: [], openChanges: [], downWebsiteIds: [], topChanges: [] }).canApprove).toBe(false);
  });
});

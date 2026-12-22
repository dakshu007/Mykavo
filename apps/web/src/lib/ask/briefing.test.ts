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
});

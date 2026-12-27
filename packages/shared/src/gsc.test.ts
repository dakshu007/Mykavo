import { describe, expect, it } from "vitest";
import {
  encryptToken, decryptToken, signOauthState, verifyOauthState,
  mergePeriods, buildOpportunities, gscDate,
  GscAuthError, isGscReauthMessage, searchConsoleSitemapsUrl,
  searchConsoleInsightsUrl, searchConsolePerformanceUrl,
  summarizeSurfaces, summarizeBranded, completeRow,
} from "./gsc";

const KEY = "a".repeat(64);

describe("gsc token crypto", () => {
  it("round-trips and never stores plaintext", () => {
    const stored = encryptToken("ya29.secret-token", KEY);
    expect(stored).not.toContain("secret");
    expect(decryptToken(stored, KEY)).toBe("ya29.secret-token");
  });
  it("rejects tampered ciphertext and wrong keys", () => {
    const stored = encryptToken("tok", KEY);
    expect(() => decryptToken(stored, "b".repeat(64))).toThrow();
    const [iv, data, tag] = stored.split(".");
    expect(() => decryptToken([iv, data.slice(0, -2) + "AA", tag].join("."), KEY)).toThrow();
  });
});

describe("oauth state", () => {
  it("signs and verifies, rejects tampering and expiry", () => {
    const state = signOauthState("web_1", "u1", KEY, 1000);
    expect(verifyOauthState(state, "u1", KEY, 60_000, 2000)).toBe("web_1");
    // Started by somebody else.
    expect(verifyOauthState(state, "u2", KEY, 60_000, 2000)).toBeNull();
    expect(verifyOauthState(state.replace("web_1", "web_2"), "u1", KEY, 60_000, 2000)).toBeNull();
    expect(verifyOauthState(state, "u1", KEY, 60_000, 100_000)).toBeNull();
  });
});

describe("mergePeriods", () => {
  it("computes click and position deltas (negative position = improved)", () => {
    const merged = mergePeriods(
      [{ key: "/a", clicks: 100, impressions: 1000, ctr: 0.1, position: 3.0 }],
      [{ key: "/a", clicks: 80, impressions: 900, ctr: 0.09, position: 5.5 }],
    );
    expect(merged[0].clicksDelta).toBe(20);
    expect(merged[0].positionDelta).toBe(-2.5);
  });
});

describe("buildOpportunities", () => {
  const page = (key: string, over: object) => ({
    key, clicks: 200, impressions: 5000, ctr: 0.04, position: 5, clicksDelta: null, positionDelta: null, ...over,
  });
  it("flags noindex-with-impressions and high-traffic errors as HIGH", () => {
    const out = buildOpportunities(
      [page("/x", {}), page("/y", {})],
      new Map([
        ["/x", { issues: [{ title: "Noindex page", severity: "WARNING" as const, checkId: "noindex-page" }] }],
        ["/y", { issues: [{ title: "4XX page", severity: "ERROR" as const, checkId: "http-4xx" }] }],
      ]),
    );
    expect(out.map((o) => o.priority)).toEqual(["HIGH", "HIGH"]);
  });
  it("flags low CTR at rankable positions and missing descriptions as MEDIUM", () => {
    const out = buildOpportunities(
      [page("/ctr", { ctr: 0.01, position: 8 }), page("/desc", {})],
      new Map([["/desc", { issues: [{ title: "Missing meta description", severity: "WARNING" as const, checkId: "desc-missing" }] }]]),
    );
    expect(out).toHaveLength(2);
    expect(out.every((o) => o.priority === "MEDIUM")).toBe(true);
  });
  it("returns nothing for healthy low-stakes pages", () => {
    expect(buildOpportunities([page("/ok", { impressions: 50 })], new Map())).toEqual([]);
  });
});

describe("gscDate", () => {
  it("formats UTC dates offset by days", () => {
    expect(gscDate(2, new Date("2026-08-03T05:00:00Z"))).toBe("2026-08-01");
  });
});

describe("dead-grant detection (GSC reconnect flow)", () => {
  it("classifies the canonical GscAuthError message as needing reconnect", () => {
    const err = new GscAuthError("invalid_grant");
    expect(err.reauthRequired).toBe(true);
    expect(err.googleError).toBe("invalid_grant");
    expect(isGscReauthMessage(err.message)).toBe(true);
  });

  it("still classifies raw errors written by earlier builds", () => {
    // Rows already in production carry this exact text - they must classify
    // without a migration or backfill.
    expect(isGscReauthMessage("Google token endpoint: invalid_grant")).toBe(true);
    expect(isGscReauthMessage("Google token endpoint: unauthorized_client")).toBe(true);
  });

  it("does not treat transient or unrelated failures as reconnect-worthy", () => {
    expect(isGscReauthMessage("Google token endpoint: 503")).toBe(false);
    expect(isGscReauthMessage("fetch failed")).toBe(false);
    expect(isGscReauthMessage("Search Console API: 429")).toBe(false);
  });

  it("handles a missing lastError", () => {
    expect(isGscReauthMessage(null)).toBe(false);
    expect(isGscReauthMessage(undefined)).toBe(false);
    expect(isGscReauthMessage("")).toBe(false);
  });
});

describe("searchConsoleSitemapsUrl", () => {
  it("links to the property's sitemaps screen in Search Console", () => {
    expect(searchConsoleSitemapsUrl("sc-domain:example.com")).toBe(
      "https://search.google.com/search-console/sitemaps?resource_id=sc-domain%3Aexample.com",
    );
  });
});

const m = (key: string, clicks: number, impressions: number) => ({ key, clicks, impressions, ctr: impressions ? clicks / impressions : 0, position: 5 });

describe("summarizeSurfaces", () => {
  it("orders surfaces, computes CTR and the change in clicks", () => {
    const out = summarizeSurfaces(
      [m("discover", 4, 100), m("web", 120, 4000), m("webMultimodal", 9, 300)],
      [m("web", 100, 3500), m("webMultimodal", 3, 120)],
    );
    expect(out.map((s) => s.type)).toEqual(["web", "webMultimodal", "discover"]);
    expect(out[0]).toMatchObject({ label: "Google Search", clicks: 120, clicksDelta: 20 });
    expect(out[0].ctr).toBeCloseTo(0.03);
    expect(out[1]).toMatchObject({ label: "Lens & Circle to Search", clicksDelta: 6 });
    expect(out[2].clicksDelta).toBeNull();
  });
  it("leaves out a surface with no impressions in either window", () => {
    const out = summarizeSurfaces([m("web", 10, 200), m("discover", 0, 0)], [m("web", 5, 100)]);
    expect(out.map((s) => s.type)).toEqual(["web"]);
  });
  it("keeps a surface that only had traffic last period, at zero", () => {
    const out = summarizeSurfaces([], [m("webMultimodal", 7, 90)]);
    expect(out).toEqual([{ type: "webMultimodal", label: "Lens & Circle to Search", clicks: 0, impressions: 0, ctr: 0, clicksDelta: -7 }]);
  });
});

describe("summarizeBranded", () => {
  it("returns null when Google sent no classification", () => {
    expect(summarizeBranded([], [])).toBeNull();
  });
  it("splits clicks and reports the non-branded change", () => {
    const out = summarizeBranded([m("BRANDED", 30, 100), m("NON_BRANDED", 70, 900)], [m("NON_BRANDED", 50, 700)]);
    expect(out).toEqual({ brandedClicks: 30, nonBrandedClicks: 70, nonBrandedShare: 0.7, nonBrandedDelta: 20 });
  });
  it("has no change without an earlier period", () => {
    expect(summarizeBranded([m("NON_BRANDED", 5, 50)], [])?.nonBrandedDelta).toBeNull();
  });
});

describe("Search Console report links", () => {
  it("encodes the property into the Insights and Performance URLs", () => {
    expect(searchConsoleInsightsUrl("sc-domain:example.com")).toBe(
      "https://search.google.com/search-console/performance/insights?resource_id=sc-domain%3Aexample.com",
    );
    expect(searchConsolePerformanceUrl("https://example.com/")).toBe(
      "https://search.google.com/search-console/performance/search-analytics?resource_id=https%3A%2F%2Fexample.com%2F",
    );
  });
});

describe("completeRow", () => {
  it("fills in what Google leaves out (Discover has no position)", () => {
    expect(completeRow({ keys: ["https://example.com/"], clicks: 3, impressions: 40, ctr: 0.075 })).toEqual({
      keys: ["https://example.com/"], clicks: 3, impressions: 40, ctr: 0.075, position: 0,
    });
    expect(completeRow({ clicks: 1 }).keys).toEqual([]);
  });
});

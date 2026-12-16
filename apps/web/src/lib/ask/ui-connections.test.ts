import { describe, expect, it } from "vitest";
import { abilityOf, connectedSummary, filterConnections, PROVIDER_ABILITIES } from "./ui-connections";
import { modelHint, planBadge } from "./ui-models";
import { monitorHref } from "./ui-sites";
import { parseHiddenSites } from "./ui-prefs";

const rows = [
  { provider: "netlify", name: "Netlify", connection: { accountLabel: "me" } },
  { provider: "vercel", name: "Vercel", connection: null },
  { provider: "github", name: "GitHub", connection: { accountLabel: "@acme" } },
  { provider: "cloudflare", name: "Cloudflare", connection: null },
];
const groups: Record<string, string> = { netlify: "Hosting", vercel: "Hosting", github: "Code", cloudflare: "DNS and CDN" };

describe("connections helpers", () => {
  it("describes every service the server offers", () => {
    for (const p of ["netlify", "vercel", "render", "cloudflare", "github", "gitlab", "wordpress", "shopify", "webflow"]) {
      expect(abilityOf(p)?.reads).toBeTruthy();
    }
    expect(abilityOf("unknown")).toBeNull();
    // UI copy never uses long dashes.
    for (const a of Object.values(PROVIDER_ABILITIES)) expect(`${a.reads}${a.acts ?? ""}`).not.toMatch(/[–—]/);
  });

  it("summarises how many are connected", () => {
    expect(connectedSummary(rows)).toBe("2 of 4 connected");
    expect(connectedSummary(rows.map((r) => ({ ...r, connection: null })))).toBe("None connected yet");
    expect(connectedSummary([])).toBe("");
  });

  it("filters by state and search text", () => {
    const names = (list: typeof rows) => list.map((r) => r.provider);
    expect(names(filterConnections(rows, "", "all"))).toEqual(["netlify", "vercel", "github", "cloudflare"]);
    expect(names(filterConnections(rows, "", "connected"))).toEqual(["netlify", "github"]);
    expect(names(filterConnections(rows, "", "available"))).toEqual(["vercel", "cloudflare"]);
    expect(names(filterConnections(rows, "git", "all"))).toEqual(["github"]);
    expect(names(filterConnections(rows, "hosting", "all", (p) => groups[p]))).toEqual(["netlify", "vercel"]);
    expect(names(filterConnections(rows, "dns", "all"))).toEqual(["cloudflare"]);
    expect(names(filterConnections(rows, "purge cache", "available"))).toEqual(["cloudflare"]);
    expect(names(filterConnections(rows, "zzz", "all"))).toEqual([]);
  });
});

describe("model picker helpers", () => {
  it("hints speed and depth by family", () => {
    expect(modelHint("claude-haiku-5-5")).toEqual({ label: "Fastest", speed: 3, depth: 1 });
    expect(modelHint("claude-sonnet-5-5")?.label).toBe("Balanced");
    expect(modelHint("claude-opus-5-5")?.depth).toBe(3);
    expect(modelHint("something-else")).toBeNull();
  });

  it("names the plan that unlocks a model", () => {
    expect(planBadge("starter")).toBe("Starter");
    expect(planBadge("pro")).toBe("Pro");
    expect(planBadge("free")).toBeNull();
    expect(planBadge(undefined)).toBeNull();
  });
});

describe("watch this site", () => {
  it("links to the add-website wizard with an https address", () => {
    expect(monitorHref("example.com")).toBe("/dashboard/websites/new?url=https%3A%2F%2Fexample.com");
    expect(monitorHref("http://Shop.Example.com/path?x=1")).toBe("/dashboard/websites/new?url=https%3A%2F%2Fshop.example.com");
    expect(monitorHref("  ")).toBe("/dashboard/websites/new");
  });

  it("reads the hidden list defensively", () => {
    expect(parseHiddenSites(null)).toEqual([]);
    expect(parseHiddenSites("{")).toEqual([]);
    expect(parseHiddenSites('["a.com", 3, "b.com"]')).toEqual(["a.com", "b.com"]);
  });
});

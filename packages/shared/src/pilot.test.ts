import { describe, expect, it } from "vitest";
import { PILOT_SPOTS, pilotSpotsLeft, pilotWebsite, spotsLabel } from "./pilot";
import { PLAN_WEBSITE_LIMITS, TRIAL_MAX_WEBSITES, websiteLimitFor } from "./plan-tier";

describe("free Pro offer", () => {
  it("counts down from the real approvals and stops at zero", () => {
    expect(pilotSpotsLeft(0)).toBe(PILOT_SPOTS);
    expect(pilotSpotsLeft(3)).toBe(PILOT_SPOTS - 3);
    expect(pilotSpotsLeft(PILOT_SPOTS + 5)).toBe(0);
    expect(spotsLabel(1)).toBe("1 spot left");
    expect(spotsLabel(9)).toBe("9 spots left");
  });

  it("tidies a website and refuses what is not one", () => {
    expect(pilotWebsite("example.com")).toBe("https://example.com");
    expect(pilotWebsite(" http://www.example.com/shop?x=1#a ")).toBe("http://www.example.com/shop");
    expect(pilotWebsite("example.com:8080")).toBe("https://example.com:8080");
    for (const bad of ["", "hello", "javascript:alert(1)", "ftp://example.com", "https://a:b@example.com", "10.0.0.1", "localhost", "my site.com"]) {
      expect(pilotWebsite(bad)).toBeNull();
    }
  });

  it("gives full Pro, while an old trial keeps its smaller cap", () => {
    expect(websiteLimitFor({ planId: "pro", billedBy: "trial", pilot: true })).toBe(PLAN_WEBSITE_LIMITS.pro);
    expect(websiteLimitFor({ planId: "pro", billedBy: "trial" })).toBe(TRIAL_MAX_WEBSITES);
  });
});

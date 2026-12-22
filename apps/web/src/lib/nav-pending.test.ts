import { describe, expect, it } from "vitest";
import { mayPreload, pathOpenedBy } from "./nav-pending";

describe("pathOpenedBy", () => {
  it("names the dashboard page a click opens", () => {
    expect(pathOpenedBy("/dashboard/scans", "/dashboard")).toBe("/dashboard/scans");
    expect(pathOpenedBy("/dashboard/changes?severity=HIGH", "/dashboard")).toBe("/dashboard/changes");
  });
  it("is null when the page stays the same, so filters never blank the list", () => {
    expect(pathOpenedBy("/dashboard/changes?severity=HIGH", "/dashboard/changes")).toBeNull();
    expect(pathOpenedBy("/dashboard/settings#team", "/dashboard/settings")).toBeNull();
  });
  it("is null for pages outside the dashboard", () => {
    expect(pathOpenedBy("/docs", "/dashboard")).toBeNull();
    expect(pathOpenedBy("https://example.com", "/dashboard")).toBeNull();
  });
});

describe("mayPreload", () => {
  it("never loads an API route ahead of the click", () => {
    expect(mayPreload("/api/billing/checkout?plan=pro")).toBe(false);
  });
  it("only loads our own pages", () => {
    expect(mayPreload("/dashboard/scans")).toBe(true);
    expect(mayPreload("//evil.example")).toBe(false);
    expect(mayPreload("mailto:a@b.c")).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));
vi.mock("@/lib/env", () => ({ env: {} }));

import { noTagInHtml } from "@/lib/ask/tools";

/** Regression, 2026-12-22: Kavo called analytics missing on a site that loads its tag after the first interaction. */
describe("noTagInHtml", () => {
  it("reads a measurement id in the page's data as analytics loaded by a script", () => {
    const r = noTagInHtml('<script>self.__next_f.push([1,"measurementId\\":\\"G-ABC1234567\\""])</script>');
    expect(r.idsInPageData).toEqual(["G-ABC1234567"]);
    expect(r.note).toContain("Treat analytics as installed");
  });
  it("never takes ordinary words for an id, and never says it is missing for sure", () => {
    const r = noTagInHtml("<p>G-FORCE, G-STRINGS and GTM-ROADMAP</p>");
    expect(r.idsInPageData).toEqual([]);
    expect(r.note).toContain("could not be confirmed");
  });
});

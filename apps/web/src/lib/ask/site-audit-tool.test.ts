import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
const findFirst = vi.fn();
vi.mock("@mykavo/database", () => ({
  prisma: {
    website: { findMany: (a: unknown) => findMany(a) },
    siteAudit: { findFirst: (a: unknown) => findFirst(a) },
  },
}));

import { ASK_TOOLS, MAX_RESULT_CHARS, runAskTool } from "@/lib/ask/tools";
import { toolActivityLabel } from "@/lib/ask/tool-labels";
import { auditFixHref, auditFixPrompt } from "@/lib/ask/audit-prompt";

const ctx = { workspaceId: "ws_1" };
const SITES = [
  { id: "site_a", name: "Acme", url: "https://www.acme.com/" },
  { id: "site_b", name: "Blog", url: "https://blog.example.org" },
];

function auditRow(issues: unknown, extra: Record<string, unknown> = {}) {
  return {
    id: "audit_1",
    completedAt: new Date("2026-12-01T10:00:00Z"),
    healthScore: 72,
    pagesCrawled: 120,
    urlsDiscovered: 140,
    errorCount: 9,
    warningCount: 30,
    noticeCount: 12,
    pagesWithErrors: 7,
    stoppedReason: "completed",
    issues,
    ...extra,
  };
}

const ISSUES = [
  { checkId: "http-redirect", count: 40, urls: [{ url: "https://acme.com/old", foundOn: ["https://acme.com/"] }] },
  {
    checkId: "http-4xx",
    count: 3,
    urls: [
      { url: "https://acme.com/a", detail: "404", foundOn: ["https://acme.com/", "https://acme.com/b"] },
      { url: "https://acme.com/c", detail: "404" },
      { url: "https://acme.com/d", detail: "410" },
      { url: "https://acme.com/e", detail: "404" },
    ],
  },
  { checkId: "title-missing", count: 5, urls: [] },
  { checkId: "not-a-real-check", count: 99, urls: [] },
];

beforeEach(() => {
  findMany.mockReset().mockResolvedValue(SITES);
  findFirst.mockReset().mockResolvedValue(auditRow(ISSUES));
});

describe("get_site_audit", () => {
  it("is offered to the model with a website input", () => {
    const tool = ASK_TOOLS.find((t) => t.name === "get_site_audit");
    expect(tool?.input_schema.required).toEqual(["website"]);
  });

  it("reads only the caller's workspace and the latest completed audit", async () => {
    const r = await runAskTool("get_site_audit", { website: "site_a" }, ctx);
    expect(r.isError).toBe(false);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: "ws_1" } }));
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { websiteId: "site_a", status: "COMPLETED" },
        orderBy: { completedAt: "desc" },
      }),
    );
  });

  it("finds the site by domain, with or without scheme and www", async () => {
    for (const website of ["acme.com", "https://www.acme.com/pricing", "ACME"]) {
      findFirst.mockClear();
      const r = await runAskTool("get_site_audit", { website }, ctx);
      expect(r.isError).toBe(false);
      expect(findFirst.mock.calls[0]![0]).toMatchObject({ where: { websiteId: "site_a" } });
    }
  });

  it("never reads a site from another workspace", async () => {
    const r = await runAskTool("get_site_audit", { website: "other_workspace_site" }, ctx);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content).error).toContain("No website in this workspace matches");
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("lists issues most important first, with fixes and capped examples", async () => {
    const r = await runAskTool("get_site_audit", { website: "acme.com" }, ctx);
    const data = JSON.parse(r.content);
    expect(data.audit).toMatchObject({ healthScore: 72, errors: 9, warnings: 30, report: "/dashboard/site-audit/audit_1" });
    // Errors before notices whatever the count, then by pages affected;
    // unknown checks are dropped.
    expect(data.issues.map((i: { issue: string }) => i.issue)).toEqual(["Missing title tag", "4XX page", "3XX redirect"]);
    const broken = data.issues[1];
    expect(broken).toMatchObject({ severity: "ERROR", issue: "4XX page", pages: 3 });
    expect(broken.fix).toBeTruthy();
    expect(broken.examples).toHaveLength(3);
    expect(broken.examples[0]).toEqual({
      url: "https://acme.com/a",
      detail: "404",
      foundOn: ["https://acme.com/", "https://acme.com/b"],
    });
    expect(data.issues.at(-1).severity).toBe("NOTICE");
    expect(data.issues).toHaveLength(3);
  });

  it("says so when the site has no completed audit yet", async () => {
    findFirst.mockResolvedValue(null);
    const r = await runAskTool("get_site_audit", { website: "site_b" }, ctx);
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.content)).toMatchObject({ audit: null, note: expect.stringContaining("no completed Site Audit") });
  });

  it("asks for a specific site when the name is ambiguous", async () => {
    findMany.mockResolvedValue([
      { id: "x", name: "Shop", url: "https://shop-one.com" },
      { id: "y", name: "Shop two", url: "https://shop-two.com" },
    ]);
    const r = await runAskTool("get_site_audit", { website: "shop-" }, ctx);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content).error).toContain("matches several websites");
  });

  it("keeps a huge audit under the size cap as valid, complete JSON", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      checkId: Object.keys({ "http-4xx": 1, "title-missing": 1, "http-redirect": 1 })[i % 3],
      count: 100 - i,
      urls: Array.from({ length: 50 }, (_, j) => ({
        url: `https://acme.com/${"x".repeat(250)}/${i}/${j}`,
        detail: "y".repeat(400),
        foundOn: Array.from({ length: 10 }, () => `https://acme.com/${"z".repeat(280)}`),
      })),
    }));
    findFirst.mockResolvedValue(auditRow(many));
    const r = await runAskTool("get_site_audit", { website: "acme.com" }, ctx);
    expect(r.content.length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    const data = JSON.parse(r.content);
    expect(data.truncated).toBeUndefined();
    expect(data.issues.length).toBeGreaterThan(0);
    expect(data.moreIssues).toBeGreaterThan(0);
  });

  it("tolerates a malformed issues column", async () => {
    findFirst.mockResolvedValue(auditRow({ not: "an array" }));
    const r = await runAskTool("get_site_audit", { website: "acme.com" }, ctx);
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.content).issues).toEqual([]);
  });

  it("validates input and never throws", async () => {
    expect((await runAskTool("get_site_audit", {}, ctx)).isError).toBe(true);
    expect((await runAskTool("get_site_audit", { website: "" }, ctx)).isError).toBe(true);
    findMany.mockRejectedValue(new Error("db down"));
    const r = await runAskTool("get_site_audit", { website: "acme.com" }, ctx);
    expect(r.isError).toBe(true);
  });

  it("shows a Reading label in the chat", () => {
    expect(toolActivityLabel("get_site_audit", { website: "acme.com" })).toBe("Reading the site audit");
  });
});

describe("audit prompt", () => {
  it("names the site and the audit", () => {
    const q = auditFixPrompt("https://www.acme.com/");
    expect(q).toContain("site audit for acme.com");
    expect(q).toContain("most important first");
    expect(q).not.toMatch(/[\u2013\u2014]/);
  });
  it("links to Ask Kavo with the question", () => {
    expect(auditFixHref("acme.com")).toBe(`/ask?q=${encodeURIComponent(auditFixPrompt("acme.com"))}`);
  });
});

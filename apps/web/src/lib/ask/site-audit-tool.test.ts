import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
/** The newest completed audits, latest first. */
const audits = vi.fn();
const pageRows = vi.fn();
const member = vi.fn();
const start = vi.fn();
vi.mock("@mykavo/database", () => ({
  prisma: {
    website: { findMany: (a: unknown) => findMany(a) },
    siteAudit: { findMany: (a: unknown) => audits(a) },
    gscDimensionRow: { findMany: (a: unknown) => pageRows(a) },
    workspaceMember: { findFirst: (a: unknown) => member(a) },
  },
}));
vi.mock("@/lib/site-audit-start", () => ({
  startSiteAudit: (a: unknown) => start(a),
  auditsUsedToday: async () => 0,
  AUDIT_STALE_MS: 1,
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
  audits.mockReset().mockResolvedValue([auditRow(ISSUES)]);
  pageRows.mockReset().mockResolvedValue([]);
  member.mockReset().mockResolvedValue({ role: "MEMBER" });
  start.mockReset().mockResolvedValue({ ok: true, auditId: "audit_2" });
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
    expect(audits).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { websiteId: "site_a", status: "COMPLETED" },
        orderBy: { completedAt: "desc" },
      }),
    );
  });

  it("finds the site by domain, with or without scheme and www", async () => {
    for (const website of ["acme.com", "https://www.acme.com/pricing", "ACME"]) {
      audits.mockClear();
      const r = await runAskTool("get_site_audit", { website }, ctx);
      expect(r.isError).toBe(false);
      expect(audits.mock.calls[0]![0]).toMatchObject({ where: { websiteId: "site_a" } });
    }
  });

  it("never reads a site from another workspace", async () => {
    const r = await runAskTool("get_site_audit", { website: "other_workspace_site" }, ctx);
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content).error).toContain("No website in this workspace matches");
    expect(audits).not.toHaveBeenCalled();
  });

  it("lists issues most important first, with fixes and capped examples", async () => {
    const r = await runAskTool("get_site_audit", { website: "acme.com" }, ctx);
    const data = JSON.parse(r.content);
    expect(data.audit).toMatchObject({ healthScore: 72, errors: 9, warnings: 30, report: "/dashboard/site-audit/audit_1" });
    // Errors before notices whatever the count; unknown checks are dropped.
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
    audits.mockResolvedValue([]);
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
    audits.mockResolvedValue([auditRow(many)]);
    const r = await runAskTool("get_site_audit", { website: "acme.com" }, ctx);
    expect(r.content.length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
    const data = JSON.parse(r.content);
    expect(data.truncated).toBeUndefined();
    expect(data.issues.length).toBeGreaterThan(0);
    expect(data.moreIssues).toBeGreaterThan(0);
  });

  it("tolerates a malformed issues column", async () => {
    audits.mockResolvedValue([auditRow({ not: "an array" })]);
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

describe("the plan behind the audit tool", () => {
  it("adds Google traffic and what changed since the audit before", async () => {
    pageRows.mockResolvedValue([{ key: "https://www.acme.com/a", clicks: 120, impressions: 4000 }]);
    audits.mockResolvedValue([
      auditRow(ISSUES),
      auditRow([{ checkId: "h1-missing", count: 2, urls: [] }, { checkId: "http-4xx", count: 1, urls: [] }], { id: "audit_0", healthScore: 60 }),
    ]);
    const data = JSON.parse((await runAskTool("get_site_audit", { website: "acme.com" }, ctx)).content);
    expect(data.audit.previousHealthScore).toBe(60);
    expect(data.goneSinceLastAudit).toHaveLength(1);
    expect(data.issues[0]).toMatchObject({ issue: "4XX page", googleClicks: 120, sinceLastAudit: "worse" });
    expect(data.order).toContain("Google traffic");
  });
});

describe("start_site_audit", () => {
  const asker = { ...ctx, userId: "u1" };
  it("starts one for a site of this workspace and says it is not done yet", async () => {
    const r = await runAskTool("start_site_audit", { website: "acme.com" }, asker);
    expect(start).toHaveBeenCalledWith({ workspaceId: "ws_1", websiteId: "site_a" });
    expect(member).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: "ws_1", userId: "u1" } }));
    expect(JSON.parse(r.content)).toMatchObject({ started: true, note: expect.stringContaining("check_progress") });
    expect(toolActivityLabel("start_site_audit", {})).toBe("Starting a new site audit");
  });
  it("refuses read-only members, strangers and other workspaces' sites", async () => {
    member.mockResolvedValue({ role: "VIEWER" });
    expect((await runAskTool("start_site_audit", { website: "acme.com" }, asker)).isError).toBe(true);
    member.mockResolvedValue(null);
    expect((await runAskTool("start_site_audit", { website: "acme.com" }, asker)).isError).toBe(true);
    expect((await runAskTool("start_site_audit", { website: "acme.com" }, ctx)).isError).toBe(true);
    member.mockResolvedValue({ role: "OWNER" });
    expect((await runAskTool("start_site_audit", { website: "elsewhere" }, asker)).isError).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });
  it("passes on the daily limit, and treats one already running as fine", async () => {
    start.mockResolvedValue({ ok: false, code: "quota", error: "You've used all 3 site audits for today." });
    const over = await runAskTool("start_site_audit", { website: "acme.com" }, asker);
    expect(over.isError).toBe(true);
    expect(over.content).toContain("used all 3");
    start.mockResolvedValue({ ok: false, code: "running", error: "x", auditId: "a" });
    const on = await runAskTool("start_site_audit", { website: "acme.com" }, asker);
    expect(on.isError).toBe(false);
    expect(JSON.parse(on.content)).toMatchObject({ started: false, alreadyRunning: true });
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

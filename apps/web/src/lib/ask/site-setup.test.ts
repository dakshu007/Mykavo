import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  member: vi.fn(),
  pages: vi.fn(),
  addPages: vi.fn(),
  scan: vi.fn(),
  audit: vi.fn(),
  snapshots: vi.fn(),
};
const site = { id: "w1", name: "example.com", url: "https://example.com/", normalizedUrl: "https://example.com/", status: "PENDING" };
vi.mock("@mykavo/database", () => ({
  prisma: {
    workspaceMember: { findFirst: () => db.member() },
    website: { findUnique: async () => site, findMany: async () => [site], count: async () => 2 },
    monitoredPage: { count: () => db.pages(), createMany: (a: unknown) => db.addPages(a) },
    scan: { findFirst: () => db.scan() },
    siteAudit: { findFirst: () => db.audit() },
    pageSnapshot: { findMany: () => db.snapshots() },
  },
}));
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: () => ({ info: vi.fn(), warn: vi.fn() }) } }));
const create = vi.fn();
const discover = vi.fn();
const trigger = vi.fn();
vi.mock("@/lib/website-create", () => ({ createWebsite: (...a: unknown[]) => create(...a) }));
vi.mock("@/lib/website-discover", () => ({ discoverWebsitePages: (...a: unknown[]) => discover(...a) }));
vi.mock("@/lib/scans/trigger", () => ({ triggerWebsiteScan: (a: unknown) => trigger(a) }));
vi.mock("@/lib/limits", () => ({
  getWorkspacePlan: async () => ({ id: "pro", name: "Pro", limits: { pagesPerWebsite: 12, scanFrequency: "DAILY" } }),
  getEffectiveWebsiteLimit: async () => 25,
}));

import { DiscoveryError } from "@/lib/discovery";
import { runSiteSetupTool } from "@/lib/ask/site-setup";
import { toolActivityLabel } from "@/lib/ask/tool-labels";
import { followUpsFor } from "@/lib/ask/ui-findings";

const ctx = { workspaceId: "ws", userId: "u" };
const add = (input: unknown = { url: "example.com" }, who: { workspaceId: string; userId?: string } = ctx) => runSiteSetupTool("add_website", input, who);
const progress = (what: string) => runSiteSetupTool("check_progress", { website: "w1", what }, ctx);
const found = (n: number) => ({ pages: Array.from({ length: n }, (_, i) => ({ url: `https://example.com/${i || ""}`, source: "sitemap" })), warnings: [], truncated: false, finalUrl: site.url });

beforeEach(() => {
  vi.useRealTimers();
  for (const f of [...Object.values(db), create, discover, trigger]) f.mockReset();
  db.member.mockResolvedValue({ role: "OWNER" });
  db.pages.mockResolvedValueOnce(0).mockResolvedValue(10);
  db.scan.mockResolvedValue(null);
  create.mockResolvedValue({ ok: true, website: site });
  discover.mockResolvedValue(found(40));
  trigger.mockResolvedValue({ ok: true, scan: { id: "s1" } });
});

const added = () => (db.addPages.mock.calls[0]![0] as { data: { url: string }[] }).data;

describe("add_website", () => {
  it("adds the site, picks its main pages and starts the first scan", async () => {
    const r = await add();
    expect(r.isError).toBe(false);
    expect(create).toHaveBeenCalledWith("ws", { url: "example.com" });
    expect(added()).toHaveLength(10);
    expect(added()[0]!.url).toBe("https://example.com/");
    expect(trigger).toHaveBeenCalledWith({ workspaceId: "ws", websiteId: "w1" });
    expect(JSON.parse(r.content)).toMatchObject({ firstScan: "started", pagesFound: 40, scanFrequency: "daily", plan: { websitesUsed: 2, websiteLimit: 25 } });
  });

  it("never monitors more pages than the plan allows, whatever is asked", async () => {
    await add({ url: "example.com", max_pages: 400 });
    expect(added()).toHaveLength(12);
  });

  it("refuses read-only members and people it does not know", async () => {
    db.member.mockResolvedValue({ role: "VIEWER" });
    expect((await add()).isError).toBe(true);
    db.member.mockResolvedValue(null);
    expect((await add()).isError).toBe(true);
    expect((await add({ url: "example.com" }, { workspaceId: "ws" })).isError).toBe(true);
    expect((await add({})).isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it("passes on a full plan and an unsafe address, and adds nothing", async () => {
    create.mockResolvedValue({ ok: false, reason: "LIMIT", error: "Your Pro plan includes 25 websites." });
    const full = await add();
    expect(full.isError).toBe(true);
    expect(full.content).toContain("25 websites");
    create.mockResolvedValue({ ok: false, reason: "UNSAFE", error: "This URL can't be monitored." });
    expect((await add({ url: "http://169.254.169.254" })).isError).toBe(true);
    expect(discover).not.toHaveBeenCalled();
    expect(trigger).not.toHaveBeenCalled();
  });

  it("carries on after a dropped connection instead of starting over", async () => {
    create.mockResolvedValue({ ok: false, reason: "EXISTS", error: "x", website: site });
    db.pages.mockReset().mockResolvedValue(10);
    trigger.mockResolvedValue({ ok: false, reason: "BUSY", error: "running" });
    const r = JSON.parse((await add()).content);
    expect(r).toMatchObject({ alreadyInWorkspace: true, firstScan: "running", pagesMonitored: 10 });
    expect(discover).not.toHaveBeenCalled();
    db.scan.mockResolvedValue({ id: "old" });
    trigger.mockClear();
    expect(JSON.parse((await add()).content).firstScan).toBe("done");
    expect(trigger).not.toHaveBeenCalled();
  });

  it("says why when the homepage cannot be read, and never scans it", async () => {
    discover.mockRejectedValue(new DiscoveryError("HOMEPAGE_ERROR_STATUS", "The homepage returned HTTP 503."));
    const r = await add();
    expect(r.isError).toBe(true);
    expect(r.content).toContain("HTTP 503");
    expect(trigger).not.toHaveBeenCalled();
  });

  it("starts with the homepage when finding pages takes too long", async () => {
    vi.useFakeTimers();
    discover.mockReturnValue(new Promise(() => undefined));
    const run = add();
    await vi.advanceTimersByTimeAsync(21_000);
    const r = JSON.parse((await run).content);
    expect(added().map((p) => p.url)).toEqual(["https://example.com/"]);
    expect(r.note).toContain("only the homepage");
  });
});

describe("check_progress", () => {
  it("waits for the first scan and returns what each page looked like", async () => {
    vi.useFakeTimers();
    const scan = { id: "s1", pagesRequested: 2, pagesScanned: 2, pagesFailed: 0 };
    db.scan.mockResolvedValueOnce({ ...scan, status: "RUNNING" }).mockResolvedValue({ ...scan, status: "COMPLETED" });
    db.snapshots.mockResolvedValue([{ url: "https://example.com/", httpStatus: 200, title: "Home", metaDescription: "", robotsMeta: "noindex", h1Values: ["a", "b"], brokenLinks: [{}] }]);
    const run = progress("first_scan");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(JSON.parse((await run).content)).toMatchObject({
      state: "done",
      results: [{ status: 200, title: "Home", metaDescription: false, noindex: true, h1Count: 2, brokenLinks: 1 }],
    });
  });

  it("gives up waiting after 15 seconds and says it is still running", async () => {
    vi.useFakeTimers();
    db.audit.mockResolvedValue({ status: "RUNNING", pagesCrawled: 12, urlsDiscovered: 80 });
    const run = progress("site_audit");
    await vi.advanceTimersByTimeAsync(16_000);
    expect(JSON.parse((await run).content)).toMatchObject({ state: "running", pagesRead: 12, pagesFound: 80 });
  });

  it("points a finished audit to its results", async () => {
    db.audit.mockResolvedValue({ status: "COMPLETED", pagesCrawled: 80, urlsDiscovered: 80 });
    expect(JSON.parse((await progress("site_audit")).content)).toMatchObject({ state: "done", next: expect.stringContaining("get_site_audit") });
  });
});

describe("what to do next", () => {
  it("offers the audit after adding a site, then the top issue after the audit", () => {
    const label = toolActivityLabel("add_website", { url: "https://www.example.com/" });
    expect(label).toBe("Adding www.example.com to MyKavo");
    const first = followUpsFor({ text: "It is monitored now.", checks: [label] })[0]!;
    expect(first.label).toBe("Run a site audit");
    expect(first.question).toContain("www.example.com");
    expect(followUpsFor({ text: "> [!WARNING]\n> x", checks: [label, "Reading the site audit"] })[0]!.label).toBe("Fix the top issue");
  });
});

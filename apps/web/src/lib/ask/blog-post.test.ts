import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  askConversation: { findFirst: vi.fn() },
  user: { findUnique: vi.fn() },
  website: { findFirst: vi.fn(), findMany: vi.fn() },
  contentProfile: { findUnique: vi.fn() },
  aiJob: { findFirst: vi.fn() },
  askProposal: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn(), findFirst: vi.fn() },
}));
const jobs = vi.hoisted(() => ({ startAgentJob: vi.fn(), loadAllowance: vi.fn(), remaining: vi.fn() }));
const allowed = vi.hoisted(() => vi.fn());
const viewer = vi.hoisted(() => vi.fn());
vi.mock("@mykavo/database", () => ({ prisma: db }));
vi.mock("@/lib/keywords/jobs", () => jobs);
vi.mock("@/lib/keywords/access", () => ({ canUseKeywordAgent: allowed }));
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/billing/subscription", () => ({ getWorkspacePlan: async () => ({ id: "free" }) }));
vi.mock("@/lib/ask/server", () => ({
  getAskViewer: viewer,
  jsonError: (error: string, status: number, code?: string) => Response.json({ error, code }, { status }),
}));

import { blogPostView, runBlogPostTool, startBlogPost } from "./blog-post";
import { authorizeProposal } from "./proposal-server";

const ctx = { workspaceId: "ws", conversationId: "c1" };
const input = { website: "acme.com", keyword: "hose reel", notes: "Link to https://acme.com/p", why: "You rank 12." };
const payload = { websiteId: "w1", host: "acme.com", keyword: "hose reel", notes: "n" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const row = (over: Record<string, unknown> = {}): any => ({
  id: "p1", workspaceId: "ws", conversationId: "c1", kind: "blog_post", title: "t", summary: "s",
  status: "pending", resultUrl: null, error: null, payload, ...over,
});

beforeEach(() => {
  for (const group of [...Object.values(db), jobs]) for (const f of Object.values(group)) f.mockReset();
  allowed.mockReset().mockResolvedValue(true);
  viewer.mockReset().mockResolvedValue({ userId: "u1", workspaceId: "ws", planId: "free", canManage: false, canWrite: true });
  db.askConversation.findFirst.mockResolvedValue({ userId: "u1" });
  db.user.findUnique.mockResolvedValue({ email: "a@b.co", emailVerified: true });
  db.website.findMany.mockResolvedValue([{ id: "w1", name: "Acme", url: "https://www.acme.com" }]);
  db.website.findFirst.mockResolvedValue({ id: "w1" });
  db.contentProfile.findUnique.mockResolvedValue({ confirmed: true });
  db.askProposal.create.mockImplementation(async ({ data }: { data: object }) => row(data as Record<string, unknown>));
  db.askProposal.updateMany.mockResolvedValue({ count: 1 });
  jobs.loadAllowance.mockResolvedValue({});
  jobs.remaining.mockReturnValue(1);
});

describe("planning a post", () => {
  it("stores a card and writes nothing", async () => {
    const r = await runBlogPostTool(input, ctx);
    expect(r.isError).toBe(false);
    expect(r.view).toMatchObject({ kind: "blog_post", target: "acme.com", post: { keyword: "hose reel", left: 1, needsSetup: false, postId: null } });
    expect(jobs.startAgentJob).not.toHaveBeenCalled();
  });

  it("refuses bad input, another workspace's site, and people without the writer", async () => {
    expect((await runBlogPostTool({ ...input, keyword: "x" }, ctx)).isError).toBe(true);
    expect((await runBlogPostTool({ ...input, website: "other.com" }, ctx)).isError).toBe(true);
    allowed.mockResolvedValue(false);
    expect((await runBlogPostTool(input, ctx)).isError).toBe(true);
    expect(db.askProposal.create).not.toHaveBeenCalled();
  });
});

describe("approving a post", () => {
  it("starts the same job as the Keywords page and remembers it", async () => {
    jobs.startAgentJob.mockResolvedValue({ ok: true, jobId: "j1", reused: false });
    expect(await startBlogPost(row({ status: "applying" }), "u1")).toEqual({ ok: true });
    expect(jobs.startAgentJob).toHaveBeenCalledWith({ workspaceId: "ws", websiteId: "w1", userId: "u1", kind: "write", input: { keyword: "hose reel", notes: "n" } });
    expect(db.askProposal.update.mock.calls[0]![0].data).toMatchObject({ status: "applied", payload: { jobId: "j1" } });
  });

  it("puts the card back when it can't start, so it can be tried again", async () => {
    jobs.startAgentJob.mockResolvedValue({ ok: false, status: 402, code: "quota", error: "All used." });
    expect(await startBlogPost(row({ status: "applying" }), "u1")).toMatchObject({ ok: false, code: "quota" });
    expect(db.askProposal.updateMany.mock.calls[0]![0].data.status).toBe("pending");
    db.website.findFirst.mockResolvedValue(null);
    expect(await startBlogPost(row({ status: "applying" }), "u1")).toMatchObject({ ok: false, code: "not_found" });
    jobs.startAgentJob.mockRejectedValue(new Error("db"));
    db.website.findFirst.mockResolvedValue({ id: "w1" });
    await expect(startBlogPost(row({ status: "applying" }), "u1")).rejects.toThrow("db");
    expect(db.askProposal.updateMany).toHaveBeenCalledTimes(3);
  });
});

describe("following the writing", () => {
  const applied = () => row({ status: "applied", payload: { ...payload, jobId: "j1" } });

  it("shows progress, then the draft", async () => {
    db.aiJob.findFirst.mockResolvedValue({ status: "running", step: "Writing", progress: 40, error: null, resultId: null });
    expect((await blogPostView(applied())).post).toMatchObject({ progress: 40, step: "Writing", postId: null });
    db.aiJob.findFirst.mockResolvedValue({ status: "done", step: "Done", progress: 100, error: null, resultId: "post9" });
    expect((await blogPostView(applied())).post?.postId).toBe("post9");
    expect(db.askProposal.updateMany.mock.calls[0]![0].data.payload).toMatchObject({ postId: "post9" });
  });

  it("offers a failed post again, without the old job", async () => {
    db.aiJob.findFirst.mockResolvedValue({ status: "failed", step: null, progress: 10, error: "The writer stopped.", resultId: null });
    const v = await blogPostView(applied());
    expect(v).toMatchObject({ status: "pending", error: "The writer stopped.", post: { left: 1 } });
    expect(db.askProposal.updateMany.mock.calls[0]![0].data.payload).not.toHaveProperty("jobId");
  });

  it("only looks for the job in its own workspace", async () => {
    db.aiJob.findFirst.mockResolvedValue({ status: "running", step: null, progress: 0, error: null, resultId: null });
    await blogPostView(applied());
    expect(db.aiJob.findFirst.mock.calls[0]![0].where).toEqual({ id: "j1", workspaceId: "ws" });
  });
});

describe("who may act on it", () => {
  it("lets a Free plan member approve a post, but not a viewer", async () => {
    db.askProposal.findFirst.mockResolvedValue(row());
    expect((await authorizeProposal("p1", { blogPosts: true })).ok).toBe(true);
    viewer.mockResolvedValue({ userId: "u1", workspaceId: "ws", planId: "agency", canManage: false, canWrite: false });
    expect((await authorizeProposal("p1", { blogPosts: true })).ok).toBe(false);
  });

  it("never hands a post to merge or rollback, nor a fix to a Free plan", async () => {
    viewer.mockResolvedValue({ userId: "u1", workspaceId: "ws", planId: "agency", canManage: true, canWrite: true });
    db.askProposal.findFirst.mockResolvedValue(row());
    expect((await authorizeProposal("p1")).ok).toBe(false);
    viewer.mockResolvedValue({ userId: "u1", workspaceId: "ws", planId: "free", canManage: true, canWrite: true });
    db.askProposal.findFirst.mockResolvedValue(row({ kind: "pull_request" }));
    const r = await authorizeProposal("p1", { blogPosts: true });
    expect(!r.ok && r.response.status).toBe(402);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@mykavo/database", () => ({
  prisma: { askProposal: { create: (a: unknown) => create(a) } },
}));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import { identify, ProviderError, type FetchLike } from "@/lib/ask/providers";
import { runProviderTool, safeRepoPath } from "@/lib/ask/provider-tools";
import { applyEdits, canUseFixes, runProposalTool, toView } from "@/lib/ask/proposals";

/** A fetch stub that answers by URL substring, in order of the routes given. */
function stubFetch(routes: [string, number, unknown][]): FetchLike & { calls: { url: string; init: RequestInit }[] } {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const hit = routes.find(([part]) => url.includes(part));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return new Response(JSON.stringify(hit[2]), { status: hit[1] });
  }) as FetchLike & { calls: { url: string; init: RequestInit }[] };
  fn.calls = calls;
  return fn;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

describe("applyEdits", () => {
  it("replaces text that occurs exactly once", () => {
    expect(applyEdits("<title>Old</title>", [{ find: "Old", replace: "New" }])).toEqual({ ok: true, text: "<title>New</title>" });
  });
  it("applies edits in order", () => {
    const r = applyEdits("a b c", [
      { find: "a", replace: "x" },
      { find: "x b", replace: "y" },
    ]);
    expect(r).toEqual({ ok: true, text: "y c" });
  });
  it("refuses text that is missing", () => {
    const r = applyEdits("hello", [{ find: "bye", replace: "x" }]);
    expect(r.ok).toBe(false);
  });
  it("refuses text that appears more than once", () => {
    const r = applyEdits("a a", [{ find: "a", replace: "b" }]);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("more than once") });
  });
  it("refuses an empty find", () => {
    expect(applyEdits("a", [{ find: "", replace: "b" }]).ok).toBe(false);
  });
});

describe("safeRepoPath", () => {
  it("accepts normal paths and strips a leading slash", () => {
    expect(safeRepoPath("/src/app/page.tsx")).toBe("src/app/page.tsx");
  });
  it("refuses traversal and control characters", () => {
    expect(safeRepoPath("../secrets")).toBeNull();
    expect(safeRepoPath("a/./b")).toBeNull();
    expect(safeRepoPath("a\nb")).toBeNull();
    expect(safeRepoPath("")).toBeNull();
  });
});

describe("canUseFixes", () => {
  it("is Pro and Agency only", () => {
    expect(canUseFixes("pro")).toBe(true);
    expect(canUseFixes("agency")).toBe(true);
    expect(canUseFixes("starter")).toBe(false);
    expect(canUseFixes("free")).toBe(false);
  });
});

describe("identify", () => {
  it("names the GitHub account and sends the token as a bearer header", async () => {
    const f = stubFetch([["/user", 200, { login: "octo" }]]);
    await expect(identify("github", "tok", f)).resolves.toBe("@octo");
    const headers = f.calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer tok");
    expect(f.calls[0]!.url).toBe("https://api.github.com/user");
  });
  it("summarises Cloudflare zones", async () => {
    const f = stubFetch([
      ["/user/tokens/verify", 200, { success: true, result: { status: "active" } }],
      ["/zones", 200, { result: [{ name: "example.com" }, { name: "b.com" }], result_info: { total_count: 2 } }],
    ]);
    await expect(identify("cloudflare", "tok", f)).resolves.toBe("2 domains (example.com, ...)");
  });
  it("refuses an inactive Cloudflare token", async () => {
    const f = stubFetch([["/user/tokens/verify", 200, { success: true, result: { status: "disabled" } }]]);
    await expect(identify("cloudflare", "tok", f)).rejects.toBeInstanceOf(ProviderError);
  });
  it("turns a 401 into a ProviderError without echoing the token", async () => {
    const f = stubFetch([["/user", 401, { message: "Bad credentials" }]]);
    const err = await identify("netlify", "secret-token", f).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).status).toBe(401);
    expect(String((err as Error).message)).not.toContain("secret-token");
  });
});

describe("runProviderTool", () => {
  const ctx = (fetchImpl: FetchLike, tokens: Record<string, string | null> = { github: "gh" }) => ({
    workspaceId: "ws",
    fetchImpl,
    tokens,
  });

  it("says when a service is not connected", async () => {
    const r = await runProviderTool("github_repo", { repo: "a/b" }, ctx(stubFetch([]), { github: null }));
    expect(r.isError).toBe(true);
    expect(r.content).toContain("not connected");
  });
  it("reads a file from GitHub", async () => {
    const f = stubFetch([["/repos/acme/site/contents/src/page.tsx", 200, { type: "file", encoding: "base64", content: b64("hello"), size: 5, sha: "s" }]]);
    const r = await runProviderTool("github_read_file", { repo: "acme/site", path: "src/page.tsx" }, ctx(f));
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.content)).toMatchObject({ path: "src/page.tsx", content: "hello", truncated: false });
  });
  it("refuses a path that escapes the repository", async () => {
    const f = stubFetch([]);
    const r = await runProviderTool("github_read_file", { repo: "acme/site", path: "../x" }, ctx(f));
    expect(r.isError).toBe(true);
    expect(f.calls).toHaveLength(0);
  });
  it("refuses a malformed repository name", async () => {
    const r = await runProviderTool("github_repo", { repo: "https://evil" }, ctx(stubFetch([])));
    expect(r.isError).toBe(true);
  });
  it("reports provider errors without throwing", async () => {
    const f = stubFetch([["/repos/acme/site", 403, { message: "Resource not accessible" }]]);
    const r = await runProviderTool("github_repo", { repo: "acme/site" }, ctx(f));
    expect(r.isError).toBe(true);
    expect(r.content).toContain("GitHub");
  });
});

describe("runProposalTool", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "prop_12345678",
      status: "pending",
      resultUrl: null,
      error: null,
      ...data,
    }));
  });

  const base = (fetchImpl: FetchLike, planId = "pro") => ({
    workspaceId: "ws",
    conversationId: "c1",
    planId,
    fetchImpl,
    tokens: { github: "gh", cloudflare: "cf", netlify: "nf" },
  });
  const repoRoutes: [string, number, unknown][] = [
    ["/repos/acme/site/contents/index.html", 200, { type: "file", encoding: "base64", content: b64("<title>Old</title>"), sha: "s1" }],
    ["/repos/acme/site", 200, { default_branch: "main" }],
  ];

  it("is refused on plans without fixes", async () => {
    const r = await runProposalTool("propose_pull_request", {}, base(stubFetch([]), "starter"));
    expect(r.isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it("stores a valid pull request proposal and returns a card", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      {
        repo: "acme/site",
        title: "Fix the page title",
        summary: "Restores the title.",
        changes: [{ path: "index.html", reason: "Title was wrong", edits: [{ find: "Old", replace: "New" }] }],
      },
      base(stubFetch(repoRoutes)),
    );
    expect(r.isError).toBe(false);
    expect(create).toHaveBeenCalledOnce();
    expect(r.view).toMatchObject({ kind: "pull_request", status: "pending", target: "acme/site" });
    expect(r.view?.files?.[0]).toMatchObject({ path: "index.html", isNew: false, preview: [{ before: "Old", after: "New" }] });
  });

  it("refuses an edit that does not match the live file", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      {
        repo: "acme/site",
        title: "Fix it",
        summary: "x",
        changes: [{ path: "index.html", reason: "r", edits: [{ find: "Missing", replace: "New" }] }],
      },
      base(stubFetch(repoRoutes)),
    );
    expect(r.isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a new file that already exists", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      { repo: "acme/site", title: "Add", summary: "x", changes: [{ path: "index.html", reason: "r", new_content: "x" }] },
      base(stubFetch(repoRoutes)),
    );
    expect(r.isError).toBe(true);
  });

  it("refuses a change with both edits and new content", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      {
        repo: "acme/site",
        title: "Both",
        summary: "x",
        changes: [{ path: "a.txt", reason: "r", edits: [{ find: "a", replace: "b" }], new_content: "x" }],
      },
      base(stubFetch(repoRoutes)),
    );
    expect(r.isError).toBe(true);
  });

  it("resolves a Cloudflare zone for a cache purge", async () => {
    const f = stubFetch([["/zones?name=example.com", 200, { result: [{ id: "z1", name: "example.com" }] }]]);
    const r = await runProposalTool(
      "propose_hosting_action",
      { action: "cloudflare_purge_cache", target: "https://www.example.com/pricing", reason: "Stale page" },
      base(f),
    );
    expect(r.isError).toBe(false);
    expect(r.view).toMatchObject({ kind: "cloudflare_purge", target: "example.com" });
  });
});

describe("toView", () => {
  it("shows a new file preview", () => {
    const v = toView({
      id: "p",
      kind: "pull_request",
      title: "t",
      summary: "s",
      status: "pending",
      resultUrl: null,
      error: null,
      payload: { repo: "a/b", baseBranch: "main", changes: [{ path: "robots.txt", reason: "r", newContent: "User-agent: *" }] },
    });
    expect(v.files?.[0]).toMatchObject({ isNew: true, preview: [{ before: "", after: "User-agent: *" }] });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@mykavo/database", () => ({
  prisma: { askProposal: { create: (a: unknown) => create(a) } },
}));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import type { Credential, FetchLike } from "@/lib/ask/providers";
import { runProviderTool, type ChecksSummary, type DeployTarget } from "@/lib/ask/provider-tools";
import {
  mergeGate,
  pickRollbackDeploy,
  productionLive,
  runProposalTool,
  runRollback,
  safeMerge,
  toView,
  type DeployRecord,
  type PullRequestLive,
  type PullRequestPayload,
} from "@/lib/ask/proposals";
import { toolActivityLabel } from "@/lib/ask/tool-labels";

type Route = [part: string, status: number, body: unknown, method?: string];
type Stub = FetchLike & { calls: { url: string; init: RequestInit }[] };

/** Answers by URL substring (and method, when given), first match wins; anything else is a 404. */
function stubFetch(routes: Route[]): Stub {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const method = init.method ?? "GET";
    const hit = routes.find(([part, , , m]) => url.includes(part) && (!m || m === method));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return new Response(hit[2] === null ? null : JSON.stringify(hit[2]), { status: hit[1] });
  }) as Stub;
  fn.calls = calls;
  return fn;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const bodyOf = (call: { init: RequestInit }): Record<string, unknown> => JSON.parse(String(call.init.body)) as Record<string, unknown>;
const parse = (content: string) => JSON.parse(content) as Record<string, unknown> & { verdict: string; blockers: string[]; cautions: string[] };

// ---------- A healthy GitHub repository deployed by a Netlify site ----------

const REPO = "/repos/acme/site";
const SITE = {
  id: "site1",
  name: "acme",
  url: "http://acme.netlify.app",
  ssl_url: "https://acme.netlify.app",
  custom_domain: "www.acme.com",
  build_settings: { repo_path: "acme/site", repo_url: "https://github.com/acme/site", repo_branch: "main", provider: "github", skip_prs: false },
  published_deploy: { id: "d_prev", commit_ref: "0000000aaaaaaa", locked: false },
};

function repoRoutes(over: { repo?: unknown; status?: unknown; runs?: unknown; workflows?: [number, unknown]; site?: unknown } = {}): Route[] {
  return [
    [`${REPO}/commits/main/status`, 200, over.status ?? { state: "success", statuses: [{ state: "success", context: "netlify/acme/deploy-preview" }] }],
    [`${REPO}/commits/main/check-runs`, 200, over.runs ?? { check_runs: [{ name: "build", status: "completed", conclusion: "success" }] }],
    [`${REPO}/branches/main`, 200, { protected: true }],
    [`${REPO}/contents/.github/workflows`, ...(over.workflows ?? ([200, [{ name: "ci.yml", type: "file" }]] as [number, unknown]))],
    [`${REPO}/contents/index.html`, 200, { type: "file", encoding: "base64", content: b64("<title>Old</title>"), sha: "s1" }],
    [REPO, 200, over.repo ?? { default_branch: "main", archived: false, permissions: { push: true } }],
    ["/sites/site1/deploys", 200, [{ id: "d_prev", context: "production", state: "ready", commit_ref: "0000000aaaaaaa", created_at: "2026-12-01T10:00:00Z" }]],
    ["/sites?filter=all", 200, [over.site ?? SITE, { id: "other", name: "blog", url: "x", custom_domain: null, build_settings: { repo_path: "acme/blog" } }]],
  ];
}

const ctx = (fetchImpl: FetchLike, tokens: Record<string, string | Credential | null> = { github: "ghp_SECRET_1", netlify: "nfp_SECRET_2", vercel: null }) => ({
  workspaceId: "ws",
  fetchImpl,
  tokens,
});

describe("check_deploy_readiness", () => {
  it("is ready with previews, CI and a green default branch", async () => {
    const r = await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(stubFetch(repoRoutes())));
    expect(r.isError).toBe(false);
    const out = parse(r.content);
    expect(out.verdict).toBe("ready");
    expect(out.blockers).toEqual([]);
    expect(out.cautions).toEqual([]);
    expect(out).toMatchObject({
      defaultBranch: "main",
      canPush: true,
      branchProtection: "protected",
      ci: "present",
      defaultBranchChecks: { state: "passing", passed: 2, failed: 0 },
      deployTarget: { host: "Netlify", name: "acme", productionUrl: "https://www.acme.com", productionBranch: "main", deployPreviews: "on" },
    });
    expect(r.content).not.toContain("SECRET");
  });

  it("is caution when deploy previews are off and nothing else tests the change", async () => {
    const site = { ...SITE, build_settings: { ...SITE.build_settings, skip_prs: true } };
    const f = stubFetch(repoRoutes({ site, workflows: [404, { message: "Not Found" }], status: { statuses: [] }, runs: { check_runs: [] } }));
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(f))).content);
    expect(out.verdict).toBe("caution");
    expect(out.cautions.join(" ")).toContain("Deploy previews are off");
    expect(out.cautions.join(" ")).toContain("no CI and no deploy previews");
  });

  it("finds previews from a recent deploy preview when the setting is not exposed", async () => {
    const site = { ...SITE, build_settings: { repo_url: "https://github.com/acme/site.git", repo_branch: "main" } };
    const routes = repoRoutes({ site });
    routes.splice(6, 1, ["/sites/site1/deploys", 200, [{ id: "p", context: "deploy-preview", state: "ready" }]]);
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(stubFetch(routes)))).content);
    expect(out).toMatchObject({ verdict: "ready", deployTarget: { deployPreviews: "on" } });
  });

  it("is blocked when the token can't push", async () => {
    const f = stubFetch(repoRoutes({ repo: { default_branch: "main", permissions: { push: false, pull: true } } }));
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(f))).content);
    expect(out.verdict).toBe("blocked");
    expect(out.blockers[0]).toContain("can't push");
  });

  it("is blocked when the default branch is failing, naming the failing checks", async () => {
    const f = stubFetch(repoRoutes({ runs: { check_runs: [{ name: "lint", status: "completed", conclusion: "failure" }] } }));
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(f))).content);
    expect(out.verdict).toBe("blocked");
    expect(out.blockers.join(" ")).toContain("main is failing right now: 1 check failed (lint)");
  });

  it("is blocked when archived", async () => {
    const f = stubFetch(repoRoutes({ repo: { default_branch: "main", archived: true, permissions: { push: true } } }));
    expect(parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(f))).content).verdict).toBe("blocked");
  });

  it("blocks a deploy with no connected deploy target, but only cautions a plain pull request", async () => {
    const f = stubFetch(repoRoutes());
    const noHost = { github: "gh", netlify: null, vercel: null };
    const deploy = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(f, noHost))).content);
    expect(deploy.verdict).toBe("blocked");
    expect(deploy.blockers.join(" ")).toContain("can't find a connected Netlify site or Vercel project");
    const pr = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site", deploy: false }, ctx(f, noHost))).content);
    expect(pr.verdict).toBe("caution");
  });

  it("blocks a deploy when the host deploys another branch", async () => {
    const site = { ...SITE, build_settings: { ...SITE.build_settings, repo_branch: "production" } };
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(stubFetch(repoRoutes({ site }))))).content);
    expect(out.verdict).toBe("blocked");
    expect(out.blockers.join(" ")).toContain("deploys from production, not main");
  });

  it("cautions when checks can't be read (a fine-grained token and check runs)", async () => {
    const routes = repoRoutes().filter(([p]) => !p.endsWith("/check-runs"));
    routes.unshift([`${REPO}/commits/main/check-runs`, 403, { message: "Resource not accessible by personal access token" }]);
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(stubFetch(routes)))).content);
    expect(out.verdict).toBe("caution");
    expect(out.cautions.join(" ")).toContain("can't read every check on main");
  });

  it("reads a Vercel project linked to the repository", async () => {
    const f = stubFetch([
      ...repoRoutes(),
      [
        "/v10/projects",
        200,
        { projects: [{ id: "prj_1", name: "web", link: { type: "github", org: "acme", repo: "site", productionBranch: "main" }, targets: { production: { alias: ["acme.com"] } } }] },
      ],
      ["/v7/deployments", 200, { deployments: [{ uid: "dpl_1", readyState: "READY", target: "production", meta: { githubCommitSha: "abcdef123456" } }] }],
    ]);
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(f, { github: "gh", netlify: null, vercel: { token: "v", team: "team_1" } }))).content);
    expect(out).toMatchObject({
      verdict: "ready",
      deployTarget: { host: "Vercel", name: "web", productionUrl: "https://acme.com", deployPreviews: "on", lastProductionDeploy: { phase: "ready", commit: "abcdef1" } },
    });
  });

  it("checks a GitLab project: access level, pipeline and CI file", async () => {
    const f = stubFetch([
      ["/projects/42/pipelines/9/jobs", 200, [{ name: "test" }]],
      ["/projects/42/pipelines", 200, [{ id: 9, status: "failed" }]],
      ["/projects/42/repository/branches/main", 200, { protected: true }],
      ["/projects/42/repository/files/.gitlab-ci.yml", 200, { content: b64("x"), encoding: "base64", size: 1, last_commit_id: "c" }],
      ["/projects/acme%2Fsite", 200, { id: 42, path_with_namespace: "acme/site", default_branch: "main", permissions: { project_access: { access_level: 30 } } }],
    ]);
    const out = parse((await runProviderTool("check_deploy_readiness", { repo: "acme/site", host: "gitlab", deploy: false }, ctx(f, { gitlab: "gl", netlify: null, vercel: null }))).content);
    expect(out.verdict).toBe("blocked");
    expect(out).toMatchObject({ canPush: true, ci: "present", defaultBranchChecks: { state: "failing", failing: ["test"] } });
  });

  it("says which service is missing, and validates the repository", async () => {
    const r = await runProviderTool("check_deploy_readiness", { repo: "acme/site" }, ctx(stubFetch([]), { github: null }));
    expect(r.isError).toBe(true);
    expect(r.content).toContain("GitHub is not connected");
    const bad = await runProviderTool("check_deploy_readiness", { repo: "https://evil" }, ctx(stubFetch([])));
    expect(bad.isError).toBe(true);
  });

  it("has a check label", () => {
    expect(toolActivityLabel("check_deploy_readiness", { repo: "acme/site" })).toBe("Checking if the repo can deploy safely");
  });
});

describe("propose_pull_request runs the readiness check", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "prop_12345678", status: "pending", resultUrl: null, error: null, ...data }));
  });
  const input = {
    repo: "acme/site",
    title: "Fix the title",
    summary: "s",
    changes: [{ path: "index.html", reason: "r", edits: [{ find: "Old", replace: "New" }] }],
  };
  const base = (f: FetchLike) => ({ ...ctx(f), conversationId: "c", planId: "pro" });

  it("refuses a blocked repository with the reasons and stores nothing", async () => {
    const f = stubFetch(repoRoutes({ runs: { check_runs: [{ name: "build", status: "completed", conclusion: "failure" }] } }));
    const r = await runProposalTool("propose_pull_request", input, base(f));
    expect(r.isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
    const out = JSON.parse(r.content) as { error: string; blockers: string[] };
    expect(out.error).toContain("can't ship a change safely");
    expect(out.blockers[0]).toContain("build");
  });

  it("stores the readiness summary with the proposal and shows it on the card", async () => {
    const r = await runProposalTool("propose_pull_request", input, base(stubFetch(repoRoutes())));
    expect(r.isError).toBe(false);
    const payload = (create.mock.calls[0]![0] as { data: { payload: PullRequestPayload } }).data.payload;
    expect(payload.readiness).toMatchObject({ verdict: "ready", defaultBranch: "main", target: { provider: "netlify", id: "site1", previews: "on" } });
    expect(r.view?.readiness?.verdict).toBe("ready");
    expect(JSON.parse(r.content)).toMatchObject({ readiness: { verdict: "ready" } });
  });
});

// ---------- The merge gate ----------

const green: ChecksSummary = { readable: true, total: 2, passed: 2, failed: 0, pending: 0, failing: [], running: [] };

function pr(over: Partial<Omit<PullRequestLive, "gate">> = {}): Omit<PullRequestLive, "gate"> {
  return {
    state: "open",
    mergeable: "yes",
    blockedBy: null,
    hostSaysClean: true,
    headSha: "abc1234def5678",
    headRef: "mykavo/kavo-fix-12345678",
    baseRef: "main",
    checks: green,
    preview: { provider: "netlify", phase: "ready", url: "https://deploy-preview-7--acme.netlify.app", error: null },
    previewsExpected: true,
    mergedSha: null,
    mergedAt: null,
    ...over,
  };
}

describe("mergeGate", () => {
  it("allows a merge when everything is green", () => {
    expect(mergeGate(pr(), "github")).toEqual({ ok: true, reason: null });
  });
  it("refuses while checks are running", () => {
    const g = mergeGate(pr({ checks: { ...green, total: 3, pending: 2, passed: 1, running: ["build", "e2e"] } }), "github");
    expect(g).toEqual({ ok: false, reason: "2 checks still running (build, e2e)." });
  });
  it("refuses when a check failed, before anything else", () => {
    const g = mergeGate(pr({ checks: { ...green, failed: 1, pending: 1, failing: ["lint"] } }), "github");
    expect(g.reason).toBe("1 check failed: lint.");
  });
  it("refuses a failed, building or missing deploy preview", () => {
    expect(mergeGate(pr({ preview: { provider: "netlify", phase: "failed", url: null, error: "build error" } }), "github").reason).toBe(
      "Deploy preview failed: build error.",
    );
    expect(mergeGate(pr({ preview: { provider: "netlify", phase: "building", url: null, error: null } }), "github").reason).toContain("still building");
    expect(mergeGate(pr({ preview: { provider: "netlify", phase: "none", url: null, error: null } }), "github").ok).toBe(false);
    expect(mergeGate(pr({ preview: null }), "github").ok).toBe(false);
  });
  it("does not wait for a preview on a site without previews", () => {
    expect(mergeGate(pr({ preview: null, previewsExpected: false }), "github").ok).toBe(true);
  });
  it("refuses conflicts, drafts, closed requests and branch rules", () => {
    expect(mergeGate(pr({ mergeable: "no", blockedBy: "conflicts" }), "github").reason).toContain("conflicts with main");
    expect(mergeGate(pr({ mergeable: "no", blockedBy: "draft" }), "gitlab").reason).toBe("This merge request is still a draft.");
    expect(mergeGate(pr({ state: "closed" }), "github").reason).toContain("closed on GitHub");
    expect(mergeGate(pr({ mergeable: "no", blockedBy: "protection" }), "github").reason).toContain("approving review");
    expect(mergeGate(pr({ mergeable: "checking" }), "github").reason).toContain("still working out");
  });
  it("relies on GitHub's own verdict only when some checks can't be read", () => {
    const unreadable = { ...green, readable: false, total: 0, passed: 0 };
    expect(mergeGate(pr({ checks: unreadable, hostSaysClean: true }), "github").ok).toBe(true);
    expect(mergeGate(pr({ checks: unreadable, hostSaysClean: false }), "github").ok).toBe(false);
  });
});

describe("safeMerge", () => {
  const target: DeployTarget = {
    provider: "netlify",
    id: "site1",
    name: "acme",
    url: "https://www.acme.com",
    productionBranch: "main",
    previews: "on",
    autoPublish: "on",
    buildsStopped: false,
    lastProduction: null,
  };
  const payload: PullRequestPayload = {
    host: "github",
    repo: "acme/site",
    baseBranch: "main",
    changes: [{ path: "index.html", reason: "r", edits: [{ find: "Old", replace: "New" }] }],
    readiness: { verdict: "ready", checkedAt: "2026-12-16T10:00:00Z", defaultBranch: "main", blockers: [], cautions: [], notes: [], ci: "present", target },
  };
  const HEAD = "abc1234def5678";
  const routes = (over: { runs?: unknown; preview?: unknown } = {}): Route[] => [
    [`${REPO}/pulls/7/merge`, 200, { sha: "merge999sha000", merged: true }, "PUT"],
    [
      `${REPO}/pulls/7`,
      200,
      { state: "open", merged: false, mergeable: true, mergeable_state: "clean", head: { sha: HEAD, ref: "mykavo/kavo-fix-12345678" }, base: { ref: "main" } },
    ],
    [`${REPO}/commits/${HEAD}/status`, 200, { statuses: [{ state: "success", context: "netlify/acme/deploy-preview" }] }],
    [`${REPO}/commits/${HEAD}/check-runs`, 200, over.runs ?? { check_runs: [{ name: "build", status: "completed", conclusion: "success" }] }],
    [
      "/sites/site1/deploys?deploy-previews",
      200,
      over.preview ?? [{ id: "p1", context: "deploy-preview", review_id: 7, commit_ref: HEAD, state: "ready", deploy_ssl_url: "https://deploy-preview-7--acme.netlify.app" }],
    ],
    ["/sites/site1", 200, { ...SITE, published_deploy: { id: "d_prev", commit_ref: "0000000aaaaaaa" } }],
  ];
  const put = (f: Stub) => f.calls.filter((c) => c.init.method === "PUT");

  it("merges when green, pinned to the checked head commit, and records the rollback target", async () => {
    const f = stubFetch(routes());
    const r = await safeMerge(ctx(f), payload, 7, new Date("2026-12-16T12:00:00Z"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.merge).toEqual({ sha: "merge999sha000", at: "2026-12-16T12:00:00.000Z", headSha: HEAD, previous: { id: "d_prev", commit: "0000000aaaaaaa" } });
    expect(put(f)).toHaveLength(1);
    expect(bodyOf(put(f)[0]!)).toEqual({ merge_method: "squash", sha: HEAD });
  });

  it("refuses while checks are still running, and merges nothing", async () => {
    const f = stubFetch(routes({ runs: { check_runs: [{ name: "build", status: "in_progress", conclusion: null }, { name: "e2e", status: "queued" }] } }));
    const r = await safeMerge(ctx(f), payload, 7);
    expect(r).toMatchObject({ ok: false, reason: "2 checks still running (build, e2e)." });
    expect(put(f)).toHaveLength(0);
  });

  it("refuses a failed check", async () => {
    const f = stubFetch(routes({ runs: { check_runs: [{ name: "build", status: "completed", conclusion: "failure" }] } }));
    expect(await safeMerge(ctx(f), payload, 7)).toMatchObject({ ok: false, reason: "1 check failed: build." });
    expect(put(f)).toHaveLength(0);
  });

  it("refuses a failed deploy preview", async () => {
    const f = stubFetch(
      routes({ preview: [{ id: "p1", context: "deploy-preview", review_id: 7, commit_ref: HEAD, state: "error", error_message: "Build script returned non-zero exit code: 2" }] }),
    );
    expect(await safeMerge(ctx(f), payload, 7)).toMatchObject({ ok: false, reason: "Deploy preview failed: Build script returned non-zero exit code: 2." });
    expect(put(f)).toHaveLength(0);
  });

  it("waits for the preview of the latest commit, not an older one", async () => {
    const f = stubFetch(routes({ preview: [{ id: "p0", context: "deploy-preview", review_id: 7, commit_ref: "olderc0mmit00", state: "ready" }] }));
    expect(await safeMerge(ctx(f), payload, 7)).toMatchObject({ ok: false, reason: "The deploy preview is still building." });
    expect(put(f)).toHaveLength(0);
  });

  it("merges a GitLab merge request only when its pipeline passed", async () => {
    const gl: PullRequestPayload = { ...payload, host: "gitlab", projectId: 42, readiness: { ...payload.readiness!, target: { ...target, previews: "off" } } };
    const mr = (status: string) => ({
      state: "opened",
      detailed_merge_status: status === "success" ? "mergeable" : "ci_still_running",
      sha: HEAD,
      source_branch: "mykavo/kavo-fix-12345678",
      target_branch: "main",
      head_pipeline: { id: 5, status },
    });
    const running = stubFetch([["/projects/42/merge_requests/3", 200, mr("running")]]);
    expect(await safeMerge(ctx(running, { gitlab: "gl", netlify: "nf" }), gl, 3)).toMatchObject({ ok: false, reason: "1 check still running (pipeline)." });
    const ok = stubFetch([
      ["/projects/42/merge_requests/3/merge", 200, { merge_commit_sha: "mergegl1234567" }, "PUT"],
      ["/projects/42/merge_requests/3", 200, mr("success")],
      ["/sites/site1", 200, SITE],
    ]);
    const r = await safeMerge(ctx(ok, { gitlab: "gl", netlify: "nf" }), gl, 3);
    expect(r).toMatchObject({ ok: true, merge: { sha: "mergegl1234567", headSha: HEAD } });
    expect(bodyOf(put(ok)[0]!)).toMatchObject({ squash: true, sha: HEAD });
  });
});

// ---------- After the merge: the production deploy and rollback ----------

describe("productionLive", () => {
  const netlify: DeployTarget = {
    provider: "netlify",
    id: "site1",
    name: "acme",
    url: "https://www.acme.com",
    productionBranch: "main",
    previews: "on",
    autoPublish: "on",
    buildsStopped: false,
    lastProduction: null,
  };
  const deploys = (state: string, extra: Record<string, unknown> = {}): Route[] => [
    [
      "/sites/site1/deploys?production=true",
      200,
      [
        { id: "d_new", context: "production", commit_ref: "merge999sha000", state, created_at: "2026-12-16T12:01:00Z", ...extra },
        { id: "d_prev", context: "production", commit_ref: "0000000aaaaaaa", state: "ready", created_at: "2026-12-01T10:00:00Z" },
      ],
    ],
  ];

  it("follows the deploy of the merge commit: building, live, failed", async () => {
    expect((await productionLive(ctx(stubFetch(deploys("building"))), netlify, "merge999sha000")).phase).toBe("building");
    expect((await productionLive(ctx(stubFetch(deploys("enqueued"))), netlify, "merge999sha000")).phase).toBe("building");
    const live = await productionLive(ctx(stubFetch(deploys("ready", { deploy_ssl_url: "https://d-new--acme.netlify.app" }))), netlify, "merge999sha000");
    expect(live).toMatchObject({ phase: "ready", siteUrl: "https://www.acme.com", deployUrl: "https://d-new--acme.netlify.app" });
    const failed = await productionLive(ctx(stubFetch(deploys("error", { error_message: "Build failed" }))), netlify, "merge999sha000");
    expect(failed).toMatchObject({ phase: "failed", error: "Build failed" });
  });

  it("does not call a built deploy live while auto publishing is off", async () => {
    const locked = { ...netlify, autoPublish: "off" as const };
    const r = await productionLive(ctx(stubFetch(deploys("ready", { published_at: null }))), locked, "merge999sha000");
    expect(r).toMatchObject({ phase: "waiting", error: expect.stringContaining("auto publishing is off") });
  });

  it("waits when the host has not started it, and is untracked without a target", async () => {
    expect((await productionLive(ctx(stubFetch(deploys("ready"))), netlify, "someothersha00")).phase).toBe("waiting");
    expect((await productionLive(ctx(stubFetch([])), null, "merge999sha000")).phase).toBe("untracked");
  });

  it("follows a Vercel production deployment by commit", async () => {
    const vercel: DeployTarget = { ...netlify, provider: "vercel", id: "prj_1" };
    const f = stubFetch([
      [
        "/v7/deployments",
        200,
        { deployments: [{ uid: "dpl_2", readyState: "BUILDING", target: "production", meta: { githubCommitSha: "merge999sha000" }, inspectorUrl: "https://vercel.com/acme/web/dpl_2" }] },
      ],
    ]);
    const r = await productionLive(ctx(f, { vercel: { token: "v", team: "team_1" } }), vercel, "merge999sha000");
    expect(r).toMatchObject({ phase: "building", deployUrl: "https://vercel.com/acme/web/dpl_2" });
    expect(f.calls[0]!.url).toContain("target=production");
    expect(f.calls[0]!.url).toContain("teamId=team_1");
  });
});

describe("pickRollbackDeploy", () => {
  const d = (id: string, commit: string, createdAt: string, phase: DeployRecord["phase"] = "ready"): DeployRecord => ({ id, commit, createdAt, phase, production: true });
  const history = [
    d("d_merge", "merge999sha000", "2026-12-16T12:01:00Z"),
    d("d_later", "laterccc111222", "2026-12-16T13:00:00Z"),
    d("d_broken", "bbbbbbb1111111", "2026-12-15T09:00:00Z", "failed"),
    d("d_prev", "0000000aaaaaaa", "2026-12-14T10:00:00Z"),
    d("d_older", "ccccccc2222222", "2026-12-10T10:00:00Z"),
  ];
  const at = "2026-12-16T12:00:00Z";

  it("picks the deploy that was live just before the merge", () => {
    expect(pickRollbackDeploy(history, { mergeSha: "merge999sha000", mergedAt: at, previous: { id: "d_older", commit: "ccccccc2222222" } })?.id).toBe("d_older");
  });
  it("otherwise the newest ready production deploy before the merge, skipping failed ones and later ones", () => {
    expect(pickRollbackDeploy(history, { mergeSha: "merge999sha000", mergedAt: at })?.id).toBe("d_prev");
  });
  it("never picks a deploy of the merged commit", () => {
    const only = [d("d_merge", "merge999sha000", "2026-12-16T11:59:00Z")];
    expect(pickRollbackDeploy(only, { mergeSha: "merge999", mergedAt: at })).toBeNull();
    expect(pickRollbackDeploy(only, { mergeSha: "merge999sha000", mergedAt: at, previous: { id: "d_merge", commit: "merge999sha000" } })).toBeNull();
  });
  it("trusts a recorded previous deploy older than the page it read", () => {
    expect(pickRollbackDeploy([], { mergeSha: "merge999sha000", mergedAt: at, previous: { id: "d_ancient", commit: null } })?.id).toBe("d_ancient");
  });
});

describe("runRollback", () => {
  const base: DeployTarget = {
    provider: "netlify",
    id: "site1",
    name: "acme",
    url: null,
    productionBranch: "main",
    previews: "on",
    autoPublish: "on",
    buildsStopped: false,
    lastProduction: null,
  };
  it("restores a Netlify deploy", async () => {
    const f = stubFetch([["/restore", 200, { id: "d_prev", state: "ready" }, "POST"]]);
    await runRollback(ctx(f), base, "d_prev");
    expect(f.calls[0]!.url).toBe("https://api.netlify.com/api/v1/sites/site1/deploys/d_prev/restore");
    expect(f.calls[0]!.init.method).toBe("POST");
  });
  it("rolls a Vercel project back, in the team", async () => {
    const f = stubFetch([["/rollback/", 201, null, "POST"]]);
    await runRollback(ctx(f, { vercel: { token: "v", team: "team_1" } }), { ...base, provider: "vercel", id: "prj_1" }, "dpl_prev");
    expect(f.calls[0]!.url).toBe("https://api.vercel.com/v1/projects/prj_1/rollback/dpl_prev?teamId=team_1");
  });
  it("refuses a deploy id that is not one", async () => {
    await expect(runRollback(ctx(stubFetch([])), base, "../x")).rejects.toThrow();
  });
});

describe("toView", () => {
  it("shows readiness, merge and rollback, and tolerates a damaged readiness", () => {
    const row = {
      id: "p",
      kind: "pull_request",
      title: "t",
      summary: "s",
      status: "rolled_back",
      resultUrl: null,
      error: null,
      payload: {
        host: "github",
        repo: "a/b",
        baseBranch: "main",
        changes: [],
        readiness: { verdict: "nope" },
        merge: { sha: "abc1234", at: "2026-12-16T12:00:00Z", headSha: null, previous: null },
        rollback: { provider: "netlify", deployId: "d", commit: "0000000", at: "2026-12-16T12:10:00Z" },
      },
    };
    const v = toView(row);
    expect(v.readiness).toBeUndefined();
    expect(v.merge).toEqual({ sha: "abc1234", at: "2026-12-16T12:00:00Z", outside: false });
    expect(v.rollback).toEqual({ provider: "netlify", commit: "0000000", at: "2026-12-16T12:10:00Z" });
  });
});

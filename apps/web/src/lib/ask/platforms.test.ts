import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@mykavo/database", () => ({
  prisma: { askProposal: { create: (a: unknown) => create(a) } },
}));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import {
  ProviderError,
  decodeCredential,
  encodeCredential,
  identify,
  normalizeShopifyStore,
  normalizeWordPressSite,
  verifyCredential,
  type Credential,
  type FetchLike,
} from "@/lib/ask/providers";
import { runProviderTool } from "@/lib/ask/provider-tools";
import { isGitlabProject, isShopifyAssetKey } from "@/lib/ask/platform-tools";
import { openMergeRequest, runHostingAction, runProposalTool, toView } from "@/lib/ask/proposals";
import { toolActivityLabel } from "@/lib/ask/tool-labels";

type Route = [part: string, status: number, body: unknown, method?: string];
type Stub = FetchLike & { calls: { url: string; init: RequestInit }[] };

/** Answers by URL substring (and method, when given), first match wins. */
function stubFetch(routes: Route[]): Stub {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const method = init.method ?? "GET";
    const hit = routes.find(([part, , , m]) => url.includes(part) && (!m || m === method));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const [, status, body] = hit;
    if (status >= 300 && status < 400) return new Response(null, { status, headers: { location: String(body) } });
    return new Response(JSON.stringify(body), { status });
  }) as Stub;
  fn.calls = calls;
  return fn;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const header = (call: { init: RequestInit }, name: string) => (call.init.headers as Record<string, string>)[name];
const bodyOf = (call: { init: RequestInit }): Record<string, unknown> => JSON.parse(String(call.init.body)) as Record<string, unknown>;

const WP: Credential = { token: "abcd efgh ijkl mnop qrst uvwx", site: "https://example.com", user: "editor" };
const SHOP: Credential = { token: "shpat_secret_value", site: "acme.myshopify.com" };

describe("stored credentials", () => {
  it("round-trips a credential with extra fields", () => {
    const c = { token: "t0ken-value", site: "https://example.com", user: "me" };
    expect(decodeCredential(encodeCredential(c))).toEqual(c);
  });
  it("reads a bare token saved before credentials were JSON", () => {
    expect(decodeCredential("ghp_abcdef123456")).toEqual({ token: "ghp_abcdef123456" });
    expect(decodeCredential("12345678901")).toEqual({ token: "12345678901" });
    expect(decodeCredential('"quoted"')).toEqual({ token: '"quoted"' });
  });
  it("treats JSON without a string token as a bare token", () => {
    expect(decodeCredential('{"site":"x"}')).toEqual({ token: '{"site":"x"}' });
  });
  it("drops empty optional fields", () => {
    expect(encodeCredential({ token: "abc", site: "", user: undefined })).toBe('{"token":"abc"}');
  });
});

describe("identify, new services", () => {
  it("Vercel: names the account and keeps the team a team-scoped token works in", async () => {
    const f = stubFetch([
      ["/v2/user", 200, { user: { username: "ada", defaultTeamId: null } }],
      ["/v2/teams", 200, { teams: [{ id: "team_1", slug: "acme", name: "Acme" }] }],
    ]);
    const v = await verifyCredential("vercel", { token: "vercel-token" }, f);
    expect(v).toEqual({ accountLabel: "@ada (Acme)", credential: { token: "vercel-token", team: "team_1" } });
    expect(f.calls[0]!.url).toBe("https://api.vercel.com/v2/user");
    expect(header(f.calls[0]!, "authorization")).toBe("Bearer vercel-token");
  });
  it("Vercel: uses the default team when the token sees several", async () => {
    const f = stubFetch([
      ["/v2/user", 200, { user: { username: "ada", defaultTeamId: "team_2" } }],
      ["/v2/teams", 200, { teams: [{ id: "team_1", name: "One" }, { id: "team_2", name: "Two" }] }],
    ]);
    expect((await verifyCredential("vercel", { token: "vercel-token" }, f)).credential.team).toBe("team_2");
  });
  it("GitLab: calls gitlab.com with a bearer token", async () => {
    const f = stubFetch([["/user", 200, { username: "grace" }]]);
    await expect(identify("gitlab", "glpat-123456789", f)).resolves.toBe("@grace");
    expect(f.calls[0]!.url).toBe("https://gitlab.com/api/v4/user");
  });
  it("Render: names the owner", async () => {
    const f = stubFetch([["/owners", 200, [{ owner: { name: "Acme team", email: "a@b.c" }, cursor: "x" }]]]);
    await expect(identify("render", "rnd_1234567890", f)).resolves.toBe("Acme team");
    expect(f.calls[0]!.url).toBe("https://api.render.com/v1/owners?limit=20");
  });
  it("Webflow: counts the sites the token covers", async () => {
    const f = stubFetch([["/sites", 200, { sites: [{ displayName: "Marketing" }] }]]);
    await expect(identify("webflow", "wf-token-123456", f)).resolves.toBe("1 site (Marketing)");
  });
  it("Shopify: an Admin API token is sent in the Shopify header to the pinned API version", async () => {
    const f = stubFetch([["/shop.json", 200, { shop: { name: "Acme", myshopify_domain: "acme.myshopify.com" } }]]);
    await expect(identify("shopify", SHOP, f)).resolves.toBe("Acme (acme.myshopify.com)");
    expect(f.calls[0]!.url).toBe("https://acme.myshopify.com/admin/api/2026-10/shop.json");
    expect(header(f.calls[0]!, "x-shopify-access-token")).toBe("shpat_secret_value");
    expect(header(f.calls[0]!, "authorization")).toBeUndefined();
  });
  it("Shopify: a Dev Dashboard client ID and secret are exchanged for an access token", async () => {
    const f = stubFetch([
      ["/admin/oauth/access_token", 200, { access_token: "shpat_exchanged", scope: "read_themes", expires_in: 86399 }, "POST"],
      ["/shop.json", 200, { shop: { name: "Acme" } }],
    ]);
    const v = await verifyCredential("shopify", { token: "client-secret-1", site: "https://Exchange-Test.myshopify.com/admin", user: "client-id-1" }, f);
    expect(v.credential).toEqual({ token: "client-secret-1", site: "exchange-test.myshopify.com", user: "client-id-1" });
    const exchange = f.calls[0]!;
    expect(exchange.url).toBe("https://exchange-test.myshopify.com/admin/oauth/access_token");
    expect(String(exchange.init.body)).toBe("grant_type=client_credentials&client_id=client-id-1&client_secret=client-secret-1");
    expect(header(f.calls[1]!, "x-shopify-access-token")).toBe("shpat_exchanged");
  });
  it("Shopify: refuses a store that is not a myshopify.com address, without calling anything", async () => {
    const f = stubFetch([]);
    await expect(identify("shopify", { ...SHOP, site: "evil.example.com" }, f)).rejects.toBeInstanceOf(ProviderError);
    await expect(identify("shopify", { ...SHOP, site: "acme.myshopify.com.evil.com" }, f)).rejects.toBeInstanceOf(ProviderError);
    expect(f.calls).toHaveLength(0);
    expect(normalizeShopifyStore("acme-2")).toBe("acme-2.myshopify.com");
  });
  it("WordPress: Basic auth to the REST route, with the role in the label", async () => {
    const f = stubFetch([["rest_route=/wp/v2/users/me", 200, { name: "Ed", roles: ["editor"] }]]);
    await expect(identify("wordpress", WP, f)).resolves.toBe("Ed, editor on example.com");
    expect(f.calls[0]!.url).toBe("https://example.com/?rest_route=/wp/v2/users/me&context=edit");
    expect(header(f.calls[0]!, "authorization")).toBe(`Basic ${b64("editor:abcd efgh ijkl mnop qrst uvwx")}`);
  });
  it("WordPress: a refused password is explained and never echoed", async () => {
    const f = stubFetch([["users/me", 401, { code: "incorrect_password", message: `Bad password abcd efgh ijkl mnop qrst uvwx` }]]);
    const err = await identify("wordpress", WP, f).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as Error).message).toContain("refused the username or Application Password");
    expect((err as Error).message).not.toContain("abcd efgh");
  });
  it("WordPress: a redirect is reported, not followed with the credentials", async () => {
    const f = stubFetch([["users/me", 301, "https://www.example.com/?rest_route=/wp/v2/users/me"]]);
    const err = await identify("wordpress", WP, f).catch((e: unknown) => e);
    expect((err as Error).message).toContain("www.example.com");
    expect(f.calls).toHaveLength(1);
  });
});

describe("WordPress site address and SSRF", () => {
  it("normalizes to https with the install folder", () => {
    expect(normalizeWordPressSite("Example.com/blog/wp-admin/")).toBe("https://example.com/blog");
    expect(normalizeWordPressSite("https://example.com/wp-json/wp/v2")).toBe("https://example.com");
  });
  it.each([
    ["http://example.com", "https"],
    ["https://127.0.0.1", "IP address"],
    ["https://[::1]", "IP address"],
    ["https://example.com:8443", "port"],
    ["https://user:pass@example.com", "username and password"],
    ["https://localhost", "valid"],
    ["", "Enter"],
  ])("refuses %s", (site, why) => {
    expect(() => normalizeWordPressSite(site)).toThrow(why);
  });
  it("never sends a request for a refused address", async () => {
    const f = stubFetch([]);
    await expect(identify("wordpress", { ...WP, site: "https://10.0.0.5" }, f)).rejects.toBeInstanceOf(ProviderError);
    expect(f.calls).toHaveLength(0);
  });
  it("blocks internal hostnames in the real transport before any connection", async () => {
    const err = await identify("wordpress", { ...WP, site: "https://wp.internal" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as Error).message).toBe("That address is not allowed.");
  });
  it("needs the username", async () => {
    await expect(identify("wordpress", { ...WP, user: "" }, stubFetch([]))).rejects.toThrow("username");
  });
});

describe("read tools, new services", () => {
  const ctx = (fetchImpl: FetchLike, tokens: Record<string, string | Credential | null>) => ({ workspaceId: "ws", fetchImpl, tokens });

  it("vercel_project: recent deployments with commit and state", async () => {
    const f = stubFetch([
      ["/v9/projects/site", 200, { id: "prj_1", name: "site", link: { type: "github", org: "acme", repo: "site", productionBranch: "main" } }],
      [
        "/v7/deployments",
        200,
        {
          deployments: [
            { uid: "dpl_1", url: "site-abc.vercel.app", state: "ERROR", target: "production", created: 1_700_000_000_000, meta: { githubCommitMessage: "Fix nav\n\nbody", githubCommitRef: "main", githubCommitSha: "abcdef123" } },
          ],
        },
      ],
    ]);
    const r = await runProviderTool("vercel_project", { what: "deployments", project: "site" }, ctx(f, { vercel: { token: "v", team: "team_1" } }));
    expect(r.isError).toBe(false);
    const data = JSON.parse(r.content) as { repo: string; recentDeployments: Record<string, unknown>[] };
    expect(data.repo).toBe("github:acme/site");
    expect(data.recentDeployments[0]).toMatchObject({ id: "dpl_1", state: "ERROR", commit: "Fix nav", sha: "abcdef1", url: "https://site-abc.vercel.app" });
    expect(f.calls.every((c) => c.url.includes("teamId=team_1"))).toBe(true);
  });
  it("vercel_project: build_error reads the message and the log tail", async () => {
    const f = stubFetch([
      ["/v13/deployments/dpl_9", 200, { id: "dpl_9", readyState: "ERROR", errorMessage: "Command failed" }],
      ["/v3/deployments/dpl_9/events", 200, [{ type: "stderr", payload: { text: "Error: Cannot find module x" } }, { type: "stdout", payload: { text: "ok" } }]],
    ]);
    const r = await runProviderTool("vercel_project", { what: "build_error", deployment: "dpl_9" }, ctx(f, { vercel: "v" }));
    expect(JSON.parse(r.content)).toMatchObject({ errorMessage: "Command failed", buildLogTail: ["Error: Cannot find module x"] });
  });
  it("gitlab_read_file: URL-encodes the project path and file path", async () => {
    const f = stubFetch([
      ["/projects/acme%2Fweb%2Fsite/repository", 404, {}],
      ["/repository/files/src%2Fapp%2Flayout.tsx?ref=main", 200, { content: b64("<head>"), encoding: "base64", size: 6, last_commit_id: "c1" }],
      ["/projects/acme%2Fweb%2Fsite", 200, { id: 7, path_with_namespace: "acme/web/site", default_branch: "main" }],
    ]);
    const r = await runProviderTool("gitlab_read_file", { repo: "acme/web/site", path: "src/app/layout.tsx" }, ctx(f, { gitlab: "gl" }));
    expect(r.isError).toBe(false);
    expect(JSON.parse(r.content)).toMatchObject({ path: "src/app/layout.tsx", ref: "main", content: "<head>" });
  });
  it("gitlab tools refuse a malformed project path", async () => {
    const f = stubFetch([]);
    const r = await runProviderTool("gitlab_repo", { repo: "../secrets" }, ctx(f, { gitlab: "gl" }));
    expect(r.isError).toBe(true);
    expect(f.calls).toHaveLength(0);
    expect(isGitlabProject("group/sub/name")).toBe(true);
    expect(isGitlabProject("name")).toBe(false);
  });
  it("shopify_store: reads a theme file from the live theme", async () => {
    const f = stubFetch([
      ["/themes.json", 200, { themes: [{ id: 1, role: "unpublished" }, { id: 2, role: "main" }] }],
      ["/themes/2/assets.json", 200, { asset: { key: "layout/theme.liquid", value: "<title>{{ page_title }}</title>" } }],
    ]);
    const r = await runProviderTool("shopify_store", { what: "asset", key: "layout/theme.liquid" }, ctx(f, { shopify: SHOP }));
    expect(JSON.parse(r.content)).toMatchObject({ themeId: 2, key: "layout/theme.liquid", content: "<title>{{ page_title }}</title>" });
    expect(f.calls[1]!.url).toBe("https://acme.myshopify.com/admin/api/2026-10/themes/2/assets.json?asset%5Bkey%5D=layout%2Ftheme.liquid");
  });
  it("shopify_store: refuses a theme key outside the theme folders", async () => {
    const f = stubFetch([]);
    const r = await runProviderTool("shopify_store", { what: "asset", key: "../../admin/x" }, ctx(f, { shopify: SHOP }));
    expect(r.isError).toBe(true);
    expect(f.calls).toHaveLength(0);
    expect(isShopifyAssetKey("templates/robots.txt.liquid")).toBe(true);
    expect(isShopifyAssetKey("layout/../x")).toBe(false);
  });
  it("wordpress_site: plugins need an Administrator, said plainly", async () => {
    const f = stubFetch([["/wp/v2/plugins", 403, { code: "rest_cannot_view_plugins", message: "Sorry" }]]);
    const r = await runProviderTool("wordpress_site", { what: "plugins" }, ctx(f, { wordpress: WP }));
    expect(r.isError).toBe(true);
    expect(r.content).toContain("Administrator");
  });
  it("wordpress_site: info finds the SEO plugin", async () => {
    const f = stubFetch([["rest_route=/&", 404, {}], ["rest_route=/", 200, { name: "Blog", url: "https://example.com", namespaces: ["wp/v2", "yoast/v1"] }]]);
    const r = await runProviderTool("wordpress_site", { what: "info" }, ctx(f, { wordpress: WP }));
    expect(JSON.parse(r.content)).toMatchObject({ name: "Blog", seoPlugins: ["Yoast SEO"], woocommerce: false });
  });
  it("webflow_site: pages with SEO fields for the only site", async () => {
    const f = stubFetch([
      ["/sites/s1/pages", 200, { pages: [{ title: "Home", slug: "", publishedPath: "/", draft: false, seo: { title: "Acme", description: "Hi" } }] }],
      ["/sites", 200, { sites: [{ id: "s1", displayName: "Acme", shortName: "acme" }] }],
    ]);
    const r = await runProviderTool("webflow_site", { what: "pages" }, ctx(f, { webflow: "wf" }));
    expect(JSON.parse(r.content)).toMatchObject({ site: "Acme", pages: [{ path: "/", seoTitle: "Acme", seoDescription: "Hi", draft: false }] });
  });
  it("render_service: deploys with status and commit", async () => {
    const f = stubFetch([
      ["/services/srv-1/deploys", 200, [{ deploy: { id: "d1", status: "build_failed", trigger: "new_commit", commit: { id: "abcdef12", message: "Update" } } }]],
      ["/services?limit=100", 200, [{ service: { id: "srv-1", name: "web", serviceDetails: { url: "https://web.onrender.com" } } }]],
    ]);
    const r = await runProviderTool("render_service", { what: "deploys", service: "https://web.onrender.com" }, ctx(f, { render: "rnd" }));
    expect(JSON.parse(r.content)).toMatchObject({ service: "web", recentDeploys: [{ status: "build_failed", commit: "Update", sha: "abcdef1" }] });
  });
  it("list_connected_services covers every service, and one failure does not hide the others", async () => {
    const f = stubFetch([
      ["api.render.com", 500, { message: "down" }],
      ["/v10/projects", 200, { projects: [{ id: "p", name: "site" }] }],
    ]);
    const r = await runProviderTool("list_connected_services", {}, ctx(f, { vercel: "v", render: "r" }));
    const data = JSON.parse(r.content) as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(["cloudflare", "github", "gitlab", "netlify", "notConnectedButAvailable", "render", "shopify", "vercel", "webflow", "wordpress"]);
    expect(data.vercel).toEqual({ projects: [{ name: "site", domains: [] }] });
    expect(data.render).toMatchObject({ error: expect.stringContaining("HTTP 500") });
    expect(data.shopify).toBe("not connected");
  });
});

describe("GitLab merge requests", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "prop_abcdefgh", status: "pending", resultUrl: null, error: null, ...data }));
  });
  const base = (fetchImpl: FetchLike) => ({ workspaceId: "ws", conversationId: "c", planId: "pro", fetchImpl, tokens: { gitlab: "gl" } });
  const routes: Route[] = [
    ["/repository/files/index.html", 200, { content: b64("<title>Old</title>"), encoding: "base64", size: 18, last_commit_id: "c1" }],
    ["/projects/acme%2Fsite", 200, { id: 42, path_with_namespace: "acme/site", default_branch: "main" }],
  ];

  it("stores a merge request proposal checked against the live file", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      { host: "gitlab", repo: "acme/site", title: "Fix title", summary: "s", changes: [{ path: "index.html", reason: "r", edits: [{ find: "Old", replace: "New" }] }] },
      base(stubFetch(routes)),
    );
    expect(r.isError).toBe(false);
    expect(r.view).toMatchObject({ kind: "gitlab_merge_request", host: "gitlab", target: "acme/site" });
    const data = (create.mock.calls[0]![0] as { data: { payload: Record<string, unknown> } }).data;
    expect(data.payload).toMatchObject({ host: "gitlab", projectId: 42, baseBranch: "main" });
  });
  it("refuses an edit that is not in the file", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      { host: "gitlab", repo: "acme/site", title: "Fix title", summary: "s", changes: [{ path: "index.html", reason: "r", edits: [{ find: "Missing", replace: "New" }] }] },
      base(stubFetch(routes)),
    );
    expect(r.isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });
  it("refuses a GitHub-style repo that is not a GitLab path", async () => {
    const r = await runProposalTool(
      "propose_pull_request",
      { host: "gitlab", repo: "just-a-name", title: "Fix title", summary: "s", changes: [{ path: "a", reason: "r", new_content: "x" }] },
      base(stubFetch([])),
    );
    expect(r.isError).toBe(true);
  });
  it("opens one commit on a new branch, then the merge request", async () => {
    const f = stubFetch([
      ["/repository/commits", 201, { id: "sha" }, "POST"],
      ["/merge_requests", 201, { iid: 5, web_url: "https://gitlab.com/acme/site/-/merge_requests/5" }, "POST"],
      ...routes,
    ]);
    const out = await openMergeRequest(
      "gl",
      "prop_abcdefgh",
      "Fix title",
      "Summary",
      { host: "gitlab", repo: "acme/site", projectId: 42, baseBranch: "main", changes: [{ path: "index.html", reason: "r", edits: [{ find: "Old", replace: "New" }] }, { path: "robots.txt", reason: "add", newContent: "User-agent: *" }] },
      f,
    );
    expect(out).toEqual({ url: "https://gitlab.com/acme/site/-/merge_requests/5", number: 5 });
    const commit = f.calls.find((c) => c.url.endsWith("/projects/42/repository/commits"))!;
    expect(bodyOf(commit)).toMatchObject({
      branch: "mykavo/kavo-fix-abcdefgh",
      start_branch: "main",
      actions: [
        { action: "update", file_path: "index.html", content: "<title>New</title>", last_commit_id: "c1" },
        { action: "create", file_path: "robots.txt", content: "User-agent: *" },
      ],
    });
    const mr = f.calls.find((c) => c.url.endsWith("/merge_requests"))!;
    expect(bodyOf(mr)).toMatchObject({ source_branch: "mykavo/kavo-fix-abcdefgh", target_branch: "main" });
  });
  it("shows as a merge request card", () => {
    const v = toView({
      id: "p",
      kind: "gitlab_merge_request",
      title: "t",
      summary: "s",
      status: "pending",
      resultUrl: null,
      error: null,
      payload: { host: "gitlab", repo: "a/b", baseBranch: "main", changes: [{ path: "x", reason: "r", newContent: "y" }] },
    });
    expect(v).toMatchObject({ host: "gitlab", target: "a/b", files: [{ path: "x", isNew: true }] });
  });
});

describe("new hosting actions", () => {
  beforeEach(() => {
    create.mockReset();
    create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "prop_1", status: "pending", resultUrl: null, error: null, ...data }));
  });
  const base = (fetchImpl: FetchLike) => ({
    workspaceId: "ws",
    conversationId: "c",
    planId: "agency",
    fetchImpl,
    tokens: { vercel: { token: "v", team: "team_1" }, render: "r", webflow: "w" },
  });

  it("vercel_redeploy resolves the project and needs a production deployment", async () => {
    const f = stubFetch([
      ["/v9/projects/example.com", 404, {}],
      ["/v10/projects", 200, { projects: [{ id: "prj_1", name: "site", targets: { production: { alias: ["www.example.com"] } } }] }],
      ["/v7/deployments", 200, { deployments: [{ uid: "dpl_1" }] }],
    ]);
    const r = await runProposalTool("propose_hosting_action", { action: "vercel_redeploy", target: "https://example.com", reason: "Stale" }, base(f));
    expect(r.isError).toBe(false);
    expect(r.view).toMatchObject({ kind: "vercel_redeploy", title: "Redeploy site on Vercel", target: "site" });
    expect(f.calls.find((c) => c.url.includes("/v7/deployments"))!.url).toContain("target=production");
  });
  it("render_redeploy and webflow_publish resolve their resource", async () => {
    const f = stubFetch([
      ["/services?limit=100", 200, [{ service: { id: "srv-1", name: "web" } }]],
      ["/sites", 200, { sites: [{ id: "s1", displayName: "Acme", customDomains: [{ id: "d1", url: "acme.com" }] }] }],
    ]);
    const a = await runProposalTool("propose_hosting_action", { action: "render_redeploy", target: "web", reason: "x" }, base(f));
    expect(a.view).toMatchObject({ kind: "render_redeploy", target: "web" });
    const b = await runProposalTool("propose_hosting_action", { action: "webflow_publish", target: "www.acme.com", reason: "x" }, base(f));
    expect(b.view).toMatchObject({ kind: "webflow_publish", title: "Publish Acme on Webflow" });
  });
  it("is refused when the service is not connected", async () => {
    const r = await runProposalTool("propose_hosting_action", { action: "render_redeploy", target: "web", reason: "x" }, { ...base(stubFetch([])), tokens: { render: null } });
    expect(r.isError).toBe(true);
    expect(r.content).toContain("Render is not connected");
  });
  it("runs a Vercel redeploy of the latest production deployment, in the team", async () => {
    const f = stubFetch([
      ["/v7/deployments", 200, { deployments: [{ uid: "dpl_latest" }] }],
      ["/v9/projects/prj_1", 200, { id: "prj_1", name: "site" }],
      ["/v13/deployments", 200, { id: "dpl_new" }, "POST"],
    ]);
    await runHostingAction("vercel_redeploy", { token: "v", team: "team_1" }, { target: "site", resourceId: "prj_1" }, f);
    const post = f.calls.find((c) => c.init.method === "POST")!;
    expect(post.url).toBe("https://api.vercel.com/v13/deployments?teamId=team_1");
    expect(bodyOf(post)).toEqual({ name: "site", deploymentId: "dpl_latest", target: "production" });
  });
  it("runs a Render deploy and accepts a queued (202, empty) answer", async () => {
    const calls: string[] = [];
    const f: FetchLike = async (url, init) => {
      calls.push(`${init.method} ${url}`);
      return new Response(null, { status: 202 });
    };
    await runHostingAction("render_redeploy", "r", { target: "web", resourceId: "srv-1" }, f);
    expect(calls).toEqual(["POST https://api.render.com/v1/services/srv-1/deploys"]);
  });
  it("publishes a Webflow site to its custom domains and webflow.io", async () => {
    const f = stubFetch([
      ["/sites/s1/custom_domains", 200, { customDomains: [{ id: "d1", url: "acme.com" }, { id: "d2", url: "www.acme.com" }] }],
      ["/sites/s1/publish", 202, { publishToWebflowSubdomain: true }, "POST"],
    ]);
    await runHostingAction("webflow_publish", "w", { target: "Acme", resourceId: "s1" }, f);
    const post = f.calls.find((c) => c.init.method === "POST")!;
    expect(bodyOf(post)).toEqual({ customDomains: ["d1", "d2"], publishToWebflowSubdomain: true });
  });
});

describe("tool labels", () => {
  const PREFIXES = ["Checking", "Reading", "Searching", "Looking up", "Auditing", "Following", "Preparing"];
  const cases: [string, Record<string, unknown>][] = [
    ...["projects", "deployments", "domains", "build_error", "other"].map((what): [string, Record<string, unknown>] => ["vercel_project", { what }]),
    ["gitlab_repo", {}],
    ["gitlab_read_file", {}],
    ["gitlab_search_code", {}],
    ...["shop", "themes", "asset", "pages", "redirects"].map((what): [string, Record<string, unknown>] => ["shopify_store", { what }]),
    ...["info", "pages", "posts", "plugins", "settings"].map((what): [string, Record<string, unknown>] => ["wordpress_site", { what }]),
    ...["sites", "site", "pages"].map((what): [string, Record<string, unknown>] => ["webflow_site", { what }]),
    ["render_service", { what: "services" }],
    ["render_service", { what: "deploys" }],
    ["propose_pull_request", { host: "gitlab" }],
  ];
  it.each(cases)("%s %j starts with a check verb", (name, input) => {
    const text = toolActivityLabel(name, input);
    expect(PREFIXES.some((p) => text.startsWith(p))).toBe(true);
  });
  it("says merge request for GitLab", () => {
    expect(toolActivityLabel("propose_pull_request", { host: "gitlab" })).toContain("merge request");
  });
});

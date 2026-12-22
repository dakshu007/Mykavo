import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
vi.mock("@mykavo/database", () => ({
  prisma: { askProposal: { create: (a: unknown) => create(a) } },
}));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import { TOKEN_HELP, identify, verifyCredential, type Credential, type FetchLike } from "@/lib/ask/providers";
import { runProviderTool } from "@/lib/ask/provider-tools";
import { runProposalTool } from "@/lib/ask/proposals";
import { findCloudflareZone, noMatch, readPages, vercelProjects } from "@/lib/ask/service-lists";

type Answer = [status: number, body: unknown, headers?: Record<string, string>];
type Stub = FetchLike & { urls: string[]; inits: RequestInit[] };

/** Answers from the parsed URL; null is a 404. */
function stub(answer: (url: URL, init: RequestInit) => Answer | null): Stub {
  const urls: string[] = [];
  const inits: RequestInit[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    urls.push(url);
    inits.push(init);
    const [status, body, headers] = answer(new URL(url), init) ?? [404, { message: "Not Found" }];
    return new Response(JSON.stringify(body), { status, headers });
  }) as Stub;
  fn.urls = urls;
  fn.inits = inits;
  return fn;
}

const ctx = (fetchImpl: FetchLike, tokens: Record<string, string | Credential | null>) => ({ workspaceId: "ws", fetchImpl, tokens });
const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const page = <T>(all: T[], url: URL, size: number): T[] => {
  const p = Number(url.searchParams.get("page") ?? "1");
  return all.slice((p - 1) * size, p * size);
};
const nfSite = (i: number | string, over: Record<string, unknown> = {}) => ({ id: `id-${i}`, name: `site-${i}`, url: `http://site-${i}.netlify.app`, custom_domain: null, ...over });

beforeEach(() => {
  create.mockReset();
  create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "prop_1", status: "pending", resultUrl: null, error: null, ...data }));
});

describe("readPages", () => {
  it("stops at a short page, at a repeated page, and at the page limit", async () => {
    const opts = { size: 2, maxPages: 5, id: (n: number) => n };
    expect(await readPages(opts, async (p) => (p < 3 ? [p * 2, p * 2 + 1] : [99]))).toEqual({ rows: [2, 3, 4, 5, 99], more: false });
    expect(await readPages(opts, async () => [1, 2])).toEqual({ rows: [1, 2], more: false });
    expect((await readPages(opts, async (p) => [p * 2, p * 2 + 1])).more).toBe(true);
  });
});

describe("Netlify", () => {
  const sites = [...range(100).map((i) => nfSite(i)), nfSite("late", { custom_domain: "www.late.com", domain_aliases: ["late.org"] })];
  const f = () => stub((u) => (u.pathname.endsWith("/deploys") ? [200, []] : u.pathname.endsWith("/sites") ? [200, page(sites, u, 100)] : null));

  it.each(["id-late", "site-late", "late.com", "https://www.late.com/pricing", "late.org", "site-late.netlify.app"])("finds a site on page 2 by %s", async (site) => {
    const r = await runProviderTool("netlify_site", { site }, ctx(f(), { netlify: "nf" }));
    expect(JSON.parse(r.content)).toMatchObject({ name: "site-late" });
  });
  it("never matches part of an address", async () => {
    const r = await runProviderTool("netlify_site", { site: "netlify" }, ctx(f(), { netlify: "nf" }));
    expect(r.isError).toBe(true);
  });
  it("says what the token can see when the site is not one of them, without the token", async () => {
    const few = stub((u) => (u.pathname.endsWith("/sites") ? [200, [nfSite("a", { custom_domain: "a.com" }), nfSite("b")]] : null));
    const r = await runProviderTool("netlify_site", { site: "0f1e2d3c-other" }, ctx(few, { netlify: "nfp_SECRET" }));
    expect(r.isError).toBe(true);
    expect(r.content).toContain("It can see 2 sites: site-a (a.com), site-b.");
    expect(r.content).toContain("different Netlify account");
    expect(r.content).not.toContain("SECRET");
  });
  it("caps the names and puts close ones first", async () => {
    const text = await noMatch("netlify", { token: "nf" }, "late.net", f());
    expect(text).toContain("It can see 101 sites: site-late (www.late.com), site-0");
    expect(text).toContain("and 86 more");
  });
});

describe("Vercel", () => {
  it("follows both kinds of page cursor", async () => {
    const f = stub((u) => {
      const until = u.searchParams.get("until");
      const from = u.searchParams.get("from");
      if (from) return [200, { projects: [{ id: "p3", name: "three" }], pagination: { next: null } }];
      if (until) return [200, { projects: [{ id: "p2", name: "two" }], pagination: { next: "tok/en" } }];
      return [200, { projects: [{ id: "p1", name: "one" }], pagination: { next: 1700000000000 } }];
    });
    expect((await vercelProjects({ token: "v", team: "team_1" }, f)).rows.map((p) => p.name)).toEqual(["one", "two", "three"]);
    expect(f.urls[1]).toContain("until=1700000000000");
    expect(f.urls[2]).toContain("from=tok%2Fen");
    expect(f.urls.every((u) => u.includes("teamId=team_1"))).toBe(true);
  });
  it("keeps the case of a project id", async () => {
    const f = stub((u) => (u.pathname === "/v9/projects/prj_AbC" ? [200, { id: "prj_AbC", name: "site" }] : u.pathname === "/v7/deployments" ? [200, { deployments: [] }] : null));
    const r = await runProviderTool("vercel_project", { what: "deployments", project: "prj_AbC" }, ctx(f, { vercel: "v" }));
    expect(JSON.parse(r.content)).toMatchObject({ project: "site" });
  });
  it("falls back to the list when a project-limited token is refused a name", async () => {
    const f = stub((u) => {
      if (u.pathname.startsWith("/v9/projects/")) return [403, { error: { message: "Not authorized" } }];
      if (u.pathname === "/v10/projects") return [200, { projects: [{ id: "p", name: "site", targets: { production: { alias: ["example.com"] } } }] }];
      return [200, { deployments: [] }];
    });
    const found = await runProviderTool("vercel_project", { what: "deployments", project: "example.com" }, ctx(f, { vercel: "v" }));
    expect(JSON.parse(found.content)).toMatchObject({ project: "site" });
    const missing = await runProviderTool("vercel_project", { what: "deployments", project: "other" }, ctx(f, { vercel: "v" }));
    expect(missing.content).toContain("It can see 1 project: site.");
    expect(missing.content).toContain("scoped to that team");
  });
  it("connects a token limited to a project, and still refuses a dead one", async () => {
    const limited = stub((u) => (u.pathname === "/v2/user" ? [403, { error: { message: "Not authorized" } }] : [200, { projects: [{ id: "p", name: "site" }] }]));
    expect(await verifyCredential("vercel", { token: "vcp_1" }, limited)).toEqual({ accountLabel: "Vercel project site", credential: { token: "vcp_1" } });
    const dead = stub(() => [403, { error: { message: "Not authorized", invalidToken: true } }]);
    await expect(identify("vercel", "vcp_1", dead)).rejects.toMatchObject({ status: 403 });
  });
});

describe("Render", () => {
  const rows = range(101).map((i) => ({ cursor: `c${i}`, service: { id: `srv-${i}`, name: `web-${i}` } }));
  const f = stub((u) => {
    if (u.pathname.endsWith("/deploys")) return [200, []];
    const after = u.searchParams.get("cursor");
    const start = after ? rows.findIndex((r) => r.cursor === after) + 1 : 0;
    return [200, rows.slice(start, start + 100)];
  });
  it("finds a service after the first 100, and lists services when there is no match", async () => {
    const r = await runProviderTool("render_service", { what: "deploys", service: "web-100" }, ctx(f, { render: "r" }));
    expect(JSON.parse(r.content)).toMatchObject({ service: "web-100" });
    const no = await runProviderTool("render_service", { what: "deploys", service: "nope" }, ctx(f, { render: "r" }));
    expect(no.content).toContain("It can see 101 services");
    expect(no.content).toContain("limited to one workspace");
  });
});

describe("Cloudflare", () => {
  const zone = { id: "z1", name: "example.com", status: "active" };
  const zones = (u: URL): Answer | null => (u.pathname.endsWith("/zones") ? [200, { result: [zone].filter((z) => [null, z.name].includes(u.searchParams.get("name"))) }] : null);

  it("finds the zone of a subdomain", async () => {
    const f = stub(zones);
    expect(await findCloudflareZone("cf", "https://shop.example.com/x", f)).toMatchObject({ id: "z1" });
    expect(f.urls).toHaveLength(2);
    expect(await findCloudflareZone("cf", "localhost", f)).toBeNull();
    expect(f.urls).toHaveLength(2);
  });
  it("reads every DNS page, and answers without the settings when the token can't read them", async () => {
    const dns = range(101).map((i) => ({ id: `r${i}`, type: "A", name: `h${i}`, content: "192.0.2.1", ttl: 1 }));
    const f = stub((u) => (u.pathname.endsWith("/settings") ? [403, { errors: [{ message: "Authentication error" }] }] : u.pathname.endsWith("/dns_records") ? [200, { result: page(dns, u, 100) }] : zones(u)));
    const out = JSON.parse((await runProviderTool("cloudflare_zone", { domain: "example.com" }, ctx(f, { cloudflare: "cf" }))).content) as Record<string, unknown>;
    expect(out).toMatchObject({ domain: "example.com", settings: null, dnsRecordCount: 101 });
    expect(String(out.notes)).toContain("Zone Settings: Read");
  });
  it("lists the domains when the zone is not one of them", async () => {
    const r = await runProviderTool("cloudflare_zone", { domain: "other.com" }, ctx(stub(zones), { cloudflare: "cf" }));
    expect(r.content).toContain("It can see 1 domain: example.com.");
  });
  it("connects a token owned by the account, and still refuses a dead one", async () => {
    const f = stub((u) => (u.pathname.endsWith("/verify") ? [401, { errors: [{ message: "Invalid API Token" }] }] : zones(u)));
    await expect(identify("cloudflare", "cfat_1", f)).resolves.toBe("1 domain (example.com)");
    await expect(identify("cloudflare", "cfat_1", stub(() => [401, { errors: [{ message: "Invalid API Token" }] }]))).rejects.toMatchObject({ status: 401 });
  });
});

describe("GitHub and GitLab", () => {
  const gh = (visible: boolean) =>
    stub((u) => (u.pathname === "/user/repos" ? [200, [{ full_name: "acme/site" }, { full_name: "acme/blog" }]] : visible && u.pathname === "/repos/acme/site" ? [200, { default_branch: "main" }] : u.pathname === "/search/code" ? [422, { message: "Validation Failed" }] : null));

  it.each([
    ["github_repo", {}],
    ["github_read_file", { path: "index.html" }],
    ["github_search_code", { query: "noindex" }],
  ])("%s lists the repositories the token can see", async (tool, extra) => {
    const r = await runProviderTool(tool, { repo: "other/site", ...extra }, ctx(gh(false), { github: "ghp_SECRET" }));
    expect(r.isError).toBe(true);
    expect(r.content).toContain("It can see 2 repositories: acme/site, acme/blog.");
    expect(r.content).toContain("resource owner");
    expect(r.content).not.toContain("SECRET");
  });
  it("does not blame the token for a missing file", async () => {
    const r = await runProviderTool("github_read_file", { repo: "acme/site", path: "nope.txt" }, ctx(gh(true), { github: "g" }));
    expect(r.isError).toBe(true);
    expect(r.content).not.toContain("It can see");
  });
  it("tells a 403 rate limit from a missing permission", async () => {
    const byHeader = stub(() => [403, { message: "Forbidden" }, { "x-ratelimit-remaining": "0" }]);
    const byText = stub(() => [403, { message: "You have exceeded a secondary rate limit." }]);
    for (const f of [byHeader, byText]) await expect(identify("github", "g", f)).rejects.toThrow("Too many requests");
    await expect(identify("github", "g", stub(() => [403, { message: "Resource not accessible by personal access token" }]))).rejects.toThrow("lacks a permission");
  });
  it("the readiness check says what the token can see", async () => {
    const r = await runProviderTool("check_deploy_readiness", { repo: "other/site" }, ctx(gh(false), { github: "g", netlify: null, vercel: null }));
    expect(JSON.parse(r.content)).toMatchObject({ verdict: "blocked" });
    expect(r.content).toContain("acme/blog");
  });
  it("GitLab lists its projects, and names a missing file", async () => {
    const f = stub((u) => (u.pathname === "/api/v4/projects" ? [200, [{ id: 1, path_with_namespace: "acme/web" }]] : u.pathname === "/api/v4/projects/acme%2Fweb" ? [200, { id: 1, path_with_namespace: "acme/web", default_branch: "main" }] : null));
    for (const [tool, extra] of [["gitlab_repo", {}], ["gitlab_read_file", { path: "a" }], ["gitlab_search_code", { query: "a" }]] as const) {
      const r = await runProviderTool(tool, { repo: "other/web", ...extra }, ctx(f, { gitlab: "gl" }));
      expect(r.content).toContain("It can see 1 project: acme/web.");
    }
    const file = await runProviderTool("gitlab_read_file", { repo: "acme/web", path: "nope.txt" }, ctx(f, { gitlab: "gl" }));
    expect(file.content).toContain("nope.txt was not found on main");
  });
});

describe("Webflow", () => {
  it("reads every page of pages, and names the site the token covers", async () => {
    const pages = range(101).map((i) => ({ id: `p${i}`, title: `Page ${i}`, slug: `p${i}` }));
    const f = stub((u) => {
      const offset = Number(u.searchParams.get("offset"));
      return u.pathname.endsWith("/pages") ? [200, { pages: pages.slice(offset, offset + 100) }] : [200, { sites: [{ id: "s1", displayName: "Acme" }] }];
    });
    const r = await runProviderTool("webflow_site", { what: "pages" }, ctx(f, { webflow: "w" }));
    expect(f.urls.filter((u) => u.includes("/pages"))).toHaveLength(2);
    expect(r.content).toContain("total");
    const no = await runProviderTool("webflow_site", { what: "site", site: "other.com" }, ctx(f, { webflow: "w" }));
    expect(no.content).toContain("It can see 1 site: Acme.");
  });
});

describe("Shopify and WordPress", () => {
  const shop = { token: "shpat_1", site: "acme.myshopify.com" };

  it("reads redirects past the first 250", async () => {
    const all = range(251, 1).map((id) => ({ id, path: `/${id}`, target: "/" }));
    const f = stub((u) => [200, { redirects: all.filter((r) => r.id > Number(u.searchParams.get("since_id"))).slice(0, 250) }]);
    const r = await runProviderTool("shopify_store", { what: "redirects" }, ctx(f, { shopify: shop }));
    expect(f.urls).toHaveLength(2);
    expect(r.content).toContain("251");
  });
  it.each([
    ["shop_not_permitted", "same Shopify organization"],
    ["application_cannot_be_found", "Copy the Client ID again"],
    ["app_not_installed", "not installed on this store"],
  ])("explains %s without echoing the secret", async (code, text) => {
    const err = await identify("shopify", { token: "secret-1", site: `t-${code.replaceAll("_", "-")}`, user: "cid" }, stub(() => [400, { error: code, error_description: "secret-1" }])).catch((e: unknown) => e);
    expect((err as Error).message).toContain(text);
    expect((err as Error).message).not.toContain("secret-1");
  });
  it("replaces a cached access token the store no longer accepts, once", async () => {
    let issued = 0;
    const f = stub((u, init) => {
      if (u.pathname.endsWith("/access_token")) return [200, { access_token: `shpat_n${++issued}`, expires_in: 86399 }];
      return (init.headers as Record<string, string>)["x-shopify-access-token"] === "shpat_n2" ? [200, { shop: { name: "Acme" } }] : [403, { errors: "scope" }];
    });
    await expect(identify("shopify", { token: "sec", site: "refresh-test", user: "cid" }, f)).resolves.toContain("Acme");
    expect(issued).toBe(2);
  });
  it("names the connected store or site when it refuses a call", async () => {
    const f = stub(() => [403, { errors: "This action requires merchant approval for read_themes scope." }]);
    const s = await runProviderTool("shopify_store", { what: "themes" }, ctx(f, { shopify: shop }));
    expect(s.content).toContain("The connected store is acme.myshopify.com.");
    const w = await runProviderTool("wordpress_site", { what: "info" }, ctx(f, { wordpress: { token: "pw pw", site: "https://example.com", user: "ed" } }));
    expect(w.content).toContain("The connected site is https://example.com.");
  });
});

describe("hosting proposals", () => {
  const run = (action: string, target: string, f: FetchLike) =>
    runProposalTool("propose_hosting_action", { action, target, reason: "x" }, { ...ctx(f, { netlify: "n", vercel: "v", render: "r", webflow: "w", cloudflare: "c" }), conversationId: "c", planId: "pro" });

  it.each([
    ["netlify_redeploy", [nfSite("a")], "It can see 1 site: site-a."],
    ["vercel_redeploy", { projects: [{ id: "p", name: "site" }] }, "It can see 1 project: site."],
    ["render_redeploy", [{ service: { id: "srv-1", name: "web" } }], "It can see 1 service: web."],
    ["webflow_publish", { sites: [{ id: "s", displayName: "Acme" }] }, "It can see 1 site: Acme."],
    ["cloudflare_purge_cache", { result: [{ id: "z", name: "example.com" }] }, "It can see 1 domain: example.com."],
  ])("%s: no match lists what the token can see and proposes nothing", async (action, list, text) => {
    const r = await run(action, "other.dev", stub((u) => (u.pathname.startsWith("/v9/") ? null : [200, list])));
    expect(r.isError).toBe(true);
    expect(r.content).toContain(text);
    expect(create).not.toHaveBeenCalled();
  });
  it("never redeploys a site for part of its address", async () => {
    expect((await run("netlify_redeploy", "app", stub(() => [200, [nfSite("a")]]))).isError).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });
});

describe("setup steps", () => {
  const text = Object.values(TOKEN_HELP).flatMap((h) => h.steps).join("\n");
  it("has no em or en dashes and no outdated claims", () => {
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(text).not.toMatch(/can't be limited|Create Custom Token|Add new token/);
    // Shopify lists UrlRedirect under this scope, not under read_content.
    expect(text).toMatch(/read_online_store_navigation/);
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import { verifyCredential, type Credential, type FetchLike, type Provider } from "@/lib/ask/providers";
import { runProviderTool } from "@/lib/ask/provider-tools";
import { contentFields } from "@/lib/ask/service-kit";

type Route = [part: string, status: number, body: unknown];
type Stub = FetchLike & { calls: { url: string; init: RequestInit }[] };

/** Answers by URL substring, first match wins. */
function stub(...routes: Route[]): Stub {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const hit = routes.find(([part]) => url.includes(part));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const [, status, body] = hit;
    if (status >= 300 && status < 400) return new Response(null, { status, headers: { location: String(body) } });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as Stub;
  fn.calls = calls;
  return fn;
}
const header = (f: Stub, i: number, name: string) => (f.calls[i]?.init.headers as Record<string, string>)[name];
const unbase = (h: string) => Buffer.from(h.replace("Basic ", ""), "base64").toString();

async function ask(provider: Provider, cred: Credential, input: Record<string, unknown>, f: Stub) {
  const r = await runProviderTool("connected_service", { service: provider, ...input }, { workspaceId: "w", tokens: { [provider]: cred }, fetchImpl: f });
  for (const c of f.calls) expect(c.init.method ?? "GET").toBe("GET");
  expect(r.content).not.toContain(cred.token);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked field by field below
  return { isError: r.isError, text: r.content, data: JSON.parse(r.content) as Record<string, any> };
}
const TOKEN = "test-token-0123456789";
const cred = (more: Partial<Credential> = {}): Credential => ({ token: TOKEN, ...more });

describe("CircleCI", () => {
  const pipelines = { items: [
    { id: "p2", number: 12, state: "created", project_slug: "gh/acme/shop", created_at: "2026-12-22T10:00:00Z", trigger: { type: "webhook" }, vcs: { branch: "main", revision: "abcdef1234", commit: { subject: "New header" } }, trigger_parameters: { secret: "leak-me" } },
    { id: "p1", number: 11, state: "created", project_slug: "gh/acme/shop", created_at: "2026-12-21T10:00:00Z", vcs: { branch: "main" } },
  ] };
  const routes: Route[] = [
    ["/me/collaborations", 200, [{ name: "acme", slug: "gh/acme", "vcs-type": "github" }]],
    ["/pipeline?org-slug=", 200, pipelines],
    ["/project/gh/acme/shop/pipeline", 200, pipelines],
    ["/pipeline/p2/workflow", 200, { items: [{ id: "w2", name: "build", status: "failed" }] }],
    ["/pipeline/p1/workflow", 200, { items: [{ id: "w1", name: "build", status: "success" }] }],
    ["/workflow/w2/job", 200, { items: [{ name: "lint", status: "success", job_number: 1 }, { name: "test", status: "failed", job_number: 2 }] }],
    ["/project/gh/acme/shop/2/tests", 200, { items: [{ name: "price is shown", result: "failure", message: "expected 29", file: "price.test.ts" }, { name: "ok", result: "success" }] }],
  ];

  it("names the job and test that failed, never the run's parameters", async () => {
    const f = stub(...routes);
    const { data, text } = await ask("circleci", cred(), { what: "builds", name: "acme/shop" }, f);
    expect(header(f, 0, "circle-token")).toBe(TOKEN);
    expect(data.recentRuns).toHaveLength(2);
    expect(data.latestFailure.jobs).toEqual([{ job: "test", status: "failed", failedTests: [{ test: "price is shown", file: "price.test.ts", message: "expected 29" }] }]);
    expect(text).not.toContain("leak-me");
  });

  it("finds a project by its short name, and lists them", async () => {
    expect((await ask("circleci", cred(), { what: "builds", name: "shop" }, stub(...routes))).data.project).toBe("gh/acme/shop");
    expect((await ask("circleci", cred(), { what: "builds" }, stub(...routes))).data.projects).toEqual([{ project: "acme/shop", name: "gh/acme/shop", lastRunAt: "2026-12-22T10:00:00Z", lastBranch: "main" }]);
    const none = await ask("circleci", cred(), { what: "builds", name: "blog" }, stub(...routes));
    expect(none.isError).toBe(true);
    expect(none.text).toContain("acme/shop");
  });

  it("never builds an address out of dots", async () => {
    const f = stub(...routes);
    await ask("circleci", cred(), { what: "builds", name: "../me" }, f);
    expect(f.calls.every((c) => !c.url.includes(".."))).toBe(true);
  });

  it("turns away a project token before sending it", async () => {
    const f = stub();
    await expect(verifyCredential("circleci", { token: "CCIPRJ_abcdefgh" }, f)).rejects.toThrow(/personal API token/);
    expect(f.calls).toHaveLength(0);
    expect((await verifyCredential("circleci", cred(), stub(...routes))).accountLabel).toBe("1 organization (acme)");
  });
});

describe("Azure DevOps", () => {
  const c = cred({ user: "acme" });
  const routes: Route[] = [
    ["/_apis/projects", 200, { value: [{ name: "Web Shop" }, { name: "Intranet" }] }],
    ["/builds/7/timeline", 200, { records: [
      { name: "Job", type: "Job", result: "failed", issues: [] },
      { name: "npm run build", type: "Task", result: "failed", issues: [{ type: "warning", message: "old node" }, { type: "error", message: "Cannot find module 'x'" }] },
    ] }],
    ["/Web%20Shop/_apis/build/builds", 200, { value: [
      { id: 8, buildNumber: "20261222.2", status: "completed", result: "succeeded", definition: { name: "blog" }, sourceBranch: "refs/heads/main" },
      { id: 7, buildNumber: "20261222.1", status: "completed", result: "failed", definition: { name: "shop" }, sourceBranch: "refs/heads/main", sourceVersion: "abcdef1234", parameters: "{\"key\":\"leak-me\"}", requestedFor: { uniqueName: "someone@acme.com" } },
    ] }],
  ];

  it("says which step failed and why, without parameters or people", async () => {
    const f = stub(...routes);
    const { data, text } = await ask("azuredevops", c, { what: "builds", name: "web shop/shop" }, f);
    expect(unbase(header(f, 0, "authorization"))).toBe(`:${TOKEN}`);
    expect(f.calls[0].url).toContain("https://dev.azure.com/acme/_apis/projects?$top=200&api-version=7.1");
    expect(data.recentBuilds).toHaveLength(1);
    expect(data.recentBuilds[0]).toMatchObject({ pipeline: "shop", result: "failed", branch: "main", sha: "abcdef1" });
    expect(data.latestFailure.failedSteps).toEqual([{ step: "npm run build", errors: ["Cannot find module 'x'"] }]);
    expect(text).not.toMatch(/leak-me|someone@/);
  });

  it("lists projects when there are several, and names them when one is not found", async () => {
    expect((await ask("azuredevops", c, { what: "builds" }, stub(...routes))).data.projects).toEqual(["Web Shop", "Intranet"]);
    expect((await ask("azuredevops", c, { what: "builds", name: "Nope" }, stub(...routes))).text).toContain("Intranet");
  });

  it("reads the organization from its address, and calls a sign-in page a refused token", async () => {
    const ok = await verifyCredential("azuredevops", cred({ user: "https://dev.azure.com/acme/Web" }), stub(...routes));
    expect(ok.credential.user).toBe("acme");
    expect(ok.accountLabel).toBe("acme: 2 projects (Web Shop, ...)");
    await expect(verifyCredential("azuredevops", c, stub(["/_apis/projects", 302, "https://spsprodeus.vssps.visualstudio.com/_signin"]))).rejects.toThrow(/refused.*expired/);
    await expect(verifyCredential("azuredevops", c, stub(["/_apis/projects", 203, "<html>Sign in</html>"]))).rejects.toThrow(/refused|could not read/);
    await expect(verifyCredential("azuredevops", cred({ user: "acme.evil.com" }), stub())).rejects.toThrow(/after dev.azure.com/);
  });
});

describe("hosting", () => {
  it("Linode: servers with their public address, and DNS for the closest domain", async () => {
    const f = stub(
      ["/linode/instances", 200, { data: [{ label: "web-1", status: "offline", region: "us-east", type: "g6-nanode-1", ipv4: ["192.168.1.5", "203.0.113.7"], image: "linode/ubuntu24.04" }], pages: 1 }],
      ["/domains/5/records", 200, { data: [{ type: "A", name: "", target: "203.0.113.7", ttl_sec: 300 }, { type: "MX", name: "", target: "mail.example.com", priority: 10, ttl_sec: 0 }] }],
      ["/domains", 200, { data: [{ id: 5, domain: "example.com", soa_email: "owner@example.com" }] }],
    );
    expect((await ask("linode", cred(), { what: "servers" }, f)).data.servers[0]).toMatchObject({ name: "web-1", status: "offline", publicIp: "203.0.113.7" });
    const dns = await ask("linode", cred(), { what: "dns", name: "shop.example.com" }, f);
    expect(dns.data).toMatchObject({ domain: "example.com", records: [{ type: "A", name: "@", value: "203.0.113.7", ttl: 300 }, { type: "MX", priority: 10, ttl: null }] });
    expect(dns.text).not.toContain("owner@");
    expect((await ask("linode", cred(), { what: "dns", name: "notexample.com" }, f)).isError).toBe(true);
  });

  it("Linode: a token for domains alone still connects", async () => {
    const f = stub(["/linode/instances", 401, { errors: [{ reason: "Your OAuth token is not authorized to use this endpoint." }] }], ["/domains", 200, { data: [{ id: 5, domain: "example.com" }] }]);
    expect((await verifyCredential("linode", cred(), f)).accountLabel).toBe("1 domain (example.com)");
  });

  it("Vultr: reads servers and records, and explains the address lock", async () => {
    const f = stub(
      ["/instances", 200, { instances: [{ label: "shop", main_ip: "203.0.113.9", region: "ewr", os: "Debian 12", status: "active", power_status: "stopped", server_status: "ok", default_password: "leak-me", kvm: "https://leak-me" }] }],
      ["/domains/example.com/records", 200, { records: [{ type: "A", name: "", data: "203.0.113.9", priority: -1, ttl: 300 }] }],
      ["/domains", 200, { domains: [{ domain: "example.com" }] }],
    );
    const servers = await ask("vultr", cred(), { what: "servers", name: "203.0.113.9" }, f);
    expect(servers.data.servers[0]).toMatchObject({ name: "shop", power: "stopped" });
    expect(servers.text).not.toContain("leak-me");
    expect((await ask("vultr", cred(), { what: "dns", name: "example.com" }, f)).data.records).toEqual([{ type: "A", name: "@", value: "203.0.113.9", ttl: 300 }]);
    await expect(verifyCredential("vultr", cred(), stub(["/instances", 401, { error: "Unauthorized IP address", status: 401 }]))).rejects.toThrow(/Access Control/);
  });

  it("Hetzner: servers and DNS, with whether the domain points there", async () => {
    const f = stub(
      ["/servers", 200, { servers: [{ name: "web", status: "running", public_net: { ipv4: { ip: "203.0.113.3" } }, server_type: { name: "cx22" }, location: { name: "fsn1" }, image: { description: "Ubuntu 24.04" } }] }],
      ["/zones/9/rrsets", 200, { rrsets: [{ name: "@", type: "A", ttl: null, records: [{ value: "203.0.113.3" }, { value: "203.0.113.4" }] }] }],
      ["/zones", 200, { zones: [{ id: 9, name: "example.com", status: "ok", authoritative_nameservers: { delegation_status: "invalid" }, primary_nameservers: [{ tsig_key: "leak-me" }] }] }],
    );
    expect((await ask("hetzner", cred(), { what: "servers" }, f)).data.servers[0]).toMatchObject({ name: "web", region: "fsn1", system: "Ubuntu 24.04" });
    const dns = await ask("hetzner", cred(), { what: "dns", name: "www.example.com" }, f);
    expect(dns.data.records).toHaveLength(2);
    expect(dns.data.nameserversPointHere).toBe("invalid");
    expect(dns.text).not.toContain("leak-me");
    expect((await ask("hetzner", cred(), { what: "dns" }, f)).data).toMatchObject({ domains: ["example.com"] });
  });

  it("Kinsta: finds the company from the key, and leaves SSH details out", async () => {
    const company = "54fb80af-576c-4fdc-ba4f-b596c83f15a1";
    const f = stub(
      ["/validate", 200, { name: "MyKavo", expires_at: null, company, status: "active" }],
      ["/sites?company=", 200, { company: { sites: [{ id: "s1", name: "shop", display_name: "Acme Shop", status: "live", site_labels: [], environments: [{ id: "e1", display_name: "Live", is_blocked: false, wordpress_version: "7.0", domains: [{ name: "shop.example.com" }, { name: "*.shop.example.com" }], primaryDomain: { name: "shop.example.com" }, ssh_connection: { ssh_port: "12345", ssh_ip: { external_ip: "198.51.100.1" } }, container_info: { php_engine_version: "php8.3" }, id_edge_cache: null, cdn_cache_id: "x", is_opt_out_from_automatic_php_update: false }] }] } }],
      ["/dns-records", 200, { domain: { dns_records: [{ type: "A", name: "example.com", ttl: 3600, resource_records: [{ value: "203.0.113.1" }] }] } }],
      ["/domains?company=", 200, { company: { domains: [{ id: "d1", name: "example.com", site_id: "s1", is_active: true }] } }],
    );
    const v = await verifyCredential("kinsta", { token: TOKEN }, f);
    expect(v).toMatchObject({ accountLabel: "1 site (Acme Shop)", credential: { user: company } });
    const site = await ask("kinsta", v.credential, { what: "site", name: "https://shop.example.com/" }, f);
    expect(site.data.sites[0].environments[0]).toMatchObject({ name: "Live", mainDomain: "shop.example.com", wordpress: "7.0", php: "8.3", domains: ["shop.example.com"], edgeCache: false, cdn: true, automaticPhpUpdates: true });
    expect(site.text).not.toMatch(/12345|198\.51/);
    expect((await ask("kinsta", v.credential, { what: "dns", name: "example.com" }, f)).data.records).toEqual([{ type: "A", name: "example.com", value: "203.0.113.1", ttl: 3600 }]);
  });

  it("WP Engine: domains, redirects and certificates of one site, no email addresses", async () => {
    const c = cred({ user: "api-user" });
    const f = stub(
      ["/installs/i1/domains", 200, { results: [{ name: "example.com", primary: true, redirects_to: [], secure_all_urls: true }, { name: "www.example.com", primary: false, redirects_to: [{ id: "x", name: "example.com" }] }] }],
      ["/installs/i1/ssl_certificates", 200, { certificates: [{ common_name: "example.com", status: "active", expires_time: "2027-01-02T00:00:00Z", auto_renew: true, approver_email: "owner@example.com" }] }],
      ["/installs?limit=100", 200, { results: [{ id: "i1", name: "acmeshop", environment: "production", status: "active", primary_domain: "example.com", cname: "acmeshop.wpengine.com", php_version: "8.3", wp_version: "7.0" }], next: null }],
    );
    const d = await ask("wpengine", c, { what: "domains", name: "example.com" }, f);
    expect(unbase(header(f, 0, "authorization"))).toBe(`api-user:${TOKEN}`);
    expect(d.data).toMatchObject({ pointDnsTo: "acmeshop.wpengine.com", domains: [{ domain: "example.com", main: true, redirectsTo: null }, { redirectsTo: "example.com" }], certificates: [{ for: "example.com", expires: "2027-01-02T00:00:00Z" }] });
    expect(d.text).not.toContain("owner@");
    const before = f.calls.length;
    expect((await ask("wpengine", c, { what: "domains" }, f)).text).toContain("Give the WP Engine site's name");
    expect(f.calls).toHaveLength(before);
    await expect(verifyCredential("wpengine", { token: TOKEN }, stub())).rejects.toThrow(/both parts/);
  });
});

describe("BigCommerce", () => {
  const routes: Route[] = [
    ["/v2/store", 200, { name: "Acme", secure_url: "https://acme.example", status: "live", currency: "USD", admin_email: "owner@acme.example", address: "1 Road", phone: "555" }],
    ["/v3/catalog/products", 200, { data: [{ name: "Mug", price: 29, sale_price: 0, is_visible: false, availability: "available", inventory_level: 4, inventory_tracking: "product", custom_url: { url: "/mug/" }, page_title: "", meta_description: "A mug" }], meta: { pagination: { total: 120 } } }],
  ];
  const c = cred({ user: "abc123xyz" });

  it("reads products and prices, never the owner's details", async () => {
    const f = stub(...routes);
    const p = await ask("bigcommerce", c, { what: "products", name: "mug & cup" }, f);
    expect(f.calls[0].url).toContain("https://api.bigcommerce.com/stores/abc123xyz/v3/catalog/products?");
    expect(f.calls[0].url).toContain("keyword=mug%20%26%20cup");
    expect(p.data).toMatchObject({ total: 120, products: [{ name: "Mug", price: 29, salePrice: null, visible: false, stock: 4, path: "/mug/", seoTitle: null }] });
    expect((await ask("bigcommerce", c, { what: "site" }, f)).text).not.toMatch(/owner@|1 Road|555/);
  });

  it("takes the store hash or the whole API path, and nothing that leads elsewhere", async () => {
    for (const user of ["abc123xyz", "https://api.bigcommerce.com/stores/abc123xyz/v3/", "stores/ABC123xyz"]) {
      expect((await verifyCredential("bigcommerce", cred({ user }), stub(...routes))).credential.user).toBe("abc123xyz");
    }
    for (const user of ["https://evil.example/stores/abc123xyz", "../v2", ""]) {
      const f = stub(...routes);
      await expect(verifyCredential("bigcommerce", cred({ user }), f)).rejects.toThrow(/store hash/);
      expect(f.calls).toHaveLength(0);
    }
  });
});

describe("content systems", () => {
  it("contentFields: finds a price however deep it is, and stops at a limit", () => {
    const entry = { _uid: "x", body: [{ component: "plan", price: "$29", _uid: "y", cta: { url: "/signup" } }], live: true, empty: null, sys: { id: "z" } };
    expect(contentFields(entry)).toEqual({ fields: { "body.0.component": "plan", "body.0.price": "$29", "body.0.cta.url": "/signup", live: true } });
    const big = contentFields({ rows: Array.from({ length: 200 }, (_, i) => ({ t: `row ${i}` })) });
    expect(Object.keys(big.fields)).toHaveLength(60);
    expect(big.cut).toBe(true);
  });

  it("Contentful: reads entries by words or type, and finds a space kept in Europe", async () => {
    const routes: Route[] = [
      ["/content_types", 200, { items: [{ sys: { id: "plan" }, name: "Plan", displayField: "name" }] }],
      ["/entries", 200, { total: 1, items: [{ sys: { updatedAt: "2026-12-20T00:00:00Z", contentType: { sys: { id: "plan" } } }, fields: { name: "Pro", price: 39 } }] }],
      ["cdn.eu.contentful.com/spaces/space1", 200, { name: "Acme site" }],
      ["cdn.contentful.com/spaces/space1", 404, { message: "The resource could not be found." }],
    ];
    const v = await verifyCredential("contentful", cred({ user: "space1" }), stub(...routes));
    expect(v).toMatchObject({ accountLabel: "Acme site", credential: { site: "eu" } });
    const f = stub(...routes);
    const r = await ask("contentful", v.credential, { what: "content", name: "Pro & more" }, f);
    expect(r.data.entries).toEqual([{ title: "Pro", type: "Plan", updatedAt: "2026-12-20T00:00:00Z", fields: { name: "Pro", price: 39 } }]);
    expect(f.calls[1].url).toContain("query=Pro%20%26%20more");
    await ask("contentful", v.credential, { what: "content", name: "plan" }, f);
    expect(f.calls.at(-1)!.url).toContain("content_type=plan");
    await expect(verifyCredential("contentful", { token: "CFPAT-abcdefgh", user: "space1" }, stub())).rejects.toThrow(/Content Delivery/);
  });

  it("Sanity: only published documents, and a name can't change the query", async () => {
    const f = stub(["api.sanity.io", 200, { result: [{ _id: "a", _type: "plan", _updatedAt: "2026-12-20T00:00:00Z", title: "Pro", slug: { current: "pro" }, price: 39 }] }]);
    const evil = '"] | *[_type == "secret"';
    const r = await ask("sanity", cred({ user: "abc12xyz", site: "production" }), { what: "content", name: evil }, f);
    const url = new URL(f.calls[0].url);
    expect(url.origin).toBe("https://abc12xyz.api.sanity.io");
    expect(url.searchParams.get("query")).toContain('_id in path("*")');
    expect(url.searchParams.get("query")).not.toContain("secret");
    expect(JSON.parse(url.searchParams.get("$q")!)).toBe(evil);
    expect(r.data.entries[0]).toMatchObject({ title: "Pro", slug: "pro", fields: { price: 39, title: "Pro" } });
    expect((await verifyCredential("sanity", cred({ user: "abc12xyz" }), stub(["/production?", 200, { result: 12 }]))).accountLabel).toBe("production: 12 published documents");
    for (const bad of [{ user: "evil.com/x" }, { user: "abc12xyz", site: "../x" }]) await expect(verifyCredential("sanity", cred(bad), stub())).rejects.toThrow(/project ID|dataset/);
  });

  it("Storyblok: follows its one redirect on the same host, never to another", async () => {
    const story = { name: "Pricing", full_slug: "pricing", published_at: "2026-12-20", content: { _uid: "1", component: "page", body: [{ component: "plan", price: "$39" }] } };
    const f = stub(["cv=9", 200, { stories: [story] }], ["/v2/cdn/stories", 301, `https://api-us.storyblok.com/v2/cdn/stories?cv=9&token=${TOKEN}`], ["/spaces/me", 200, { space: { name: "Acme", domain: "https://acme.example/" } }]);
    const r = await ask("storyblok", cred({ site: "us" }), { what: "content", name: "https://acme.example/pricing" }, f);
    expect(f.calls[0].url).toContain("by_slugs=pricing");
    expect(r.data.entries[0]).toMatchObject({ title: "Pricing", path: "pricing", fields: { "body.0.price": "$39" } });

    const away = stub(["evil.example", 200, { stories: [] }], ["/v2/cdn/stories", 301, "https://evil.example/v2/cdn/stories"]);
    expect((await ask("storyblok", cred({ site: "us" }), { what: "content", name: "pricing" }, away)).isError).toBe(true);
    expect(away.calls.some((c) => c.url.includes("evil"))).toBe(false);
  });

  it("Storyblok: finds the region that knows the key, and says when none does", async () => {
    const v = await verifyCredential("storyblok", { token: TOKEN }, stub(["api-us.storyblok.com", 200, { space: { name: "Acme" } }], ["storyblok.com", 401, { error: "Unauthorized" }]));
    expect(v).toMatchObject({ accountLabel: "Acme", credential: { site: "us" } });
    await expect(verifyCredential("storyblok", { token: TOKEN }, stub(["storyblok.com", 401, { error: "Unauthorized" }]))).rejects.toThrow(/refused/);
  });

  it("Prismic: searches the published version, and quotes can't change the search", async () => {
    const f = stub(
      ["/documents/search", 200, { total_results_size: 1, results: [{ uid: "pricing", type: "page", url: "/pricing", lang: "en-us", last_publication_date: "2026-12-20", data: { title: [{ type: "heading1", text: "Pricing", spans: [] }], slices: [{ primary: { price: "$39" } }] } }] }],
      ["/api/v2", 200, { refs: [{ ref: "draft" }, { ref: "live", isMasterRef: true }], types: { page: "Page" }, languages: [{ name: "English" }] }],
    );
    const r = await ask("prismic", cred({ user: "acme" }), { what: "content", name: 'pricing")]] [[at(x,"y' }, f);
    const url = new URL(f.calls[1].url);
    expect(url.origin).toBe("https://acme.cdn.prismic.io");
    expect(url.searchParams.get("ref")).toBe("live");
    expect(url.searchParams.get("q")!.match(/"/g)).toHaveLength(2);
    expect(r.data.entries[0]).toMatchObject({ title: "Pricing", type: "Page", path: "/pricing", fields: { "slices.0.primary.price": "$39" } });
    expect(r.data.entries[0].fields["title.0"]).toBe("Pricing");
    expect((await verifyCredential("prismic", cred({ user: "https://acme.prismic.io" }), f)).accountLabel).toBe("acme: 1 content type");
    await expect(verifyCredential("prismic", cred({ user: "a_b" }), stub())).rejects.toThrow(/repository name/);
  });
});

it("never lets a key come back in an error from the new services", async () => {
  const one: [Provider, Partial<Credential>, string][] = [
    ["circleci", {}, "builds"], ["azuredevops", { user: "acme" }, "builds"], ["linode", {}, "servers"], ["vultr", {}, "servers"], ["hetzner", {}, "servers"], ["kinsta", { user: "c" }, "site"],
    ["wpengine", { user: "u" }, "site"], ["bigcommerce", { user: "abc1" }, "site"], ["contentful", { user: "s1" }, "content"], ["sanity", { user: "abc1" }, "content"], ["storyblok", {}, "content"], ["prismic", { user: "acme" }, "content"],
  ];
  for (const [provider, more, what] of one) {
    const r = await ask(provider, cred(more), { what }, stub(["", 403, { message: `Key ${TOKEN} is not allowed` }]));
    expect(r.isError, provider).toBe(true);
    expect(r.text, provider).toMatch(/refused|permission/);
  }
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import { verifyCredential, type Credential, type FetchLike, type Provider } from "@/lib/ask/providers";
import { runProviderTool } from "@/lib/ask/provider-tools";
import { edgeGrid, ovhSignature, zoneFileRecords } from "@/lib/ask/network-services";
import { pageQuery } from "@/lib/ask/site-services";

type Route = [part: string, status: number, body: unknown];
type Stub = FetchLike & { calls: { url: string; init: RequestInit }[] };

/** Answers by URL (or request body, or x-amz-target) substring, first match wins. */
function stub(...routes: Route[]): Stub {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const asked = `${decodeURIComponent(url)} ${String(init.body ?? "")} ${(init.headers as Record<string, string>)["x-amz-target"] ?? ""}`;
    const hit = routes.find(([part]) => asked.includes(part));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const [, status, body] = hit;
    if (status >= 300 && status < 400) return new Response(null, { status, headers: { location: String(body) } });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as Stub;
  fn.calls = calls;
  return fn;
}
const urls = (f: Stub) => f.calls.map((c) => decodeURIComponent(c.url));
const headers = (f: Stub, i = 0) => f.calls[i]?.init.headers as Record<string, string>;

/** Services that read with POST. */
const POST_READS = ["https://codedeploy.", "https://app.harness.io/"];
async function ask(service: string, provider: Provider, cred: Credential, input: Record<string, unknown>, f: Stub) {
  const r = await runProviderTool("connected_service", { service, ...input }, { workspaceId: "w", tokens: { [provider]: cred }, fetchImpl: f });
  for (const c of f.calls) if (!POST_READS.some((u) => c.url.startsWith(u))) expect(c.init.method ?? "GET").toBe("GET");
  expect(r.content).not.toContain(cred.token);
  expect(r.content).not.toContain("leak-me");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked field by field below
  return { isError: r.isError, text: r.content, data: JSON.parse(r.content) as Record<string, any> };
}
const TOKEN = "test-token-0123456789";
const cred = (more: Partial<Credential> = {}): Credential => ({ token: TOKEN, ...more });

describe("what a name asks for", () => {
  it("tells an address from a title", () => {
    expect(pageQuery("https://acme.com/plans/our-pricing?x=1")).toEqual({ path: "/plans/our-pricing", last: "our-pricing", isPath: true });
    expect(pageQuery("/pricing/")).toEqual({ path: "/pricing", last: "pricing", isPath: true });
    expect(pageQuery("https://acme.com")).toEqual({ path: "/", last: "", isPath: true });
    expect(pageQuery("acme.com/plans/pricing").path).toBe("/plans/pricing");
    for (const title of ["Our pricing", "What does it cost?", "24/7 support for you"]) expect(pageQuery(title).isPath).toBe(false);
  });
});

describe("Strapi", () => {
  const site = "https://cms.example.com";
  // The shape a real Strapi 5 answers with.
  const page = { id: 2, documentId: "h0s2", title: "Pricing", slug: "pricing", price: 29, body: [{ type: "paragraph", children: [{ type: "text", text: "Agency is $79 a month." }] }], author: { username: "leak-me", email: "leak-me@example.com", bio: "Writes" }, updatedAt: "2026-12-02T00:00:00.000Z", publishedAt: "2026-12-02T00:00:00.000Z" };
  const list = (...data: unknown[]) => ({ data, meta: { pagination: { total: data.length } } });

  it("connects with the content types to read, and says which one is wrong", async () => {
    const f = stub(["/api/pages", 200, list(page)], ["/api/homepage", 200, { data: { heading: "Hi" }, meta: {} }]);
    const v = await verifyCredential("strapi", { token: TOKEN, site: `${site}/admin/settings`, user: "pages, /api/Homepage pages" }, f);
    expect(v).toEqual({ accountLabel: "cms.example.com: 2 published entries", credential: { token: TOKEN, site, user: "pages, homepage" } });
    expect(headers(f).authorization).toBe(`Bearer ${TOKEN}`);
    const wrong = (user: string, ...r: Route[]) => verifyCredential("strapi", { token: TOKEN, site, user }, stub(...r));
    await expect(wrong("posts")).rejects.toThrow(/nothing published called "posts"/);
    await expect(wrong("pages", ["/api/pages", 403, {}])).rejects.toThrow(/can't read "pages".*Read-only/);
    await expect(wrong("pages", ["/api/pages", 401, {}])).rejects.toThrow(/refused/);
    await expect(wrong("pages, users")).rejects.toThrow(/never reads people/);
    await expect(wrong("../admin")).rejects.toThrow(/not an API ID/);
    await expect(wrong(" , ")).rejects.toThrow(/Enter the content types/);
    await expect(verifyCredential("strapi", { token: TOKEN, site: "https://10.0.0.8", user: "pages" }, stub())).rejects.toThrow(/IP address/);
  });

  it("finds a page by its address and gives its words, never a person's account", async () => {
    const other = { title: "About pricing changes", slug: "news", updatedAt: "2026-12-20T00:00:00.000Z" };
    const f = stub(["/api/pages", 200, list(other, page)], ["/api/articles", 403, {}]);
    const { data } = await ask("strapi", "strapi", cred({ site, user: "pages, articles" }), { what: "content", name: "https://acme.com/pricing" }, f);
    expect(data.entries[0]).toMatchObject({ title: "Pricing", slug: "pricing", fields: { price: 29, "body.0.children.0.text": "Agency is $79 a month.", "author.bio": "Writes" } });
    expect(urls(f)[0]).toContain("_q=pricing");
  });

  it("reads Strapi 4, where the fields are one level down", async () => {
    const f = stub(["/api/pages", 200, list({ id: 1, attributes: { title: "Pricing", slug: "pricing", price: 31, updatedAt: "2026-01-01" } })]);
    const { data } = await ask("strapi", "strapi", cred({ site, user: "pages" }), { what: "content", name: "pages" }, f);
    expect(data.entries[0]).toMatchObject({ title: "Pricing", slug: "pricing", fields: { "price": 31 } });
  });

  it("fails when every type is refused, instead of saying nothing is there", async () => {
    const { isError } = await ask("strapi", "strapi", cred({ site, user: "pages" }), { what: "content" }, stub(["/api/pages", 401, {}]));
    expect(isError).toBe(true);
  });
});

describe("Drupal", () => {
  const site = "https://www.example.com";
  const me = { meta: { links: { me: { meta: { id: "382a" } } } } };
  const links = { "node--article": {}, "node--page": {}, "user--user": {}, "node_type--node_type": {} };
  const node = (type: string, title: string, alias: string | null, body = "") => ({ type: `node--${type}`, attributes: { drupal_internal__nid: 5, status: true, title, changed: "2026-12-01T00:00:00+00:00", path: { alias }, body: { value: body, format: "basic_html", processed: body, summary: null } } });

  it("notices a wrong password, which Drupal answers like a visitor", async () => {
    const v = (body: unknown, status = 200) => verifyCredential("drupal", { token: TOKEN, site: `${site}/user/login`, user: "kavo" }, stub(["/jsonapi", status, body]));
    expect(await v({ links, ...me })).toEqual({ accountLabel: "www.example.com: 2 content types (article, ...)", credential: { token: TOKEN, user: "kavo", site } });
    await expect(v({ links, meta: [] })).rejects.toThrow(/did not accept the sign-in/);
    await expect(v({}, 404)).rejects.toThrow(/no JSON:API/);
  });

  it("finds a page by address even when its title says something else", async () => {
    const f = stub(["CONTAINS", 200, { data: [] }], ["/node/page", 200, { data: [node("page", "What it costs", "/pricing", "<p>Pro is <strong>$29</strong> a month.</p>"), node("page", "Other", "/other")] }], ["/node/article", 200, { data: [] }], ["/jsonapi", 200, { links, ...me }]);
    const { data } = await ask("drupal", "drupal", cred({ site, user: "kavo" }), { what: "content", name: "/pricing" }, f);
    expect(data.matches).toBe(1);
    expect(data.entries[0]).toMatchObject({ title: "What it costs", path: "/pricing", fields: { body: "Pro is $29 a month." } });
    // Only published pages, and never the list of users.
    for (const u of urls(f).slice(1)) expect(u).toContain("filter[status]=1");
    expect(urls(f).some((u) => u.includes("/user"))).toBe(false);
  });
});

describe("AWS CodeDeploy", () => {
  const aws = cred({ user: "AKIDEXAMPLE", site: "eu-west-1" });
  const deployment = (id: string, group: string, status: string, createTime: number, more = {}) => ({ deploymentId: id, deploymentGroupName: group, status, createTime, revision: { gitHubLocation: { repository: "acme/shop", commitId: "abcdef1234567" } }, ...more });

  it("shows the failed step with the end of its log", async () => {
    const f = stub(
      ["ListApplications", 200, { applications: ["shop"] }],
      ["ListDeploymentGroups", 200, { deploymentGroups: ["production"] }],
      ["ListDeployments", 200, { deployments: ["d-2", "d-1"] }],
      ["BatchGetDeployments", 200, { deploymentsInfo: [deployment("d-1", "production", "Succeeded", 1_700_000_000), deployment("d-2", "production", "Failed", 1_700_000_100.5, { errorInformation: { code: "HEALTH_CONSTRAINTS", message: "Too few healthy instances" } })] }],
      ["ListDeploymentTargets", 200, { targetIds: ["i-1"] }],
      ["BatchGetDeploymentTargets", 200, { deploymentTargets: [{ deploymentTargetType: "InstanceTarget", instanceTarget: { targetId: "i-1", lifecycleEvents: [{ lifecycleEventName: "Install", status: "Succeeded" }, { lifecycleEventName: "ApplicationStart", status: "Failed", diagnostics: { errorCode: "ScriptFailed", scriptName: "start.sh", message: "exit code 1", logTail: "npm: not found" } }] } }] }],
    );
    const { data } = await ask("aws_codedeploy", "aws", aws, { what: "deploys", name: "shop" }, f);
    expect(data.recentDeploys.map((d: { status: string }) => d.status)).toEqual(["Failed", "Succeeded"]);
    expect(data.latestFailure).toMatchObject({ error: "HEALTH_CONSTRAINTS Too few healthy instances", sha: "abcdef1", at: "2023-11-14T22:15:00.500Z", failedSteps: [{ target: "i-1", step: "ApplicationStart", script: "start.sh", reason: "ScriptFailed: exit code 1", endOfLog: "npm: not found" }] });
    expect(f.calls.every((c) => c.url === "https://codedeploy.eu-west-1.amazonaws.com/" && /\.(List|BatchGet)/.test((c.init.headers as Record<string, string>)["x-amz-target"] ?? ""))).toBe(true);
    expect(headers(f).authorization).toContain("/eu-west-1/codedeploy/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-target");
  });

  it("does not call a fixed deploy a failure, and says which permission is missing", async () => {
    const f = stub(["ListApplications", 200, { applications: ["shop"] }], ["ListDeploymentGroups", 200, { deploymentGroups: ["production"] }], ["ListDeployments", 200, { deployments: ["d-1", "d-2"] }], ["BatchGetDeployments", 200, { deploymentsInfo: [deployment("d-1", "production", "Failed", 1), deployment("d-2", "production", "Succeeded", 2)] }]);
    expect((await ask("aws_codedeploy", "aws", aws, { what: "deploys", name: "shop" }, f)).data.latestFailure).toBeUndefined();
    const refused = await ask("aws_codedeploy", "aws", aws, { what: "deploys" }, stub(["ListApplications", 400, { __type: "AccessDeniedException", Message: "no" }]));
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("codedeploy:ListApplications");
  });
});

describe("Contentstack", () => {
  const stack = cred({ user: "blt-stack-key", site: "eu", team: "production" });
  const types: Route = ["content_types?include_count", 200, { content_types: [{ uid: "author", title: "Author" }, { uid: "page", title: "Page", options: { is_page: true } }], count: 2 }];
  const pricing = { uid: "u1", title: "Pricing", url: "/pricing", updated_at: "2026-12-01", created_by: "leak-me", publish_details: { user: "leak-me" }, price: 29, body: { type: "doc", children: [{ type: "p", children: [{ text: "Agency is $79" }] }] } };

  it("checks the region, the environment and the key", async () => {
    const v = (more: Partial<Credential>, ...r: Route[]) => verifyCredential("contentstack", { token: TOKEN, user: "blt-stack-key", team: "production", ...more }, stub(...r));
    expect(await v({ site: "EU" }, types, ["/entries", 200, { entries: [] }])).toEqual({ accountLabel: "production: 2 content types (Author, ...)", credential: { token: TOKEN, user: "blt-stack-key", site: "eu", team: "production" } });
    expect((await v({ site: "aws-na" }, types, ["/entries", 200, { entries: [] }])).credential.site).toBe("us");
    await expect(v({ site: "mars" })).rejects.toThrow(/region is one of/);
    await expect(v({ team: "" })).rejects.toThrow(/environment/);
    await expect(v({}, types, ["/entries", 422, {}])).rejects.toThrow(/not for the environment "production"/);
    await expect(v({}, ["content_types", 412, {}])).rejects.toThrow(/region is the one your stack is in/);
  });

  it("finds a page by address in its own region, pages first", async () => {
    const f = stub(types, ["content_types/page/entries", 200, { entries: [{ title: "Pricing FAQ", url: "/faq" }, pricing] }], ["/entries", 200, { entries: [] }]);
    const { data } = await ask("contentstack", "contentstack", stack, { what: "content", name: "https://acme.com/pricing" }, f);
    expect(data.entries[0]).toMatchObject({ title: "Pricing", url: "/pricing", fields: { price: 29, "body.children.0.children.0.text": "Agency is $79" } });
    expect(f.calls.every((c) => c.url.startsWith("https://eu-cdn.contentstack.com/v3/"))).toBe(true);
    expect(urls(f)[1]).toContain('content_types/page/entries?environment=production&query={"$or":[{"url":"/pricing"},{"title":{"$regex":"pricing","$options":"i"}}]}');
    expect(headers(f)).toMatchObject({ api_key: "blt-stack-key", access_token: TOKEN });
  });

  it("searches for a title as words, not as a pattern", async () => {
    const f = stub(types, ["/entries", 200, { entries: [] }]);
    await ask("contentstack", "contentstack", stack, { what: "content", name: "What is $29 (Pro)?" }, f);
    expect(urls(f)[1]).toContain(JSON.stringify("What is \\$29 \\(Pro\\)\\?"));
  });
});

describe("Builder.io", () => {
  const el = (name: string, options: unknown, children: unknown[] = []) => ({ "@type": "@builder.io/sdk:Element", id: "builder-1", component: { name, options }, children });
  const page = {
    name: "Pricing page",
    published: "published",
    lastUpdated: 1_700_000_000_000,
    createdBy: "leak-me",
    data: { title: "Pricing", url: "/pricing", themeId: false, blocks: [el("Columns", { columns: [{ blocks: [el("Text", { text: "<p>Pro is <b>$29</b></p>" })] }], space: 20 }), { "@type": "@builder.io/sdk:Element", id: "x", children: [el("Core:Button", { text: "Start free", link: "/signup" })] }] },
  };

  it("refuses a private key and a model with nothing in it", async () => {
    const v = (token: string, user?: string, ...r: Route[]) => verifyCredential("builder", { token, user }, stub(...r));
    expect(await v(TOKEN, undefined, ["/content/page", 200, { results: [page] }])).toEqual({ accountLabel: "1 published entry in page", credential: { token: TOKEN, user: "page" } });
    await expect(v("bpk-0123456789abcdef")).rejects.toThrow(/private key/);
    await expect(v(TOKEN, "page", ["/content/page", 200, { results: [] }])).rejects.toThrow(/nothing is published in page/);
    await expect(v(TOKEN, "../x")).rejects.toThrow(/model names/);
  });

  it("gives the words and links on a page, however deep they are", async () => {
    const f = stub(["/content/page", 200, { results: [page, { ...page, published: "draft" }] }]);
    const { data } = await ask("builder", "builder", cred({ user: "page" }), { what: "content", name: "/pricing" }, f);
    expect(data.matches).toBe(1);
    expect(data.entries[0]).toMatchObject({ title: "Pricing", url: "/pricing", updatedAt: "2023-11-14T22:13:20.000Z", fields: { "text.0": "Pro is $29", "text.1": "Start free", "text.2": "Link: /signup" } });
    expect(urls(f)[0]).toContain("query.data.url=/pricing");
  });

  it("finds a page by its title, then reads it in full", async () => {
    const f = stub(["query.data.url=/pricing", 200, { results: [page] }], ["fields=", 200, { results: [{ name: "Pricing page", data: { title: "Pricing", url: "/pricing" } }, { name: "Home", data: { title: "Home", url: "/" } }] }]);
    const { data } = await ask("builder", "builder", cred({ user: "page" }), { what: "content", name: "pricing" }, f);
    expect(data.matches).toBe(1);
    expect(data.entries[0].fields["text.0"]).toBe("Pro is $29");
  });
});

describe("Magento", () => {
  const site = "https://shop.example.com";
  const shirt = { sku: "SHIRT-1", name: "Blue shirt", price: 29, status: 1, visibility: 4, type_id: "simple", custom_attributes: [{ attribute_code: "url_key", value: "blue-shirt" }, { attribute_code: "meta_title", value: "Blue shirt | Acme" }, { attribute_code: "special_price", value: "19.000000" }, { attribute_code: "cost", value: "leak-me" }] };

  it("connects with a token made for only some of it, and explains the setting", async () => {
    const v = (raw: string, ...r: Route[]) => verifyCredential("magento", { token: TOKEN, site: raw }, stub(...r));
    expect(await v(`${site}/admin_x1/dashboard`, ["storeConfigs", 401, {}], ["/products", 200, { total_count: 3 }])).toEqual({ accountLabel: "Store on shop.example.com", credential: { token: TOKEN, site } });
    expect((await v(`${site}/restaurant`, ["storeConfigs", 200, []])).credential.site).toBe(`${site}/restaurant`);
    await expect(v(site, ["/rest/", 401, { message: "The consumer isn't authorized" }])).rejects.toThrow(/standalone Bearer tokens is set to Yes/);
    await expect(v(site)).rejects.toThrow(/No Magento API/);
  });

  it("reads a product's price, sale and stock", async () => {
    const f = stub(["/products/SHIRT-1", 200, { extension_attributes: { stock_item: { qty: 4, is_in_stock: true } } }], ["/products?", 200, { items: [{ ...shirt, sku: "SHIRT-2", name: "Blue shirt, long" }, shirt], total_count: 2 }]);
    const { data } = await ask("magento", "magento", cred({ site }), { what: "products", name: "Blue shirt" }, f);
    expect(data.products[0]).toMatchObject({ sku: "SHIRT-1", price: 29, specialPrice: "19.000000", enabled: true, shown: "in the catalog and search", urlKey: "blue-shirt", seoTitle: "Blue shirt | Acme", inStock: true, quantity: 4 });
    expect(urls(f)[0]).toContain("[filters][0][field]=sku&searchCriteria[filter_groups][0][filters][0][value]=Blue shirt&searchCriteria[filter_groups][0][filters][0][condition_type]=eq&searchCriteria[filter_groups][0][filters][1][field]=name&searchCriteria[filter_groups][0][filters][1][value]=%Blue shirt%");
  });

  it("still answers when stock is not allowed, and finds a product by address", async () => {
    const f = stub(["/products/SHIRT-1", 401, {}], ["/products?", 200, { items: [shirt], total_count: 1 }]);
    const { data } = await ask("magento", "magento", cred({ site }), { what: "products", name: `${site}/blue-shirt.html` }, f);
    expect(data.products[0]).not.toHaveProperty("inStock");
    expect(urls(f)[0]).toContain("[field]=url_key&searchCriteria[filter_groups][0][filters][0][value]=blue-shirt&");
  });

  it("reads the home page's words", async () => {
    const f = stub(["cmsPage/search", 200, { items: [{ identifier: "home", title: "Home page", content: "<h1>Sale: 20% off</h1>", active: true }], total_count: 1 }]);
    const { data } = await ask("magento", "magento", cred({ site }), { what: "pages", name: `${site}/` }, f);
    expect(data.entries[0]).toMatchObject({ url: "/", live: true, fields: { content: "Sale: 20% off" } });
  });
});

describe("Duda", () => {
  const user = "api-user";
  const site = { site_name: "a1b2", site_domain: "www.acme.com", publish_status: "PUBLISHED", last_published_date: "2026-12-01T10:00:00", certificate_status: "FAILED", force_https: true, site_seo: { title: "Acme", no_index: true }, site_business_info: { email: "leak-me@example.com" } };

  it("connects in its region", async () => {
    const f = stub(["/sites/multiscreen", 200, { results: [site], total_responses: 1 }]);
    expect(await verifyCredential("duda", { token: TOKEN, user, site: "EU" }, f)).toEqual({ accountLabel: "1 site (www.acme.com)", credential: { token: TOKEN, user, site: "eu" } });
    expect(urls(f)[0]).toMatch(/^https:\/\/api\.eu\.duda\.co\//);
    await expect(verifyCredential("duda", { token: TOKEN, user, site: "asia" }, f)).rejects.toThrow(/us or eu/);
  });

  it("says a certificate failed and which pages hide from Google", async () => {
    const f = stub(["/a1b2/pages", 200, { results: [{ title: "Pricing", path: "pricing", seo: { title: "Pricing", no_index: true } }] }], ["/sites/multiscreen", 200, { results: [site], total_responses: 1 }]);
    const c = cred({ user, site: "us" });
    expect((await ask("duda", "duda", c, { what: "site", name: "acme.com" }, f)).data).toMatchObject({ status: "published", lastPublished: "2026-12-01T10:00:00Z", certificate: "failed", noIndex: true });
    expect((await ask("duda", "duda", c, { what: "pages", name: "acme.com" }, f)).data.pages[0]).toMatchObject({ path: "pricing", noIndex: true });
    expect((await ask("duda", "duda", c, { what: "pages" }, f)).isError).toBe(true);
  });
});

describe("OVHcloud", () => {
  const keys = cred({ user: "app-key", team: "consumer-key", site: "eu" });
  const ZONE = `$TTL 3600
@\tIN SOA dns200.anycast.me. leak-me.ovh.net. (2026121500 86400 3600 3600000 60)
                      IN NS     dns200.anycast.me.
                  600 IN A      203.0.113.7
                      IN MX     10 mx1.mail.ovh.net.
www                   IN CNAME  acme.netlify.app.
                      IN TXT    "v=spf1 include:mx.ovh.com ~all; x"
`;

  it("signs as OVHcloud's own library does, and never sends the secret", async () => {
    // Made with npm ovh 2.0.3's signRequest.
    expect(ovhSignature("secret", "consumer", "https://eu.api.ovh.com/1.0/domain", 1_700_000_000)).toBe("$1$eec5d8c5a2ce338fbd9de1d5a72d41e680c8cad0");
    const f = stub(["/domain", 200, ["acme.com"]]);
    const v = await verifyCredential("ovh", { token: TOKEN, user: "app-key", team: "consumer-key" }, f);
    expect(v).toEqual({ accountLabel: "1 domain (acme.com)", credential: keys });
    expect(JSON.stringify(f.calls)).not.toContain(TOKEN);
    await expect(verifyCredential("ovh", { token: TOKEN, user: "app-key" }, f)).rejects.toThrow(/all three keys/);
    await expect(verifyCredential("ovh", { token: TOKEN, user: "app-key", team: "consumer-key" }, stub(["/1.0/", 403, { message: "This call has not been granted" }]))).rejects.toThrow(/allow GET/);
  });

  it("turns a zone file into records", async () => {
    expect(zoneFileRecords(ZONE)).toEqual([
      { type: "NS", name: "@", value: "dns200.anycast.me." },
      { type: "A", name: "@", value: "203.0.113.7", ttl: 600 },
      { type: "MX", name: "@", value: "mx1.mail.ovh.net.", priority: 10 },
      { type: "CNAME", name: "www", value: "acme.netlify.app." },
      { type: "TXT", name: "www", value: '"v=spf1 include:mx.ovh.com ~all; x"' },
    ]);
    expect(zoneFileRecords("@ IN SOA ns. host. (\n 1 ; serial\n 2 3 4 5 )\nwww IN 60 A 203.0.113.9")).toEqual([{ type: "A", name: "www", value: "203.0.113.9", ttl: 60 }]);
    const { data } = await ask("ovh", "ovh", keys, { what: "dns", name: "www.acme.com" }, stub(["/export", 200, JSON.stringify(ZONE)], ["/domain/zone", 200, ["acme.com"]]));
    expect(data).toMatchObject({ domain: "acme.com" });
    expect(data.records).toHaveLength(5);
  });

  it("finds the hosting plan a website is on, and says it is blocked", async () => {
    const f = stub(["/attachedDomain/www.acme.com", 200, { domain: "www.acme.com", path: "www", ssl: false, status: "created" }], ["/attachedDomain", 200, ["acme.com", "www.acme.com"]], ["/hosting/web/acme.cluster1", 200, { state: "hardBloqued", offer: "PRO_2014", token: "leak-me", phpVersions: [{ version: "8.3", support: "SUPPORTED" }] }], ["/hosting/web", 200, ["acme.cluster1"]]);
    const { data } = await ask("ovh", "ovh", keys, { what: "site", name: "https://www.acme.com/" }, f);
    expect(data).toMatchObject({ plan: "acme.cluster1", state: "blocked by OVHcloud", php: ["8.3 (supported)"] });
  });
});

describe("Akamai", () => {
  const host = "akab-abc.luna.akamaiapis.net";
  const keys = cred({ site: host, user: "akab-client", team: "akab-access" });

  it("signs as Akamai's own library does, and only talks to Akamai", async () => {
    // Made with npm akamai-edgegrid's src/auth.js.
    expect(edgeGrid({ token: "secret", user: "client", team: "access" }, `https://${host}/papi/v1/hostnames?limit=5`, new Date("2026-12-23T04:05:06Z"), "nonce-1")).toBe("EG1-HMAC-SHA256 client_token=client;access_token=access;timestamp=20261223T04:05:06+0000;nonce=nonce-1;signature=569/hhjlEnL2AaVCWGZyJ6uBg0M5O0Nt+KYB8kVfrVA=");
    const f = stub(["/papi/v1/hostnames", 200, { hostnames: { items: [{ cnameFrom: "www.acme.com" }], totalItems: 1 } }]);
    expect(await verifyCredential("akamai", { token: TOKEN, site: `https://${host}/`, user: "akab-client", team: "akab-access" }, f)).toEqual({ accountLabel: "1 domain (www.acme.com)", credential: keys });
    expect(JSON.stringify(f.calls)).not.toContain(TOKEN);
    await expect(verifyCredential("akamai", { token: TOKEN, site: "akamaiapis.net.evil.com", user: "a", team: "b" }, f)).rejects.toThrow(/host looks like/);
  });

  it("shows where a domain points and what went live last", async () => {
    const item = { cnameFrom: "www.acme.com", propertyId: "prp_1", propertyName: "acme", contractId: "ctr_1", groupId: "grp_1", latestVersion: 8, productionCnameTo: "www.acme.com.edgekey.net" };
    const f = stub(["/activations", 200, { activations: { items: [{ propertyVersion: 7, network: "PRODUCTION", status: "ACTIVE", submitDate: "2026-12-01T00:00:00Z", notifyEmails: ["leak-me@example.com"] }] } }], ["/papi/v1/hostnames", 200, { hostnames: { items: [item], totalItems: 1 } }]);
    const { data } = await ask("akamai", "akamai", keys, { what: "cdn", name: "acme.com" }, f);
    expect(data).toMatchObject({ property: "acme", latestVersion: 8, activeInProduction: 7, domains: [{ domain: "www.acme.com", pointsTo: "www.acme.com.edgekey.net" }] });
  });

  it("reads records without the zone's transfer key", async () => {
    const f = stub(["/recordsets", 200, { recordsets: [{ name: "acme.com", type: "A", ttl: 60, rdata: ["203.0.113.1", "203.0.113.2"] }, { name: "acme.com", type: "SOA", rdata: ["x leak-me 1 2 3"] }] }], ["/zones", 200, { zones: [{ zone: "acme.com", type: "PRIMARY", tsigKey: { secret: "leak-me" } }] }]);
    expect((await ask("akamai", "akamai", keys, { what: "dns", name: "acme.com" }, f)).data.records).toHaveLength(2);
    expect((await ask("akamai", "akamai", keys, { what: "dns" }, f)).data.domains).toEqual(["acme.com"]);
  });
});

describe("Harness", () => {
  const token = ["sat", "AccountId123", "tokenid", "secretpart"].join(".");
  const keys: Credential = { token, site: "app.harness.io", user: "AccountId123" };
  const projects: Route = ["/ng/api/projects", 200, { data: { content: [{ project: { orgIdentifier: "default", identifier: "shop", name: "Shop" } }], totalItems: 1 } }];
  const run = (id: string, status: string, endTs: number, more = {}) => ({ planExecutionId: id, pipelineIdentifier: "deploy", name: "Deploy", runSequence: endTs, status, startTs: 1, endTs, executionTriggerInfo: { triggerType: "WEBHOOK", triggeredBy: { identifier: "leak-me@example.com" } }, ...more });

  it("takes the account from the token, and asks when it is not there", async () => {
    const f = stub(projects);
    expect(await verifyCredential("harness", { token }, f)).toEqual({ accountLabel: "1 project (Shop)", credential: keys });
    expect(urls(f)[0]).toContain("accountIdentifier=AccountId123");
    await expect(verifyCredential("harness", { token: "sat.tokenid.secretpart" }, f)).rejects.toThrow(/account ID/);
    await expect(verifyCredential("harness", { token, site: "evil.example.com" }, f)).rejects.toThrow(/address is one of/);
  });

  it("names the step that failed and why", async () => {
    const f = stub(projects, ["/execution/v2/e2", 200, { data: { executionGraph: { nodeMap: { a: { name: "Build", stepType: "IntegrationStageStepPMS", status: "Failed", startTs: 1, failureInfo: { message: "stage failed" } }, b: { name: "npm test", stepType: "Run", status: "Failed", startTs: 2, failureInfo: { message: "exit status 1" } }, c: { name: "Install", stepType: "Run", status: "Success" } } } } }], ["/execution/summary", 200, { data: { content: [run("e2", "Failed", 20, { failureInfo: { message: "1 step failed" } }), run("e1", "Success", 10)] } }]);
    const { data } = await ask("harness", "harness", keys, { what: "builds", name: "shop" }, f);
    expect(data.recentBuilds).toHaveLength(2);
    expect(data.latestFailure).toMatchObject({ pipeline: "Deploy", trigger: "webhook", error: "1 step failed", failedSteps: [{ step: "npm test", type: "Run", reason: "exit status 1" }] });
    // The only POST lists runs.
    expect(f.calls.filter((c) => c.init.method === "POST").every((c) => c.url.includes("/pipelines/execution/summary?"))).toBe(true);
  });

  it("does not report a pipeline that has passed since", async () => {
    const f = stub(projects, ["/execution/summary", 200, { data: { content: [run("e2", "Success", 20), run("e1", "Failed", 10)] } }]);
    expect((await ask("harness", "harness", keys, { what: "builds", name: "default/shop" }, f)).data.latestFailure).toBeUndefined();
  });
});

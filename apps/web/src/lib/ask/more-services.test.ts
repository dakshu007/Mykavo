import { describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import { BRANDS } from "@/components/ask/brand-logos";
import { all, parseXml, signAwsGet, textAt } from "@/lib/ask/aws-sign";
import { CONNECTED_SERVICE_TOOL, SERVICE_READS } from "@/lib/ask/more-services";
import { listed } from "@/lib/ask/service-kit";
import { CONNECT_FIELDS, MORE_PROVIDERS, PROVIDERS, PROVIDER_GROUPS, ProviderError, TOKEN_HELP, label, verifyCredential, type Credential, type FetchLike, type Provider } from "@/lib/ask/providers";
import { PROVIDER_TOOLS, runProviderTool } from "@/lib/ask/provider-tools";
import { toolActivityLabel } from "@/lib/ask/tool-labels";

type Route = [part: string, status: number, body: unknown];
type Stub = FetchLike & { calls: { url: string; init: RequestInit }[] };

/** Answers by URL (or request body) substring, first match wins. Strings are sent as they are. */
function stub(...routes: Route[]): Stub {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const hit = routes.find(([part]) => url.includes(part) || String(init.body ?? "").includes(part));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const [, status, body] = hit;
    if (status >= 300 && status < 400) return new Response(null, { status, headers: { location: String(body) } });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as Stub;
  fn.calls = calls;
  return fn;
}
const header = (f: Stub, i: number, name: string) => (f.calls[i]?.init.headers as Record<string, string>)[name];

const SECRET = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY";
// Amazon's documentation example, not a real key. Put together here so secret
// scanners don't report it.
const KEY_ID = "IOSFODNN7EXAMPLE";
const AWS: Credential = { token: SECRET, user: `AKIA${KEY_ID}`, site: "eu-west-1" };

async function ask(provider: Provider, cred: Credential | string, input: Record<string, unknown>, f: Stub) {
  const r = await runProviderTool("connected_service", { service: provider, ...input }, { workspaceId: "w", tokens: { [provider]: cred }, fetchImpl: f });
  return { isError: r.isError, text: r.content, data: JSON.parse(r.content) as Record<string, never> };
}

describe("AWS signing", () => {
  it("matches AWS's published examples", () => {
    const now = new Date("2015-08-30T12:36:00Z");
    const keys = { accessKeyId: "AKIDEXAMPLE", secretAccessKey: SECRET };
    // The "get-vanilla" case of AWS's Signature Version 4 test suite.
    expect(signAwsGet("https://example.amazonaws.com/", { keys, region: "us-east-1", service: "service", now }).authorization).toContain(
      "Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
    // The IAM ListUsers walk-through in the AWS documentation.
    const iam = signAwsGet("https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08", {
      keys,
      region: "us-east-1",
      service: "iam",
      now,
      extra: { "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
    });
    expect(iam.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7",
    );
    expect(iam.authorization).not.toContain(SECRET);
  });

  it("reads AWS's XML, entities included, and ignores declarations", () => {
    const root = parseXml('<?xml version="1.0"?><!DOCTYPE x><A xmlns="u"><B><C>1 &amp; 2</C></B><B><C/></B><!-- <B/> --></A>');
    expect(all(root, "A", "B")).toHaveLength(2);
    expect(textAt(root, "A", "B", "C")).toBe("1 & 2");
    expect(textAt(root, "A", "Nope")).toBeNull();
  });
});

describe("every new service", () => {
  it("has a name, a guide, fields, a group and something to read", () => {
    const grouped = PROVIDER_GROUPS.flatMap((g) => g.providers);
    expect([...grouped].sort()).toEqual([...PROVIDERS].sort());
    for (const p of MORE_PROVIDERS) {
      expect(label(p)).toBeTruthy();
      expect(TOKEN_HELP[p].url).toMatch(/^https:\/\//);
      expect(TOKEN_HELP[p].steps.length).toBeGreaterThan(1);
      expect(TOKEN_HELP[p].steps.join(" ")).not.toMatch(/[\u2013\u2014]/);
      expect(CONNECT_FIELDS[p].filter((f) => f.secret).map((f) => f.name)).toEqual(["token"]);
      expect(SERVICE_READS[p].length).toBeGreaterThan(0);
      expect(BRANDS[p] ?? ["aws", "heroku", "azuredevops", "kinsta", "prismic", "azure", "ns1", "dnsmadeeasy", "builder", "magento", "duda", "harness"].includes(p)).toBeTruthy();
      expect(toolActivityLabel("connected_service", { service: p })).toMatch(/^Reading /);
    }
  });

  it("is one tool, added after the ones that were there", () => {
    expect(PROVIDER_TOOLS.at(-1)).toBe(CONNECTED_SERVICE_TOOL);
    expect(new Set(PROVIDER_TOOLS.map((t) => t.name)).size).toBe(PROVIDER_TOOLS.length);
  });

  it("says so when it is not connected, or asked for something it doesn't have", async () => {
    const f = stub();
    const r = await runProviderTool("connected_service", { service: "heroku", what: "deploys" }, { workspaceId: "w", tokens: { heroku: null }, fetchImpl: f });
    expect(r.content).toContain("Heroku is not connected");
    expect((await ask("heroku", "t0ken-value", { what: "products" }, f)).text).toContain("heroku can be asked for: deploys, domains");
    expect((await ask("heroku", "t0ken-value", { what: "secrets" }, f)).isError).toBe(true);
    expect(f.calls).toHaveLength(0);
  });

  it("never lets a key follow a redirect or come back in an error", async () => {
    const away = stub(["/apps", 302, "https://evil.example/collect"]);
    const r = await ask("heroku", "heroku-secret-123", { what: "deploys" }, away);
    expect(r.isError).toBe(true);
    expect(away.calls).toHaveLength(1);
    expect(away.calls[0]?.init.redirect).toBe("manual");
    const echo = stub(["/apps", 401, { message: "Bad token heroku-secret-123" }]);
    const e = await ask("heroku", "heroku-secret-123", { what: "deploys" }, echo);
    expect(e.text).toContain("[hidden]");
    expect(e.text).not.toContain("heroku-secret-123");
  });

  it("refuses a key with line breaks or stray characters before sending it", async () => {
    const f = stub();
    await expect(verifyCredential("digitalocean", { token: "dop_v1_abc\ndef" }, f)).rejects.toThrow("complete key");
    expect(f.calls).toHaveLength(0);
  });

  it("cuts long lists between rows, never inside one", () => {
    const out = listed("rows", Array.from({ length: 900 }, (_, i) => ({ i, text: "x".repeat(60) })));
    expect((out.rows as unknown[]).length).toBeLessThan(900);
    expect(out.total).toBe(900);
    expect(JSON.stringify(out).length).toBeLessThan(12_000);
  });
});

describe("AWS", () => {
  const identity = (arn: string) => `<GetCallerIdentityResponse><GetCallerIdentityResult><Arn>${arn}</Arn><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`;

  it("connects a read-only user and names the account", async () => {
    const f = stub(["sts.eu-west-1.amazonaws.com", 200, identity("arn:aws:iam::123456789012:user/MyKavo")]);
    const v = await verifyCredential("aws", AWS, f);
    expect(v.accountLabel).toBe("Account 123456789012 (MyKavo), eu-west-1");
    expect(v.credential).toEqual(AWS);
    expect(header(f, 0, "authorization")).toMatch(new RegExp(`^AWS4-HMAC-SHA256 Credential=AKIA${KEY_ID}/\\d{8}/eu-west-1/sts/`));
  });

  it("turns away root keys, temporary keys and made-up regions", async () => {
    await expect(verifyCredential("aws", AWS, stub(["sts.", 200, identity("arn:aws:iam::123456789012:root")]))).rejects.toThrow("root account");
    await expect(verifyCredential("aws", { ...AWS, user: `ASIA${KEY_ID}` }, stub())).rejects.toThrow("temporary key");
    const f = stub();
    await expect(verifyCredential("aws", { ...AWS, site: "evil.example/#" }, f)).rejects.toThrow("AWS region");
    expect(f.calls).toHaveLength(0);
  });

  it("explains a refusal with AWS's own words", async () => {
    const f = stub(["cloudfront", 403, "<ErrorResponse><Error><Code>AccessDenied</Code><Message>User is not authorized to perform: cloudfront:ListDistributions</Message></Error></ErrorResponse>"]);
    expect((await ask("aws", AWS, { what: "cdn" }, f)).text).toContain("cloudfront:ListDistributions");
  });

  it("reads a distribution by its domain", async () => {
    const dist = (id: string, cname: string) =>
      `<DistributionSummary><Id>${id}</Id><Status>Deployed</Status><DomainName>${id}.cloudfront.net</DomainName><Aliases><Items><CNAME>${cname}</CNAME></Items></Aliases><Origins><Items><Origin><DomainName>origin.example.com</DomainName></Origin></Items></Origins><DefaultCacheBehavior><TrustedSigners><Enabled>false</Enabled></TrustedSigners><ViewerProtocolPolicy>redirect-to-https</ViewerProtocolPolicy></DefaultCacheBehavior><Enabled>true</Enabled></DistributionSummary>`;
    const f = stub(["cloudfront", 200, `<DistributionList><Items>${dist("e1", "www.example.com")}${dist("e2", "shop.example.com")}</Items><IsTruncated>false</IsTruncated></DistributionList>`]);
    const { data } = await ask("aws", AWS, { what: "cdn", name: "https://example.com/" }, f);
    expect(data.distributions).toEqual([expect.objectContaining({ id: "e1", domain: "e1.cloudfront.net", enabled: true, origins: ["origin.example.com"], viewerProtocol: "redirect-to-https" })]);
  });

  it("reads DNS records from the closest zone, never a lookalike", async () => {
    const f = stub(
      ["/rrset", 200, "<ListResourceRecordSetsResponse><ResourceRecordSets><ResourceRecordSet><Name>\\052.shop.example.com.</Name><Type>CNAME</Type><TTL>300</TTL><ResourceRecords><ResourceRecord><Value>target.example.net</Value></ResourceRecord></ResourceRecords></ResourceRecordSet><ResourceRecordSet><Name>shop.example.com.</Name><Type>A</Type><AliasTarget><DNSName>d1.cloudfront.net.</DNSName></AliasTarget></ResourceRecordSet></ResourceRecordSets></ListResourceRecordSetsResponse>"],
      ["/hostedzone", 200, "<ListHostedZonesResponse><HostedZones><HostedZone><Id>/hostedzone/Z1</Id><Name>example.com.</Name></HostedZone><HostedZone><Id>/hostedzone/Z2</Id><Name>shop.example.com.</Name></HostedZone></HostedZones></ListHostedZonesResponse>"],
    );
    const { data } = await ask("aws", AWS, { what: "dns", name: "www.shop.example.com" }, f);
    expect(f.calls[1]?.url).toContain("/hostedzone/Z2/rrset");
    expect(data.records).toEqual([
      { type: "CNAME", name: "*.shop.example.com", values: ["target.example.net"], alias: null, ttl: "300" },
      { type: "A", name: "shop.example.com", values: [], alias: "d1.cloudfront.net", ttl: null },
    ]);
    expect((await ask("aws", AWS, { what: "dns", name: "notexample.com" }, f)).isError).toBe(true);
  });

  it("says which step of an Amplify deploy failed", async () => {
    const f = stub(
      ["/jobs/7", 200, { job: { steps: [{ stepName: "BUILD", status: "FAILED", statusReason: "npm run build failed" }] } }],
      ["/jobs?", 200, { jobSummaries: [{ jobId: "7", status: "FAILED", commitMessage: "Fix header\n\nmore", startTime: 1_797_000_000 }] }],
      ["/apps?", 200, { apps: [{ appId: "d1", name: "site", defaultDomain: "d1.amplifyapp.com", environmentVariables: { SECRET: "hunter2" }, productionBranch: { branchName: "feature/x" } }] }],
    );
    const r = await ask("aws", AWS, { what: "deploys", name: "site" }, f);
    expect(f.calls[1]?.url).toContain("/branches/feature%2Fx/jobs");
    expect(r.data.failedSteps).toEqual([{ step: "BUILD", reason: "npm run build failed" }]);
    expect(r.text).not.toContain("hunter2");
  });
});

describe("hosting", () => {
  it("DigitalOcean: connects a token limited to apps, and names the failed step", async () => {
    const f = stub(
      ["/account", 403, { id: "forbidden", message: "You are not authorized" }],
      ["/deployments", 200, { deployments: [{ phase: "ERROR", cause: "commit abc", progress: { steps: [{ name: "build", status: "ERROR", steps: [{ name: "web", status: "ERROR", reason: { message: "exit code 1" } }] }] } }] }],
      ["/apps", 200, { apps: [{ id: "a1", spec: { name: "web", domains: [{ domain: "example.com" }], services: [{ github: { repo: "a/b", branch: "main" } }], envs: [{ key: "K", value: "hunter2" }] }, live_url: "https://web.ondigitalocean.app" }] }],
    );
    expect((await verifyCredential("digitalocean", { token: "dop_v1_abcdef" }, f)).accountLabel).toBe("1 app");
    const r = await ask("digitalocean", "dop_v1_abcdef", { what: "deploys", name: "example.com" }, f);
    expect(r.data.recentDeploys).toEqual([expect.objectContaining({ status: "ERROR", failedSteps: [{ step: "web", reason: "exit code 1" }] })]);
    expect(r.text).not.toContain("hunter2");
  });

  it("DigitalOcean: an account with no apps still answers", async () => {
    expect((await ask("digitalocean", "dop_v1_abcdef", { what: "deploys" }, stub(["/apps", 200, { apps: null }]))).data.apps).toEqual([]);
  });

  it("Railway: a refused token is refused even though it answers 200", async () => {
    await expect(verifyCredential("railway", { token: "railway-token" }, stub(["graphql", 200, { errors: [{ message: "Not Authorized" }], data: null }]))).rejects.toThrow("not a project token");
  });

  it("Railway: reads deploys and the log of a build that is still broken", async () => {
    const f = stub(
      ["buildLogs", 200, { data: { buildLogs: [{ message: "\u001b[31mnpm ERR!\u001b[0m missing script" }] } }],
      ["deployments(", 200, { data: { project: { services: { edges: [{ node: { id: "s1", name: "web" } }] }, environments: { edges: [{ node: { id: "e1", name: "production" } }] } }, deployments: { edges: [{ node: { id: "d2", status: "FAILED", serviceId: "s1", environmentId: "e1" } }, { node: { id: "d1", status: "SUCCESS", serviceId: "s1", environmentId: "e1" } }] } } }],
      ["projects(", 200, { data: { projects: { edges: [{ node: { id: "p1", name: "Shop" } }] } } }],
    );
    const { data } = await ask("railway", "railway-token", { what: "deploys", name: "shop" }, f);
    expect(data.lastFailure).toEqual({ service: "web", endOfBuildLog: "npm ERR! missing script" });
  });

  it("Fly.io: uses the organization, and leaves environment variables out", async () => {
    const f = stub(["/machines", 200, [{ name: "m1", state: "started", region: "iad", config: { env: { SECRET: "hunter2" } }, checks: [{ name: "http", status: "critical", output: "connection refused" }] }]], ["/apps?", 200, { apps: [{ name: "shop", machine_count: 1 }] }]);
    const v = await verifyCredential("fly", { token: "Bearer FlyV1 fm2_abc", user: "acme" }, f);
    expect(v).toEqual({ accountLabel: "acme: 1 app (shop)", credential: { token: "FlyV1 fm2_abc", user: "acme" } });
    expect(f.calls[0]?.url).toContain("org_slug=acme");
    const r = await ask("fly", v.credential, { what: "servers", name: "shop.fly.dev" }, f);
    expect(r.text).toContain("connection refused");
    expect(r.text).not.toContain("hunter2");
  });

  it("Heroku: newest releases first, never a dyno's command", async () => {
    const f = stub(
      ["/releases", 200, [{ version: 12, status: "failed", description: "Deploy abc", current: false }]],
      ["/builds", 200, [{ status: "succeeded", created_at: "2026-01-01" }, { status: "failed", created_at: "2026-02-01" }]],
      ["/dynos", 200, [{ name: "web.1", state: "crashed", command: "run --key=hunter2" }]],
      ["/apps", 200, [{ name: "shop", web_url: "https://shop-1.herokuapp.com/" }]],
    );
    const r = await ask("heroku", "HRKU-token", { what: "deploys", name: "shop" }, f);
    expect(header(f, 1, "range")).toContain("order=desc");
    expect((r.data.recentBuilds as { status: string }[])[0]?.status).toBe("failed");
    expect(r.text).toContain("crashed");
    expect(r.text).not.toContain("hunter2");
  });
});

describe("CDN", () => {
  it("Bunny.net: reads a pull zone without its security key", async () => {
    const f = stub(["/pullzone", 200, { Items: [{ Name: "shop", OriginUrl: "https://origin.example.com", Enabled: true, ZoneSecurityKey: "hunter2", Hostnames: [{ Value: "cdn.example.com", HasCertificate: false }] }] }]);
    const r = await ask("bunny", "bnyscpd_key", { what: "cdn", name: "cdn.example.com" }, f);
    expect(header(f, 0, "accesskey")).toBe("bnyscpd_key");
    expect(r.data.pullZone).toMatchObject({ name: "shop", origin: "origin.example.com", hostnames: [{ host: "cdn.example.com", certificate: false }] });
    expect(r.text).not.toContain("hunter2");
  });

  it("Bunny.net: a key for DNS alone still connects and lists", async () => {
    const f = stub(["/pullzone", 403, { Message: "no" }], ["/dnszone", 200, { Items: [{ Id: 1, Domain: "example.com", Records: [{ Type: 2, Name: "www", Value: "x.b-cdn.net" }] }] }]);
    expect((await verifyCredential("bunny", { token: "bnyscpd_key" }, f)).accountLabel).toBe("1 domain (example.com)");
    expect((await ask("bunny", "bnyscpd_key", { what: "dns", name: "www.example.com" }, f)).data.records).toEqual([{ type: "CNAME", name: "www", value: "x.b-cdn.net", ttl: null }]);
    const list = await runProviderTool("list_connected_services", {}, { workspaceId: "w", tokens: { ...Object.fromEntries(PROVIDERS.map((p) => [p, null])), bunny: "bnyscpd_key" }, fetchImpl: f });
    const all = JSON.parse(list.content) as Record<string, unknown>;
    expect(all.bunny).toMatchObject({ domains: [{ domain: "example.com" }] });
    expect(all.netlify).toBe("not connected");
    expect(all).not.toHaveProperty("aws");
    expect(all.notConnectedButAvailable).toContain("AWS");
  });

  it("Fastly: finds a service by its domain, without its keys", async () => {
    const f = stub(["/s1/details", 200, { name: "one", active_version: { number: 1, domains: [{ name: "a.example.com" }] } }], ["/s2/details", 200, { name: "two", active_version: { number: 4, domains: [{ name: "www.example.com" }], backends: [{ name: "o", address: "1.2.3.4", port: 443, use_ssl: true, ssl_client_key: "hunter2" }], settings: { "general.default_ttl": 3600 } } }], ["/service?", 200, [{ id: "s1", name: "one" }, { id: "s2", name: "two" }]]);
    const r = await ask("fastly", "fastly-token", { what: "cdn", name: "example.com" }, f);
    expect(r.data).toMatchObject({ service: "two", activeVersion: 4, defaultCacheSeconds: 3600 });
    expect(r.text).not.toContain("hunter2");
  });
});

describe("sites and stores", () => {
  const WOO: Credential = { site: "https://shop.example.com", user: "ck_1234567890", token: "cs_1234567890" };

  it("WooCommerce: checks both keys on the customer's own host", async () => {
    const f = stub(["/wp-json/wc/v3/products", 200, [{ name: "Mug", price: "12.00", regular_price: "15.00", sale_price: "12.00", on_sale: true, stock_status: "outofstock" }]]);
    const v = await verifyCredential("woocommerce", { ...WOO, site: "shop.example.com/wp-admin/" }, f);
    expect(v).toEqual({ accountLabel: "Store on shop.example.com", credential: WOO });
    expect(header(f, 0, "authorization")).toBe(`Basic ${Buffer.from("ck_1234567890:cs_1234567890").toString("base64")}`);
    const r = await ask("woocommerce", WOO, { what: "products", name: "mug" }, f);
    expect(r.data.products).toEqual([expect.objectContaining({ name: "Mug", price: "12.00", onSale: true, stock: "outofstock" })]);
    expect(f.calls.every((c) => !/orders|customers/.test(c.url))).toBe(true);
  });

  it("WooCommerce and Ghost: private addresses and swapped keys never get a request", async () => {
    const f = stub();
    await expect(verifyCredential("woocommerce", { ...WOO, site: "https://127.0.0.1" }, f)).rejects.toThrow("not an IP address");
    await expect(verifyCredential("woocommerce", { ...WOO, site: "http://shop.example.com" }, f)).rejects.toThrow("must use https");
    await expect(verifyCredential("woocommerce", { ...WOO, user: "cs_x1234567", token: "ck_x1234567" }, f)).rejects.toThrow("consumer key starts with ck_");
    await expect(verifyCredential("ghost", { site: "https://example.ghost.io", token: "5f3a:abcdef" }, f)).rejects.toThrow("Admin API key");
    expect(f.calls).toHaveLength(0);
    // Without a stub the real transport checks where the name points.
    await expect(verifyCredential("ghost", { site: "https://localhost.localdomain", token: "22444f78447824223cefc48062" })).rejects.toBeInstanceOf(ProviderError);
  });

  it("Ghost: reads posts, and an error never shows the key in the address", async () => {
    const cred = { site: "https://example.ghost.io", token: "22444f78447824223cefc48062" };
    const f = stub(["/ghost/api/content/posts/", 200, { posts: [{ title: "Hello", url: "https://example.com/hello/", meta_title: null }], meta: { pagination: { total: 1 } } }], ["/settings/", 200, { settings: { title: "Example" } }]);
    expect((await verifyCredential("ghost", { ...cred, site: "https://example.ghost.io/ghost/" }, f)).accountLabel).toBe("Example (example.ghost.io)");
    expect((await ask("ghost", cred, { what: "posts" }, f)).data).toMatchObject({ published: 1, posts: [{ title: "Hello", seoTitle: null }] });
    const bad = await ask("ghost", cred, { what: "site" }, stub(["/settings/", 401, { errors: [{ message: `Unknown key ${cred.token}` }] }]));
    expect(bad.text).not.toContain(cred.token);
    expect(bad.text).toContain("example.ghost.io");
  });

  it("Wix: sends the key and site, and falls back for stores on the older catalog", async () => {
    const cred = { user: "1a2b3c4d-1111-2222-3333-444455556666", token: "IST.abcdef" };
    const f = stub(["/site-properties", 200, { properties: { siteDisplayName: "Studio", email: "owner@example.com" } }], ["/stores/v3/", 428, { message: "CATALOG_V1_SITE" }], ["/stores-reader/v1/", 200, { products: [{ name: "Print", visible: true, productPageUrl: { base: "https://studio.example/", path: "/product-page/print" }, price: { formatted: { price: "$20.00", discountedPrice: "$15.00" } } }] }]);
    expect((await verifyCredential("wix", cred, f)).accountLabel).toBe("Studio");
    expect(header(f, 0, "authorization")).toBe("IST.abcdef");
    expect(header(f, 0, "wix-site-id")).toBe(cred.user);
    expect((await ask("wix", cred, { what: "site" }, f)).text).not.toContain("owner@example.com");
    expect((await ask("wix", cred, { what: "products" }, f)).data.products).toEqual([expect.objectContaining({ name: "Print", url: "https://studio.example/product-page/print", price: "$15.00" })]);
    await expect(verifyCredential("wix", { ...cred, user: "my-site" }, f)).rejects.toThrow("site ID");
  });

  it("Squarespace: reads the site, and products with prices", async () => {
    const f = stub(["/authorization/website", 200, { title: "Bakery", url: "https://bakery.example" }], ["/v2/commerce/products", 200, { products: [{ name: "Cake", isVisible: false, variants: [{ pricing: { basePrice: { value: "30.00", currency: "USD" }, onSale: true, salePrice: { value: "25.00" } } }] }], pagination: { hasNextPage: true } }]);
    expect((await verifyCredential("squarespace", { token: "sq-key-12345" }, f)).accountLabel).toBe("Bakery");
    const { data } = await ask("squarespace", "sq-key-12345", { what: "products" }, f);
    expect(data).toMatchObject({ products: [{ name: "Cake", visible: false, price: "30.00 USD", salePrice: "25.00" }], total: "at least 1" });
  });

  it("HubSpot: reads pages of both kinds, and connects without the domains permission", async () => {
    const f = stub(["/cms/domains", 403, { message: "missing scope" }], ["/site-pages", 200, { results: [{ name: "Home", url: "https://www.example.com", htmlTitle: "Home", metaDescription: "" }] }], ["/landing-pages", 200, { results: [{ name: "Offer", url: "https://www.example.com/offer" }] }]);
    expect((await verifyCredential("hubspot", { token: "pat-na1-12345" }, f)).accountLabel).toBe("www.example.com");
    const { data } = await ask("hubspot", "pat-na1-12345", { what: "pages" }, f);
    expect((data.pages as { kind: string }[]).map((p) => p.kind)).toEqual(["website page", "landing page"]);
  });
});

describe("builds", () => {
  const run = (tokens: Partial<Record<Provider, string>>, input: object, f: Stub) => runProviderTool("connected_service", { what: "builds", ...input }, { workspaceId: "w", tokens, fetchImpl: f });

  it("GitHub Actions: names the failed step and its error", async () => {
    const f = stub(
      ["/annotations", 200, [{ annotation_level: "failure", path: "a.ts", start_line: 3, message: "Type error" }, { annotation_level: "warning", message: "old node" }]],
      ["/runs/9/jobs", 200, { jobs: [{ id: 5, name: "test", conclusion: "failure", steps: [{ name: "Install", conclusion: "success" }, { name: "Run tests", conclusion: "failure" }] }, { id: 6, name: "lint", conclusion: "success" }] }],
      ["/actions/runs", 200, { workflow_runs: [{ id: 10, name: "CI", conclusion: "success", head_sha: "abcdef123" }, { id: 9, name: "CI", conclusion: "failure" }] }],
    );
    const r = JSON.parse((await run({ github: "ghp_token" }, { service: "github_actions", name: "acme/site" }, f)).content) as { latestFailure: { jobs: unknown[] } };
    expect(r.latestFailure.jobs).toEqual([{ job: "test", failedSteps: ["Run tests"], errors: [{ file: "a.ts", line: 3, message: "Type error" }] }]);
  });

  it("GitHub Actions: says which permission is missing", async () => {
    const r = await run({ github: "ghp_token" }, { service: "github_actions", name: "acme/site" }, stub(["/actions/runs", 403, { message: "Resource not accessible by personal access token" }]));
    expect(r.content).toContain("Actions > Read");
  });

  it("GitLab CI/CD: the end of the failed job's log, without colour codes", async () => {
    const f = stub(["/trace", 200, "section_start:1:x\r\u001b[0Kbuild\n\u001b[31mERROR: exit 1\u001b[0m\n"], ["/pipelines/4/jobs", 200, [{ id: 8, name: "build", stage: "build", failure_reason: "script_failure" }]], ["/pipelines?", 200, [{ id: 4, status: "failed", ref: "main" }]]);
    const r = await run({ gitlab: "glpat-token" }, { service: "gitlab_ci", name: "acme/web/site" }, f);
    expect(f.calls[0]?.url).toContain("/projects/acme%2Fweb%2Fsite/pipelines");
    expect(r.content).toContain("ERROR: exit 1");
    expect(r.content).not.toContain("[31m");
  });

  it("needs a real repository name", async () => {
    const f = stub();
    for (const name of [undefined, "site", "../../user", "a/..", "a/b?x=1"]) {
      expect((await run({ github: "t0ken" }, { service: "github_actions", name }, f)).isError).toBe(true);
    }
    expect(f.calls).toHaveLength(0);
  });
});

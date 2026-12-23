import { createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));
vi.mock("@/lib/ask/connections", () => ({ tokenFor: async () => null, credentialFor: async () => null }));

import { verifyCredential, type Credential, type FetchLike, type Provider } from "@/lib/ask/providers";
import { runProviderTool } from "@/lib/ask/provider-tools";
import { isSame } from "@/lib/ask/service-kit";

type Route = [part: string, status: number, body: unknown];
type Stub = FetchLike & { calls: { url: string; init: RequestInit }[] };

/** Answers by URL substring, first match wins. */
function stub(...routes: Route[]): Stub {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const hit = routes.find(([part]) => decodeURIComponent(url).includes(part));
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const [, status, body] = hit;
    if (status >= 300 && status < 400) return new Response(null, { status, headers: { location: String(body) } });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as Stub;
  fn.calls = calls;
  return fn;
}
const headers = (f: Stub, part: string) => f.calls.find((c) => decodeURIComponent(c.url).includes(part))?.init.headers as Record<string, string>;

/** Signing in is the only thing ever sent with POST. */
const SIGN_IN = ["https://oauth2.googleapis.com/token", "https://login.microsoftonline.com/"];

async function ask(service: string, provider: Provider, cred: Credential, input: Record<string, unknown>, f: Stub) {
  const r = await runProviderTool("connected_service", { service, ...input }, { workspaceId: "w", tokens: { [provider]: cred }, fetchImpl: f });
  for (const c of f.calls) if (!SIGN_IN.some((u) => c.url.startsWith(u))) expect(c.init.method ?? "GET").toBe("GET");
  expect(r.content).not.toContain(cred.token);
  expect(r.content).not.toContain("leak-me");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked field by field below
  return { isError: r.isError, text: r.content, data: JSON.parse(r.content) as Record<string, any> };
}
const TOKEN = "test-token-0123456789";
const cred = (more: Partial<Credential> = {}): Credential => ({ token: TOKEN, ...more });

describe("matching a name", () => {
  it("compares addresses by host, and everything else whole", () => {
    expect(isSame("https://www.acme.com/pricing", "acme.com")).toBe(true);
    expect(isSame("Shop", "shop")).toBe(true);
    expect(isSame("acme/shop", "acme/docs")).toBe(false);
    expect(isSame("Web / Shop / Build", "Web / Docs / Build")).toBe(false);
    expect(isSame("acme/shop", "acme")).toBe(false);
  });
});

describe("Google Cloud", () => {
  let google: Credential;
  let publicKey: string;
  let file: Record<string, string>;
  beforeAll(() => {
    // Made fresh for every run, so no key is ever in the code.
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    publicKey = pair.publicKey;
    google = { token: pair.privateKey, user: "mykavo@acme-prod.iam.gserviceaccount.com", team: "acme-prod" };
    file = { type: "service_account", project_id: "acme-prod", private_key: pair.privateKey, client_email: google.user ?? "", token_uri: "https://evil.example/token" };
  });
  const services = { items: [{ metadata: { name: "shop", labels: { "cloud.googleapis.com/location": "europe-west1" }, annotations: { "serving.knative.dev/creator": "leak-me" } }, spec: { env: "leak-me" }, status: { url: "https://shop-abc.a.run.app", latestReadyRevisionName: "shop-1", latestCreatedRevisionName: "shop-2", conditions: [{ type: "Ready", status: "False", reason: "HealthCheckContainerError", message: "The container failed to start on port 8080." }], traffic: [{ revisionName: "shop-1", percent: 100 }] } }] };
  const signIn: Route = ["oauth2.googleapis.com/token", 200, { access_token: "short-lived-token" }];

  it("signs in to Google itself, whatever the key file says, and keeps only what it needs", async () => {
    const f = stub(signIn, ["/namespaces/acme-prod/services", 200, services], ["/projects/acme-prod/sites", 403, { error: { message: "no" } }], ["cloudbuild", 403, {}], ["dns.googleapis.com", 403, {}]);
    const v = await verifyCredential("googlecloud", { token: JSON.stringify(file, null, 2) }, f);
    expect(v.credential).toEqual(google);
    expect(v.accountLabel).toBe("acme-prod: 1 app");
    expect(f.calls.some((c) => c.url.includes("evil.example"))).toBe(false);
    const assertion = new URLSearchParams(String(f.calls[0]?.init.body)).get("assertion") ?? "";
    const [head, body, signature] = assertion.split(".");
    expect(createVerify("RSA-SHA256").update(`${head}.${body}`).verify(publicKey, signature ?? "", "base64url")).toBe(true);
    const claims = JSON.parse(Buffer.from(body ?? "", "base64url").toString()) as Record<string, unknown>;
    expect(claims).toMatchObject({ iss: google.user, aud: "https://oauth2.googleapis.com/token" });
  });

  it("explains a wrong, cut or powerless key", async () => {
    await expect(verifyCredential("googlecloud", { token: "AIza-some-api-key" }, stub())).rejects.toThrow("Paste the whole JSON key file");
    await expect(verifyCredential("googlecloud", { token: JSON.stringify({ type: "authorized_user", refresh_token: "x" }) }, stub())).rejects.toThrow("not a service account key");
    await expect(verifyCredential("googlecloud", { token: JSON.stringify({ ...file, private_key: (file.private_key ?? "").slice(0, 200) }) }, stub(signIn))).rejects.toThrow("damaged");
    await expect(verifyCredential("googlecloud", { token: JSON.stringify({ ...file, project_id: "../other" }) }, stub(signIn))).rejects.toThrow("not complete");
    await expect(verifyCredential("googlecloud", { token: JSON.stringify(file) }, stub(signIn, ["googleapis.com", 403, {}]))).rejects.toThrow("can't read anything in acme-prod yet");
    await expect(verifyCredential("googlecloud", { token: JSON.stringify(file) }, stub(["oauth2.googleapis.com/token", 400, { error: "invalid_grant" }]))).rejects.toThrow("Google refused the key");
  });

  it("says why a Cloud Run service is not live, and still answers without Firebase", async () => {
    const f = stub(signIn, ["/namespaces/acme-prod/services", 200, services], ["firebasehosting", 403, { error: { message: "Firebase is off" } }]);
    const { data } = await ask("googlecloud", "googlecloud", google, { what: "deploys", name: "shop" }, f);
    expect(data.apps[0]).toMatchObject({ name: "shop", region: "europe-west1", ready: false, reason: "HealthCheckContainerError", serving: "shop-1", newestIsNotServing: "shop-2" });
    const list = await ask("googlecloud", "googlecloud", google, { what: "deploys" }, f);
    expect(list.data.notes[0]).toContain("Firebase Hosting could not be read");
  });

  it("finds a Firebase site by its own domain, with what its DNS still needs", async () => {
    const f = stub(
      signIn,
      ["/namespaces/", 200, {}],
      ["/sites/acme-web/customDomains", 200, { customDomains: [{ name: "projects/1/sites/acme-web/customDomains/www.acme.com", hostState: "HOST_UNREACHABLE", cert: { state: "CERT_PREPARING" }, requiredDnsUpdates: { desired: [{ records: [{ domainName: "www.acme.com", type: "A", rdata: "203.0.113.1", requiredAction: "ADD" }] }] } }] }],
      ["/sites/acme-web/releases", 200, { releases: [{ type: "DEPLOY", releaseTime: "2026-12-22T10:00:00Z", releaseUser: { email: "leak-me" }, version: { fileCount: "12", createUser: { email: "leak-me" } } }] }],
      ["/projects/acme-prod/sites", 200, { sites: [{ name: "projects/1/sites/acme-web", defaultUrl: "https://acme-web.web.app" }] }],
    );
    const { data } = await ask("googlecloud", "googlecloud", google, { what: "deploys", name: "https://www.acme.com/" }, f);
    expect(data.app).toBe("acme-web");
    expect(data.recentReleases[0]).toMatchObject({ type: "DEPLOY", files: "12" });
    expect(data.domains[0]).toMatchObject({ domain: "www.acme.com", certificate: "CERT_PREPARING", dnsChangesNeeded: [{ action: "ADD", type: "A", value: "203.0.113.1" }] });
  });

  it("names the build step that failed, in every region in use, never the build's variables", async () => {
    const f = stub(
      signIn,
      ["/namespaces/", 200, services],
      ["firebasehosting", 403, {}],
      ["/locations/global/builds", 200, {}],
      ["/locations/europe-west1/builds", 200, { builds: [{ id: "b1", status: "FAILURE", createTime: "2026-12-22T10:00:00Z", failureInfo: { detail: "Build step failure" }, steps: [{ id: "Test", status: "FAILURE", exitCode: 1, args: ["leak-me"], env: ["KEY=leak-me"] }, { id: "Push", status: "QUEUED" }], substitutions: { REPO_NAME: "shop", BRANCH_NAME: "main", SHORT_SHA: "abc1234", _API_KEY: "leak-me" } }] }],
    );
    const { data } = await ask("googlecloud", "googlecloud", google, { what: "builds", name: "shop" }, f);
    expect(data.latestFailure).toMatchObject({ repo: "shop", branch: "main", failedSteps: [{ step: "Test", exitCode: 1 }] });
  });

  it("reads DNS and leaves private zones out", async () => {
    const f = stub(signIn, ["/managedZones/7/rrsets", 200, { rrsets: [{ name: "www.acme.com.", type: "CNAME", ttl: 300, rrdatas: ["shop.example.net."] }] }], ["/managedZones", 200, { managedZones: [{ id: "7", dnsName: "acme.com.", visibility: "public", nameServers: ["ns1.example."] }, { id: "8", dnsName: "inside.", visibility: "private" }] }]);
    expect((await ask("googlecloud", "googlecloud", google, { what: "dns" }, f)).data.domains).toEqual(["acme.com"]);
    expect((await ask("googlecloud", "googlecloud", google, { what: "dns", name: "www.acme.com" }, f)).data).toMatchObject({ domain: "acme.com", records: [{ type: "CNAME", name: "www.acme.com" }], nameServers: ["ns1.example."] });
  });
});

describe("Azure", () => {
  const APP = "11111111-2222-3333-4444-555555555555";
  const TENANT = "99999999-2222-3333-4444-555555555555";
  const azure = cred({ user: APP, site: TENANT });
  const sub = "/subscriptions/00000000-0000-0000-0000-000000000001";
  const signIn: Route = ["login.microsoftonline.com", 200, { access_token: "short-lived-token" }];
  const subs: Route = ["/subscriptions?api-version", 200, { value: [{ subscriptionId: sub.slice(15), displayName: "Production", state: "Enabled" }] }];
  const site = { id: `${sub}/resourceGroups/web/providers/Microsoft.Web/sites/shop`, name: "shop", kind: "app,linux", properties: { state: "Running", availabilityState: "Normal", defaultHostName: "shop.azurewebsites.net", hostNames: ["shop.azurewebsites.net", "www.acme.com"], httpsOnly: false } };

  it("checks each value before it connects, and says which is wrong", async () => {
    const good = { token: TOKEN, user: APP, site: TENANT };
    const v = await verifyCredential("azure", good, stub(signIn, subs));
    expect(v).toMatchObject({ accountLabel: "1 subscription (Production)", credential: { site: TENANT, user: APP } });
    await expect(verifyCredential("azure", { ...good, site: "acme" }, stub())).rejects.toThrow("directory (tenant) ID");
    await expect(verifyCredential("azure", { ...good, token: APP }, stub())).rejects.toThrow("That is the Secret ID");
    await expect(verifyCredential("azure", good, stub(["login.", 401, { error: "invalid_client", error_description: "AADSTS7000222: The provided client secret keys are expired." }]))).rejects.toThrow("has expired");
    await expect(verifyCredential("azure", good, stub(["login.", 401, { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided." }]))).rejects.toThrow("Copy its Value");
    await expect(verifyCredential("azure", good, stub(signIn, ["/subscriptions?", 200, { value: [] }]))).rejects.toThrow("Give it the Reader role");
  });

  it("reads an app with its deploys, and never who deployed", async () => {
    const f = stub(signIn, subs, ["/sites/shop/deployments", 200, { value: [{ properties: { active: false, status: 3, message: "New header\nmore", start_time: "2026-12-22T10:00:00Z", author: "leak-me", author_email: "leak-me" } }, { properties: { active: true, status: 4, message: "Old", start_time: "2026-12-20T10:00:00Z" } }] }], ["Microsoft.Web/sites?", 200, { value: [site] }], ["staticSites", 200, { value: [] }]);
    const { data } = await ask("azure", "azure", azure, { what: "deploys", name: "www.acme.com" }, f);
    expect(data).toMatchObject({ name: "shop", state: "Running", domains: ["www.acme.com"], httpsOnly: false });
    expect(data.recentDeploys[0]).toMatchObject({ status: "failed", live: false, message: "New header" });
  });

  it("reads a static web app without its repository token", async () => {
    const f = stub(signIn, subs, ["/staticSites/docs/builds", 200, { value: [{ properties: { buildId: "default", status: "Failed", sourceBranch: "main" } }] }], ["staticSites", 200, { value: [{ id: `${sub}/resourceGroups/web/providers/Microsoft.Web/staticSites/docs`, name: "docs", properties: { defaultHostname: "docs.azurestaticapps.net", repositoryUrl: "https://user:leak-me@github.com/acme/docs", repositoryToken: "leak-me", branch: "main" } }] }], ["Microsoft.Web/sites?", 200, { value: [] }]);
    const { data } = await ask("azure", "azure", azure, { what: "deploys", name: "docs" }, f);
    expect(data).toMatchObject({ repo: "https://github.com/acme/docs", environments: [{ environment: "production", status: "Failed" }] });
  });

  it("follows pages only on Azure's own host", async () => {
    const f = stub(signIn, subs, ["dnszones", 200, { value: [{ id: `${sub}/resourceGroups/web/providers/Microsoft.Network/dnszones/acme.com`, name: "acme.com" }], nextLink: "https://evil.example/next" }]);
    expect((await ask("azure", "azure", azure, { what: "dns" }, f)).data.domains).toEqual(["acme.com"]);
    expect(f.calls.some((c) => c.url.includes("evil.example"))).toBe(false);
  });

  it("reads DNS records of every kind", async () => {
    const f = stub(signIn, subs, ["/recordsets", 200, { value: [{ name: "@", type: "Microsoft.Network/dnszones/A", properties: { TTL: 60, ARecords: [{ ipv4Address: "203.0.113.9" }] } }, { name: "@", type: "Microsoft.Network/dnszones/MX", properties: { TTL: 60, MXRecords: [{ preference: 10, exchange: "mail.acme.com" }] } }, { name: "old", type: "Microsoft.Network/dnszones/CNAME", properties: { TTL: 60 } }] }], ["dnszones", 200, { value: [{ id: `${sub}/resourceGroups/web/providers/Microsoft.Network/dnszones/acme.com`, name: "acme.com", properties: { nameServers: ["ns1.azure-dns.com."] } }] }]);
    const { data } = await ask("azure", "azure", azure, { what: "dns", name: "acme.com" }, f);
    expect(data.records).toEqual([
      { type: "A", name: "@", value: "203.0.113.9", ttl: 60 },
      { type: "MX", name: "@", value: "mail.acme.com", ttl: 60, priority: 10 },
      { type: "CNAME", name: "old", value: "Empty: the Azure resource it pointed to may have been deleted.", ttl: 60 },
    ]);
  });

  it("reads Front Door without its validation codes", async () => {
    const id = `${sub}/resourceGroups/web/providers/Microsoft.Cdn/profiles/edge`;
    const f = stub(signIn, subs, ["/routes", 200, { value: [{ properties: { patternsToMatch: ["/*"], enabledState: "Enabled", httpsRedirect: "Enabled" } }] }], ["/afdEndpoints", 200, { value: [{ id: `${id}/afdEndpoints/web`, properties: { hostName: "web.azurefd.net", enabledState: "Enabled" } }] }], ["/customDomains", 200, { value: [{ properties: { hostName: "www.acme.com", domainValidationState: "Pending", validationProperties: { validationToken: "leak-me" } } }] }], ["Microsoft.Cdn/profiles", 200, { value: [{ id, name: "edge", sku: { name: "Standard_AzureFrontDoor" } }, { id, name: "old", sku: { name: "Standard_Microsoft" } }] }]);
    const { data } = await ask("azure", "azure", azure, { what: "cdn", name: "www.acme.com" }, f);
    expect(data.profiles).toHaveLength(1);
    expect(data.profiles[0]).toMatchObject({ domains: [{ validation: "Pending" }], endpoints: [{ enabled: true, routes: [{ paths: ["/*"], cached: false }] }] });
  });
});

describe("Jenkins", () => {
  const jenkins = cred({ user: "mykavo", site: "https://ci.acme.com" });
  const jobs = { jobs: [{ name: "docs", color: "blue" }, { name: "shop", jobs: [{ name: "main", color: "red_anime" }, { name: "feature%2Fheader", color: "blue" }] }] };

  it("shows failing jobs first, and reads a branch job's builds and log", async () => {
    const f = stub(["/job/main/8/consoleText", 200, "line 1\nERROR: price test failed"], ["/job/shop/job/feature%2Fheader/api/json", 200, {}], ["/job/shop/job/main/api/json", 200, { builds: [{ number: 8, result: "FAILURE", timestamp: 1766397600000, duration: 61000, changeSets: [{ items: [{ commitId: "abcdef12345", msg: "New price", authorEmail: "leak-me" }] }] }] }], ["/api/json", 200, jobs]);
    const list = await ask("jenkins", "jenkins", jenkins, { what: "builds" }, f);
    expect(list.data.jobs[0]).toEqual({ name: "shop/main", state: "failing, building now" });
    expect(list.data.jobs[2]).toEqual({ name: "shop/feature/header", state: "passing" });
    const { data } = await ask("jenkins", "jenkins", jenkins, { what: "builds", name: "shop/main" }, f);
    expect(data.recentBuilds[0]).toMatchObject({ build: 8, result: "FAILURE", seconds: 61, change: "New price", sha: "abcdef1" });
    expect(data.latestFailure.endOfLog).toContain("price test failed");
    await ask("jenkins", "jenkins", jenkins, { what: "builds", name: "shop/feature/header" }, f);
    expect(f.calls.at(-1)?.url).toContain("/job/shop/job/feature%252Fheader/api/json");
  });

  it("asks which one when every project has a main branch", async () => {
    const f = stub(["/api/json", 200, { jobs: [{ name: "shop", jobs: [{ name: "main", color: "red" }] }, { name: "docs", jobs: [{ name: "main", color: "blue" }] }] }]);
    expect((await ask("jenkins", "jenkins", jenkins, { what: "builds", name: "main" }, f)).data.several).toEqual(["shop/main", "docs/main"]);
  });

  it("still shows the builds when the log can't be read", async () => {
    const f = stub(["/consoleText", 403, ""], ["/job/docs/", 200, { builds: [{ number: 1, result: "FAILURE" }] }], ["/api/json", 200, jobs]);
    expect((await ask("jenkins", "jenkins", jenkins, { what: "builds", name: "docs" }, f)).data).toMatchObject({ recentBuilds: [{ build: 1 }], latestFailure: { endOfLog: "The log could not be read, or is too long." } });
  });

  it("connects from any page's address, and explains what is wrong", async () => {
    const f = stub(["/api/json", 200, jobs]);
    const v = await verifyCredential("jenkins", { token: TOKEN, user: "mykavo", site: "https://ci.acme.com/jenkins/job/shop/main?x=1" }, f);
    expect(v).toMatchObject({ accountLabel: "ci.acme.com: 3 jobs", credential: { site: "https://ci.acme.com/jenkins" } });
    expect(f.calls[0]?.url.startsWith("https://ci.acme.com/jenkins/api/json?")).toBe(true);
    const good = { token: TOKEN, user: "mykavo", site: "ci.acme.com" };
    await expect(verifyCredential("jenkins", { ...good, user: undefined }, f)).rejects.toThrow("username");
    await expect(verifyCredential("jenkins", { ...good, site: "http://ci.acme.com" }, f)).rejects.toThrow("https");
    await expect(verifyCredential("jenkins", { ...good, site: "https://10.0.0.5" }, f)).rejects.toThrow();
    await expect(verifyCredential("jenkins", { ...good, site: "https://ci.acme.com:8443" }, f)).rejects.toThrow();
    await expect(verifyCredential("jenkins", good, stub(["/api/json", 200, {}]))).rejects.toThrow("can't see any jobs");
    await expect(verifyCredential("jenkins", good, stub(["/api/json", 401, "no"]))).rejects.toThrow("Use an API token");
    await expect(verifyCredential("jenkins", good, stub(["/api/json", 302, "https://sso.acme.com"]))).rejects.toThrow("Use an API token");
  });
});

describe("TeamCity", () => {
  const teamcity = cred({ site: "https://acme.teamcity.com" });
  const types: Route = ["/buildTypes?", 200, { buildType: [{ id: "Shop_Build", name: "Build", projectName: "Shop" }] }];
  it("names the problem and the test that failed", async () => {
    const f = stub(types, ["/problemOccurrences?", 200, { problemOccurrence: [{ type: "TC_FAILED_TESTS", details: "" }] }], ["/testOccurrences?", 200, { testOccurrence: [{ name: "price is shown", details: "expected 29" }] }], ["/builds?", 200, { build: [{ id: 44, number: "12", status: "FAILURE", state: "finished", statusText: "Tests failed: 1", branchName: "main", startDate: "20261222T162559+0200" }] }]);
    const { data } = await ask("teamcity", "teamcity", teamcity, { what: "builds", name: "shop" }, f);
    expect(data.configuration).toBe("Shop / Build");
    expect(data.recentBuilds[0]).toMatchObject({ build: "12", result: "FAILURE", startedAt: "2026-12-22T16:25:59+02:00" });
    expect(data.latestFailure).toMatchObject({ problems: ["TC_FAILED_TESTS"], failedTests: [{ test: "price is shown", message: "expected 29" }] });
    expect(headers(f, "/builds?").authorization).toBe(`Bearer ${TOKEN}`);
  });
  it("asks which one when projects share a name, and takes the full one", async () => {
    const f = stub(["/buildTypes?", 200, { buildType: [{ id: "A_Build", name: "Build", projectName: "Web / Shop" }, { id: "B_Build", name: "Build", projectName: "Web / Docs" }] }], ["/builds?", 200, { build: [] }]);
    expect((await ask("teamcity", "teamcity", teamcity, { what: "builds", name: "build" }, f)).data.several).toEqual(["Web / Shop / Build", "Web / Docs / Build"]);
    expect((await ask("teamcity", "teamcity", teamcity, { what: "builds", name: "Web / Docs / Build" }, f)).data.configuration).toBe("Web / Docs / Build");
    expect((await ask("teamcity", "teamcity", teamcity, { what: "builds", name: "shop" }, f)).data.configuration).toBe("Web / Shop / Build");
  });
  it("connects from a page's address", async () => {
    const v = await verifyCredential("teamcity", { token: TOKEN, site: "https://acme.teamcity.com/buildConfiguration/Shop_Build?mode=builds" }, stub(types));
    expect(v).toMatchObject({ accountLabel: "acme.teamcity.com: 1 build configuration", credential: { site: "https://acme.teamcity.com" } });
  });
});

describe("Octopus Deploy", () => {
  const KEY = ["API", "TESTKEY0123456789"].join("-");
  const octopus = { token: KEY, site: "https://acme.octopus.app" };
  const spaces: Route = ["/api/spaces/all", 200, [{ Id: "Spaces-1", Name: "Default" }]];
  it("shows what is in each environment, and the deepest step that failed", async () => {
    const f = stub(
      spaces,
      ["/tasks?name=Deploy", 200, { Items: [{ Id: "ServerTasks-9", Description: "Deploy Shop release 1.2 to Production", ErrorMessage: "The deployment failed" }] }],
      ["/tasks/ServerTasks-9/details", 200, { ActivityLogs: [{ Name: "Deploy", Status: "Failed", Children: [{ Name: "Acquire", Status: "Success" }, { Name: "Step 2: Web", Status: "Failed", LogElements: [{ Category: "Info", MessageText: "starting" }, { Category: "Error", MessageText: "Port in use" }] }] }] }],
      ["/dashboard", 200, { Projects: [{ Id: "Projects-1", Name: "Shop" }], Environments: [{ Id: "Env-1", Name: "Production" }], Items: [{ ProjectId: "Projects-1", EnvironmentId: "Env-1", ReleaseVersion: "1.2", State: "Failed", IsCurrent: true }] }],
    );
    const { data } = await ask("octopus", "octopus", octopus, { what: "deploys", name: "shop" }, f);
    expect(data.environments).toEqual([{ environment: "Production", release: "1.2", state: "Failed", finishedAt: null }]);
    expect(data.latestFailure.failedSteps).toEqual([{ step: "Step 2: Web", said: "Port in use" }]);
    expect(headers(f, "/dashboard")["x-octopus-apikey"]).toBe(KEY);
  });
  it("connects from the address in the browser", async () => {
    const v = await verifyCredential("octopus", { token: KEY, site: "https://acme.octopus.app/app#/Spaces-1/projects" }, stub(spaces));
    expect(v.credential.site).toBe("https://acme.octopus.app");
    await expect(verifyCredential("octopus", { token: TOKEN, site: "acme.octopus.app" }, stub(spaces))).rejects.toThrow("starts with API-");
  });
});

describe("Argo CD", () => {
  const argo = cred({ site: "https://argocd.acme.com" });
  const good = { metadata: { name: "docs", namespace: "argocd" }, spec: { project: "web" }, status: { health: { status: "Healthy" }, sync: { status: "Synced" } } };
  const bad = { metadata: { name: "shop", namespace: "argocd", annotations: { x: "leak-me" } }, spec: { project: "web", source: { repoURL: "https://bot:leak-me@git.acme.com/shop", path: "k8s", helm: { values: "leak-me" } } }, status: { health: { status: "Degraded" }, sync: { status: "OutOfSync" }, operationState: { phase: "Failed", message: "image not found", operation: { initiatedBy: { username: "leak-me" } } }, history: [{ revision: "aaaaaaaaaaaaaaaa", deployedAt: "2026-12-20T10:00:00Z", initiatedBy: { username: "leak-me" } }] } };
  it("puts what is unhealthy first, and never asks Argo CD to refresh", async () => {
    const f = stub(["/applications/shop?", 200, bad], ["/applications?fields=", 200, { items: [good, bad] }]);
    expect((await ask("argocd", "argocd", argo, { what: "deploys" }, f)).data.applications[0]).toMatchObject({ name: "shop", health: "Degraded" });
    const { data } = await ask("argocd", "argocd", argo, { what: "deploys", name: "shop" }, f);
    expect(data).toMatchObject({ lastSyncMessage: "image not found", sources: [{ repo: "https://git.acme.com/shop", path: "k8s" }], recentDeploys: [{ revision: "aaaaaaaaaaaa" }] });
    expect(f.calls.every((c) => !c.url.includes("refresh"))).toBe(true);
  });
  it("asks which one when two teams use the same name", async () => {
    const other = { ...good, metadata: { name: "shop", namespace: "team-b" }, spec: { project: "b" } };
    const f = stub(["/applications/shop?project=b&appNamespace=team-b", 200, other], ["/applications?fields=", 200, { items: [bad, other] }]);
    const { data } = await ask("argocd", "argocd", argo, { what: "deploys", name: "shop" }, f);
    expect(data.several).toEqual(["argocd/shop", "team-b/shop"]);
    expect(f.calls).toHaveLength(1);
    expect((await ask("argocd", "argocd", argo, { what: "deploys", name: "team-b/shop" }, f)).data).toMatchObject({ namespace: "team-b", health: "Healthy" });
  });
  it("explains an account that can see nothing", async () => {
    await expect(verifyCredential("argocd", { token: TOKEN, site: "https://argocd.acme.com/applications" }, stub(["/applications?", 200, { items: null }]))).rejects.toThrow("can't see any applications");
  });
});

describe("Hostinger", () => {
  it("shows suspended websites, a domain's name servers and its records", async () => {
    const f = stub(["/hosting/v1/websites", 200, { data: [{ domain: "acme.com", is_enabled: false, username: "leak-me", root_directory: "/x" }], meta: { total: 1 } }], ["/portfolio/acme.com", 200, { status: "active", is_locked: true, name_servers: { ns1: "a.dns", ns2: "b.dns" }, expires_at: "2027-01-01" }], ["/portfolio", 200, [{ domain: "acme.com", status: "active" }, { domain: null, status: "pending" }]], ["/zones/acme.com", 200, [{ name: "@", type: "A", ttl: 300, records: [{ content: "203.0.113.4" }, { content: "203.0.113.5", is_disabled: true }] }]]);
    expect((await ask("hostinger", "hostinger", cred(), { what: "site" }, f)).data.websites[0]).toMatchObject({ domain: "acme.com", running: false, note: "Hostinger has suspended this website." });
    expect((await ask("hostinger", "hostinger", cred(), { what: "domains", name: "acme.com" }, f)).data).toMatchObject({ locked: true, nameServers: ["a.dns", "b.dns"] });
    expect((await ask("hostinger", "hostinger", cred(), { what: "dns", name: "www.acme.com" }, f)).data.records.map((r: { value: string }) => r.value)).toEqual(["203.0.113.4", "203.0.113.5 (switched off)"]);
    expect((await verifyCredential("hostinger", { token: TOKEN }, f)).accountLabel).toBe("1 domain (acme.com)");
  });
});

describe("GoDaddy", () => {
  const list = (next?: string) => ({ items: [{ domain: "acme.com", status: "ACTIVE", expiresAt: "2027-01-15T00:00:00Z", autoRenew: false, nameServers: ["ns01.domaincontrol.com"], contactRegistrant: "leak-me" }], links: next ? [{ rel: "next", href: next }] : [] });
  it("reads domains and records, with the token as GoDaddy now wants it", async () => {
    const f = stub(["/dns-records", 200, { items: [{ name: "@", type: "MX", data: "mail.acme.com", ttl: 600, priority: 10 }], totalPages: 1 }], ["/domain-names", 200, list()]);
    expect((await ask("godaddy", "godaddy", cred(), { what: "domains", name: "acme.com" }, f)).data.domains[0]).toMatchObject({ autoRenew: false, expires: "2027-01-15T00:00:00Z" });
    expect((await ask("godaddy", "godaddy", cred(), { what: "dns", name: "acme.com" }, f)).data.records).toEqual([{ type: "MX", name: "@", value: "mail.acme.com", ttl: 600, priority: 10 }]);
    expect(headers(f, "/domain-names").authorization).toBe(`Bearer ${TOKEN}`);
  });
  it("never follows a next page to another address", async () => {
    const f = stub(["/domain-names", 200, list("https://evil.example/v3/domains/domain-names?pageToken=1")]);
    await ask("godaddy", "godaddy", cred(), { what: "domains" }, f);
    expect(f.calls).toHaveLength(1);
  });
  it("tells an old key from a missing permission", async () => {
    await expect(verifyCredential("godaddy", { token: TOKEN }, stub(["/domain-names", 401, ""]))).rejects.toThrow("the older API key and secret do not work");
    await expect(verifyCredential("godaddy", { token: TOKEN }, stub(["/domain-names", 403, { code: "ACCOUNT_NOT_ELIGIBLE" }]))).rejects.toThrow("domains.domain:read");
  });
});

describe("NS1, KeyCDN and Gcore", () => {
  it("reads NS1 zones without their signing keys", async () => {
    const f = stub(["/zones/acme.com", 200, { dns_servers: ["dns1.p01.nsone.net"], secondary: { tsig: { key: "leak-me" } }, records: [{ domain: "www.acme.com", type: "A", ttl: 60, short_answers: ["203.0.113.1", "203.0.113.2"] }] }], ["/zones", 200, [{ zone: "acme.com", name: "acme.com" }]]);
    const { data } = await ask("ns1", "ns1", cred(), { what: "dns", name: "acme.com" }, f);
    expect(data.records).toHaveLength(2);
    expect(data.nameServers).toEqual(["dns1.p01.nsone.net"]);
    expect(headers(f, "/zones")["x-nsone-key"]).toBe(TOKEN);
  });
  it("reads KeyCDN zones without their private key, and notices a failure sent as success", async () => {
    const f = stub(["/zones.json", 200, { status: "success", data: { zones: [{ id: "1", name: "acmepull", status: "active", originurl: "https://acme.com", expire: "0", customsslkey: "leak-me", securetokenkey: "leak-me" }] } }], ["/zonealiases.json", 200, { status: "success", data: { zonealiases: [{ id: "5", zone_id: "1", name: "cdn.acme.com" }] } }]);
    expect((await ask("keycdn", "keycdn", cred(), { what: "cdn", name: "cdn.acme.com" }, f)).data.zones[0]).toMatchObject({ name: "acmepull", domains: ["cdn.acme.com"], cacheMinutes: "0" });
    expect(Buffer.from(headers(f, "/zones.json").authorization.slice(6), "base64").toString()).toBe(`${TOKEN}:`);
    await expect(verifyCredential("keycdn", { token: TOKEN }, stub(["/zones.json", 200, { status: "error", description: "x" }]))).rejects.toThrow("could not answer");
  });
  it("reads Gcore's list in either shape, its origins and its DNS", async () => {
    const row = { cname: "cdn.acme.com", status: "suspended", enabled: true, originGroup: 80, options: { secure_key: { key: "leak-me" } } };
    for (const body of [[row], { count: 1, results: [row] }]) {
      const f = stub(["/origin_groups/80", 200, { sources: [{ source: "acme.com", enabled: true, s3_secret_access_key: "leak-me" }] }], ["/cdn/resources", 200, body]);
      expect((await ask("gcore", "gcore", cred(), { what: "cdn", name: "cdn.acme.com" }, f)).data.resources[0]).toMatchObject({ status: "suspended", origins: [{ address: "acme.com" }] });
      expect(headers(f, "/cdn/resources").authorization).toBe(`APIKey ${TOKEN}`);
    }
    const dns = stub(["/rrsets", 200, { rrsets: [{ name: "acme.com", type: "MX", ttl: 60, resource_records: [{ content: [10, "mail.acme.com"], enabled: true }] }] }], ["/dns/v2/zones", 200, { zones: [{ name: "acme.com", contact: "leak-me" }] }]);
    expect((await ask("gcore", "gcore", cred(), { what: "dns", name: "acme.com" }, dns)).data.records[0].value).toBe("10 mail.acme.com");
  });
});

describe("DNS Made Easy", () => {
  const dnsme = cred({ user: "public-api-key-000" });
  it("signs each request and never sends the secret", async () => {
    const f = stub(["/managed/9/records", 200, { totalPages: 1, data: [{ id: 1, name: "", type: "MX", value: "mail", mxLevel: 5, ttl: 1800, password: "leak-me" }] }], ["/dns/managed/", 200, { totalPages: 1, data: [{ id: 9, name: "acme.com" }] }]);
    const { data } = await ask("dnsmadeeasy", "dnsmadeeasy", dnsme, { what: "dns", name: "acme.com" }, f);
    expect(data.records).toEqual([{ type: "MX", name: "@", value: "mail", ttl: 1800, priority: 5 }]);
    const h = headers(f, "/dns/managed/");
    expect(h["x-dnsme-hmac"]).toBe(createHmac("sha1", TOKEN).update(h["x-dnsme-requestdate"] ?? "").digest("hex"));
    expect(JSON.stringify(f.calls)).not.toContain(TOKEN);
  });
  it("signs the way the vendor's own example does", () => {
    expect(createHmac("sha1", "c9b5625f-9834-4ff8-baba-4ed5f32cae55").update("Sat, 12 Feb 2011 20:59:04 GMT").digest("hex")).toBe("b3502e6116a324f3cf4a8ed693d78bcee8d8fe3c");
  });
  it("treats a redirect to the login page as a wrong key", async () => {
    await expect(verifyCredential("dnsmadeeasy", dnsme, stub(["/dns/managed/", 302, "https://auth.dnsmadeeasy.com/"]))).rejects.toThrow("refused the keys");
  });
});

describe("Cloudflare Pages and Workers", () => {
  const ACCOUNT = "a".repeat(32);
  const zones: Route = ["/zones?", 200, { result: [{ name: "acme.com", account: { id: ACCOUNT } }] }];
  const noAccounts: Route = ["/accounts?", 403, { errors: [{ message: "no" }] }];
  const failed = { id: "d2", environment: "production", created_on: "2026-12-22T10:00:00Z", latest_stage: { name: "build", status: "failure" }, env_vars: { KEY: { value: "leak-me" } }, deployment_trigger: { metadata: { branch: "main", commit_hash: "abcdef12345", commit_message: "New price\nmore" } } };
  const project = { name: "shop", subdomain: "shop.pages.dev", domains: ["shop.pages.dev", "www.acme.com"], production_branch: "main", deployment_configs: { production: { env_vars: { KEY: { value: "leak-me" } } } }, latest_deployment: failed };

  it("finds a project by its domain and shows the failed build's log", async () => {
    const f = stub(zones, noAccounts, ["/deployments/d2/history/logs", 200, { result: { data: [{ line: "npm run build" }, { line: "Error: price missing" }] } }], ["/projects/shop/deployments", 200, { result: [failed] }], ["/projects/shop/domains", 200, { result: [{ name: "www.acme.com", status: "pending", verification_data: { error_message: "CNAME record not set" } }] }], ["/pages/projects", 200, { result: [project] }]);
    const { data } = await ask("cloudflare_pages", "cloudflare", cred(), { what: "deploys", name: "https://www.acme.com" }, f);
    expect(data.domains).toEqual([{ domain: "www.acme.com", status: "pending", problem: "CNAME record not set" }]);
    expect(data.latestFailure).toMatchObject({ stage: "build: failure", sha: "abcdef1", commit: "New price" });
    expect(data.latestFailure.endOfLog).toContain("price missing");
  });

  it("reads Workers with their domains, never who deployed", async () => {
    const f = stub(zones, noAccounts, ["/scripts/api/deployments", 200, { result: { deployments: [{ created_on: "2026-12-22T10:00:00Z", source: "wrangler", author_email: "leak-me", annotations: { "workers/message": "Fix" }, versions: [{ version_id: "12345678-aaaa", percentage: 100 }] }] } }], ["/workers/domains", 200, { result: [{ hostname: "api.acme.com", service: "api" }] }], ["/workers/scripts", 200, { result: [{ id: "api", modified_on: "2026-12-22T10:00:00Z", last_deployed_from: "leak-me" }] }]);
    const { data } = await ask("cloudflare_workers", "cloudflare", cred(), { what: "deploys", name: "api.acme.com" }, f);
    expect(data).toMatchObject({ worker: "api", recentDeploys: [{ message: "Fix", versions: [{ version: "12345678", percent: 100 }] }] });
  });

  it("names the permission to add when the token can't", async () => {
    const f = stub(zones, noAccounts, ["/pages/projects", 403, { errors: [{ message: "Authentication error" }] }], ["/workers/", 403, {}]);
    expect((await ask("cloudflare_pages", "cloudflare", cred(), { what: "deploys" }, f)).text).toContain("Account > Cloudflare Pages > Read");
    expect((await ask("cloudflare_workers", "cloudflare", cred(), { what: "deploys" }, f)).text).toContain("Account > Workers Scripts > Read");
  });
});

describe("GitHub Pages", () => {
  const read = (f: Stub, name = "acme/site") => ask("github_pages", "github", cred(), { what: "deploys", name }, f);
  it("shows the domain, the certificate and the build error", async () => {
    const f = stub(["/pages/builds", 200, [{ status: "errored", error: { message: "Page build failed: bad front matter" }, commit: "abcdef12345", pusher: { login: "leak-me" } }]], ["/repos/acme/site/pages", 200, { status: "errored", cname: "www.acme.com", html_url: "https://www.acme.com", build_type: "legacy", source: { branch: "main", path: "/docs" }, https_enforced: false, https_certificate: { state: "bad_authz", description: "DNS is wrong", domains: ["www.acme.com"] } }]);
    expect((await read(f)).data).toMatchObject({ customDomain: "www.acme.com", publishedFrom: "main /docs", certificate: { state: "bad_authz" }, recentBuilds: [{ error: "Page build failed: bad front matter", sha: "abcdef1" }] });
  });
  it("points to GitHub Actions when that publishes the site", async () => {
    const f = stub(["/pages", 200, { status: "built", build_type: "workflow" }]);
    expect((await read(f)).data.next).toContain("github_actions");
    expect(f.calls).toHaveLength(1);
  });
  it("says which permission is missing, and never builds an address out of dots", async () => {
    expect((await read(stub(["/pages", 403, {}]))).text).toContain("Pages > Read");
    expect((await read(stub())).text).toContain("not switched on");
    const f = stub();
    expect((await read(f, "../user")).isError).toBe(true);
    expect(f.calls).toHaveLength(0);
  });
});

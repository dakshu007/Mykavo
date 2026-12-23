import { createPrivateKey, createSign } from "node:crypto";
import { ProviderError, serviceJson, serviceText, type Credential, type FetchLike, type MoreProvider } from "@/lib/ask/providers";
import { basic, bearer, cleanRepo, countLabel, enc, isSame, isoTime, listed, logTail, missing, readDns, refused, several, toolAddress, type Reader, type RecordRow, type Verify, type What } from "@/lib/ask/service-kit";
import { clipText } from "@/lib/ask/tool-kit";

/**
 * The third set of read-only services behind connected_service:
 *   Clouds: Google Cloud with Firebase Hosting, Microsoft Azure.
 *   Builds and deploys, on the customer's own address: Jenkins, TeamCity,
 *   Octopus Deploy, Argo CD.
 *
 * The same rules hold: only GET requests (Google and Azure swap the key for
 * a short-lived token first), and answers built field by field. These APIs
 * return environment variables, build scripts, chart values and people's
 * email addresses next to what Kavo needs; none of that is passed on. Paths
 * are written out here, never built from an answer or a question.
 */
export type CloudProvider = Extract<MoreProvider, "googlecloud" | "azure" | "jenkins" | "teamcity" | "octopus" | "argocd">;

export const CLOUD_READS = {
  googlecloud: ["deploys", "builds", "dns"],
  azure: ["deploys", "dns", "cdn"],
  jenkins: ["builds"],
  teamcity: ["builds"],
  octopus: ["deploys"],
  argocd: ["deploys"],
} as const satisfies Record<CloudProvider, readonly What[]>;

export const isCloudProvider = (p: MoreProvider): p is CloudProvider => p in CLOUD_READS;

const invalid = (provider: CloudProvider, message: string) => new ProviderError(provider, 400, message);
const newestFirst = <T>(rows: T[], at: (r: T) => string | undefined) => [...rows].sort((a, b) => (at(b) ?? "").localeCompare(at(a) ?? ""));

type Part<T> = { value: T; error: null } | { value: null; error: ProviderError };
/** One part of an answer that may be switched off or not allowed, without losing the rest. */
async function part<T>(read: () => Promise<T>): Promise<Part<T>> {
  try {
    return { value: await read(), error: null };
  } catch (err) {
    if (refused(err) || (err instanceof ProviderError && (err.status === 404 || err.status === 400))) return { value: null, error: err };
    throw err;
  }
}
/** What could not be read, in words; or the error itself when nothing could. */
function notesFor(parts: [name: string, part: Part<unknown>][]): { notes?: string[] } {
  const failed = parts.filter(([, p]) => p.error);
  if (failed.length === parts.length && failed[0]?.[1].error) throw failed[0][1].error;
  return failed.length ? { notes: failed.map(([name, p]) => `${name} could not be read: ${p.error?.message}`) } : {};
}

// ---------- Google Cloud and Firebase ----------
// token: the service account's private key. user: its address. team: the project.

const GOOGLE_SCOPES = {
  run: "https://www.googleapis.com/auth/run.readonly",
  dns: "https://www.googleapis.com/auth/ndev.clouddns.readonly",
  firebase: "https://www.googleapis.com/auth/firebase.readonly",
  // Cloud Build has no read-only scope; the account's viewer role is the limit.
  build: "https://www.googleapis.com/auth/cloud-platform",
};

async function googleToken(cred: Credential, scope: string, fetchImpl?: FetchLike): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const encode = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  // Always Google's own address, whatever the key file says.
  const claims = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: cred.user, scope, aud: "https://oauth2.googleapis.com/token", iat: now - 30, exp: now + 600 })}`;
  const assertion = `${claims}.${createSign("RSA-SHA256").update(claims).sign(cred.token, "base64url")}`;
  try {
    const { access_token } = await serviceJson<{ access_token?: string }>("googlecloud", "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
      secrets: [cred.token, assertion],
      fetchImpl,
    });
    if (access_token) return access_token;
  } catch (err) {
    if (!(err instanceof ProviderError) || err.status === 0 || err.status === 429 || err.status >= 500) throw err;
  }
  throw new ProviderError("googlecloud", 401, "Google refused the key. It may have been deleted or its service account switched off. Create a new JSON key and connect again.");
}

/** Reads with one narrow token per API. */
async function google(cred: Credential, scope: keyof typeof GOOGLE_SCOPES, fetchImpl?: FetchLike): Promise<<T>(url: string) => Promise<T>> {
  const token = await googleToken(cred, GOOGLE_SCOPES[scope], fetchImpl);
  return <T>(url: string) => serviceJson<T>("googlecloud", url, { headers: { authorization: `Bearer ${token}` }, secrets: [token], fetchImpl });
}

type RunService = {
  metadata?: { name?: string; labels?: Record<string, string> };
  status?: { url?: string; latestReadyRevisionName?: string; latestCreatedRevisionName?: string; traffic?: { revisionName?: string; percent?: number }[]; conditions?: { type?: string; status?: string; reason?: string; message?: string; lastTransitionTime?: string }[] };
};
async function runServices(cred: Credential, fetchImpl?: FetchLike): Promise<RunService[]> {
  const get = await google(cred, "run", fetchImpl);
  return (await get<{ items?: RunService[] }>(`https://run.googleapis.com/apis/serving.knative.dev/v1/namespaces/${enc(cred.team ?? "")}/services?limit=100`)).items ?? [];
}
const runRegion = (s: RunService) => s.metadata?.labels?.["cloud.googleapis.com/location"] ?? null;
function runView(s: RunService) {
  const ready = s.status?.conditions?.find((c) => c.type === "Ready");
  const { latestReadyRevisionName: serving, latestCreatedRevisionName: newest } = s.status ?? {};
  return {
    name: s.metadata?.name ?? null,
    kind: "Cloud Run",
    region: runRegion(s),
    url: s.status?.url ?? null,
    ready: ready ? ready.status === "True" : null,
    ...(ready && ready.status !== "True" ? { reason: ready.reason ?? null, message: clipText(ready.message, 600) } : {}),
    changedAt: ready?.lastTransitionTime ?? null,
    serving: serving ?? null,
    ...(newest && newest !== serving ? { newestIsNotServing: newest } : {}),
    traffic: (s.status?.traffic ?? []).filter((t) => t.percent).map((t) => ({ revision: t.revisionName ?? null, percent: t.percent })),
  };
}

type FirebaseSite = { name?: string; defaultUrl?: string };
type FirebaseDomain = { name?: string; hostState?: string; ownershipState?: string; redirectTarget?: string; cert?: { state?: string; expireTime?: string }; issues?: { message?: string }[]; requiredDnsUpdates?: { desired?: { records?: { domainName?: string; type?: string; rdata?: string; requiredAction?: string }[] }[] } };
const lastPart = (name?: string) => name?.split("/").pop() ?? "";

async function firebaseSites(cred: Credential, fetchImpl?: FetchLike) {
  const get = await google(cred, "firebase", fetchImpl);
  const base = "https://firebasehosting.googleapis.com/v1beta1";
  const { sites = [] } = await get<{ sites?: FirebaseSite[] }>(`${base}/projects/${enc(cred.team ?? "")}/sites?pageSize=50`);
  type Release = { type?: string; releaseTime?: string; message?: string; version?: { status?: string; fileCount?: string } };
  const releases = async (site: string) =>
    ((await get<{ releases?: Release[] }>(`${base}/sites/${enc(site)}/releases?pageSize=10`)).releases ?? []).map((r) => ({ type: r.type ?? null, at: r.releaseTime ?? null, message: clipText(r.message, 160), files: r.version?.fileCount ?? null }));
  const domains = async (site: string) =>
    ((await get<{ customDomains?: FirebaseDomain[] }>(`${base}/projects/${enc(cred.team ?? "")}/sites/${enc(site)}/customDomains?pageSize=50`)).customDomains ?? []).map((d) => ({
      domain: lastPart(d.name),
      dns: d.hostState ?? null,
      ownership: d.ownershipState ?? null,
      certificate: d.cert?.state ?? null,
      certificateExpires: d.cert?.expireTime ?? null,
      redirectsTo: d.redirectTarget || null,
      ...(d.issues?.length ? { issues: d.issues.slice(0, 5).map((i) => clipText(i.message, 300)) } : {}),
      dnsChangesNeeded: (d.requiredDnsUpdates?.desired ?? []).flatMap((s) => s.records ?? []).filter((r) => r.requiredAction && r.requiredAction !== "NONE").slice(0, 10).map((r) => ({ action: r.requiredAction, type: r.type ?? null, name: r.domainName ?? null, value: clipText(r.rdata, 200) })),
    }));
  return { sites, releases, domains };
}

type GoogleBuild = { id?: string; status?: string; statusDetail?: string; createTime?: string; finishTime?: string; logUrl?: string; substitutions?: Record<string, string>; failureInfo?: { type?: string; detail?: string }; steps?: { id?: string; name?: string; status?: string; exitCode?: number }[] };
const BUILD_BAD = new Set(["FAILURE", "INTERNAL_ERROR", "TIMEOUT", "EXPIRED"]);

async function googleBuilds(cred: Credential, name: string | undefined, fetchImpl?: FetchLike): Promise<unknown> {
  // Builds belong to a region: the global ones, then the regions Cloud Run is used in.
  const services = await part(() => runServices(cred, fetchImpl));
  const regions = [...new Set((services.value ?? []).flatMap((s) => runRegion(s) ?? []))].slice(0, 4);
  const get = await google(cred, "build", fetchImpl);
  const list = (region: string) => get<{ builds?: GoogleBuild[] }>(`https://cloudbuild.googleapis.com/v1/projects/${enc(cred.team ?? "")}/locations/${enc(region)}/builds?pageSize=30`);
  const lists = [await list("global"), ...(await Promise.all(regions.map((r) => list(r).catch(() => null))))];
  const all = newestFirst(lists.flatMap((l) => l?.builds ?? []), (b) => b.createTime);
  const about = (b: GoogleBuild) => ({ trigger: b.substitutions?.TRIGGER_NAME ?? null, repo: b.substitutions?.REPO_NAME ?? null, branch: b.substitutions?.BRANCH_NAME ?? null, sha: b.substitutions?.SHORT_SHA ?? null });
  const kept = (name ? all.filter((b) => isSame(name, about(b).trigger, about(b).repo, b.id, b.substitutions?._SERVICE_NAME)) : all).slice(0, 15);
  if (name && kept.length === 0) throw new ProviderError("googlecloud", 404, missing("Cloud Build", "trigger or repository", name, [...new Set(all.flatMap((b) => about(b).trigger ?? about(b).repo ?? []))]));
  const bad = kept.find((b) => BUILD_BAD.has(b.status ?? ""));
  return {
    project: cred.team,
    recentBuilds: kept.map((b) => ({ ...about(b), status: b.status ?? null, startedAt: b.createTime ?? null, finishedAt: b.finishTime ?? null })),
    ...(bad
      ? { latestFailure: { ...about(bad), reason: clipText(bad.failureInfo?.detail ?? bad.statusDetail, 600), failedSteps: (bad.steps ?? []).filter((s) => BUILD_BAD.has(s.status ?? "")).slice(0, 5).map((s) => ({ step: s.id || s.name || null, exitCode: s.exitCode ?? null })), log: bad.logUrl ?? null, note: "The full log opens in the Google Cloud console." } }
      : {}),
  };
}

const readGoogle: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "builds") return googleBuilds(cred, name, fetchImpl);
  if (what === "dns") {
    const get = await google(cred, "dns", fetchImpl);
    const base = `https://dns.googleapis.com/dns/v1/projects/${enc(cred.team ?? "")}/managedZones`;
    type Zone = { id?: string; dnsName?: string; visibility?: string; nameServers?: string[] };
    const zones = ((await get<{ managedZones?: Zone[] }>(`${base}?maxResults=200`)).managedZones ?? []).filter((z) => z.visibility !== "private");
    let nameServers: string[] = [];
    const answer = await readDns("googlecloud", name, zones, (z) => (z.dnsName ?? "").replace(/\.$/, ""), async (z) => {
      nameServers = z.nameServers ?? [];
      const { rrsets = [] } = await get<{ rrsets?: { name?: string; type?: string; ttl?: number; rrdatas?: string[] }[] }>(`${base}/${enc(z.id ?? "")}/rrsets?maxResults=300`);
      return rrsets.flatMap((r) => (r.rrdatas ?? []).map((v) => ({ type: r.type ?? null, name: r.name?.replace(/\.$/, "") ?? null, value: v, ttl: r.ttl ?? null })));
    });
    return name ? { ...answer, nameServers } : answer;
  }
  const [run, hosting] = await Promise.all([part(() => runServices(cred, fetchImpl)), part(() => firebaseSites(cred, fetchImpl))]);
  const notes = notesFor([["Cloud Run", run], ["Firebase Hosting", hosting]]);
  const services = run.value ?? [];
  const sites = hosting.value?.sites ?? [];
  if (!name) return { project: cred.team, ...listed("apps", [...services.map(runView), ...sites.map((s) => ({ name: lastPart(s.name), kind: "Firebase Hosting", url: s.defaultUrl ?? null }))]), ...notes };
  const service = services.filter((s) => isSame(name, s.metadata?.name, s.status?.url));
  if (service.length) return { apps: service.map(runView), next: "Ask for builds with this name to see why a deploy failed." };
  let site = sites.find((s) => isSame(name, lastPart(s.name), s.defaultUrl));
  if (!site && hosting.value && name.includes(".")) {
    // Asked for by the site's own domain.
    for (const s of sites.slice(0, 10)) if ((await hosting.value.domains(lastPart(s.name)).catch(() => [])).some((d) => isSame(name, d.domain))) site = s;
  }
  if (!site || !hosting.value) throw new ProviderError("googlecloud", 404, missing("Google Cloud", "app", name, [...services.map((s) => s.metadata?.name ?? ""), ...sites.map((s) => lastPart(s.name))]));
  const id = lastPart(site.name);
  const [releases, domains] = await Promise.all([hosting.value.releases(id), hosting.value.domains(id).catch(() => null)]);
  return { app: id, kind: "Firebase Hosting", url: site.defaultUrl ?? null, recentReleases: releases, domains: domains ?? "Could not be read." };
};

/** Takes what Kavo needs from the pasted key file: the private key, whose it is and which project. */
export function googleKey(raw: string): Credential {
  let file: { type?: unknown; private_key?: unknown; client_email?: unknown; project_id?: unknown };
  try {
    file = JSON.parse(raw) as typeof file;
  } catch {
    throw invalid("googlecloud", "Paste the whole JSON key file, from the first { to the last }.");
  }
  if (!file || typeof file !== "object" || file.type !== "service_account") throw invalid("googlecloud", "That is not a service account key. In Google Cloud, open the service account > Keys > Add key > JSON.");
  const { private_key: token, client_email: user, project_id: team } = file;
  if (typeof token !== "string" || !token.includes("PRIVATE KEY") || typeof user !== "string" || !/^[a-z0-9-]+@[a-z0-9.-]+\.gserviceaccount\.com$/.test(user) || typeof team !== "string" || !/^[a-z0-9.:-]{4,100}$/.test(team)) {
    throw invalid("googlecloud", "The key file is not complete. Create a new JSON key and paste the whole file.");
  }
  try {
    createPrivateKey(token);
  } catch {
    throw invalid("googlecloud", "The private key in that file is damaged. Create a new JSON key and paste the whole file.");
  }
  return { token, user, team };
}

const verifyGoogle: Verify = async (cred, _input, fetchImpl) => {
  // Every API here is optional, so one that answers is enough.
  const [run, hosting, dns, builds] = await Promise.all([
    part(() => runServices(cred, fetchImpl)),
    part(() => firebaseSites(cred, fetchImpl)),
    part(() => readGoogle(cred, { what: "dns", fetchImpl })),
    part(async () => (await google(cred, "build", fetchImpl))(`https://cloudbuild.googleapis.com/v1/projects/${enc(cred.team ?? "")}/locations/global/builds?pageSize=1`)),
  ]);
  if ([run, hosting, dns, builds].every((p) => p.error)) {
    if (run.error?.status === 401) throw run.error;
    throw new ProviderError("googlecloud", 403, `The key works, but it can't read anything in ${cred.team} yet. Give the service account the viewer roles from the steps. A new role can take a few minutes to work.`);
  }
  const apps = (run.value?.length ?? 0) + (hosting.value?.sites.length ?? 0);
  return { accountLabel: `${cred.team}: ${countLabel(apps, "app", "apps")}`, credential: cred };
};

// ---------- Microsoft Azure ----------
// token: the client secret. user: the application (client) ID. site: the directory (tenant).

const AZURE = "https://management.azure.com";
const AZURE_VERSIONS = { subscriptions: "2022-12-01", web: "2026-09-01", dns: "2018-05-01", cdn: "2025-04-15" };
type AzureGet = <T>(path: string, version: string) => Promise<T[]>;

async function azure(cred: Credential, fetchImpl?: FetchLike): Promise<AzureGet> {
  let token: string | undefined;
  try {
    ({ access_token: token } = await serviceJson<{ access_token?: string }>("azure", `https://login.microsoftonline.com/${enc(cred.site ?? "")}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: cred.user ?? "", client_secret: cred.token, grant_type: "client_credentials", scope: `${AZURE}/.default` }).toString(),
      secrets: [cred.token, enc(cred.token)],
      fetchImpl,
    }));
  } catch (err) {
    if (!(err instanceof ProviderError)) throw err;
    if (/7000222/.test(err.message)) throw new ProviderError("azure", 401, "The client secret has expired. Create a new one and connect again.");
    if (/7000215/.test(err.message)) throw new ProviderError("azure", 401, "The client secret is wrong. Copy its Value, not its Secret ID.");
    if (/700016|90002|900023/.test(err.message)) throw new ProviderError("azure", 401, "Azure does not know that application in that directory. Check the application (client) ID and the directory (tenant) ID.");
    throw err;
  }
  if (!token) throw new ProviderError("azure", 401, "Azure did not accept the application. Check all three values.");
  const get = <T>(url: string) => serviceJson<{ value?: T[]; nextLink?: string | null }>("azure", url, { headers: { authorization: `Bearer ${token}` }, secrets: [token!], fetchImpl });
  return async <T>(path: string, version: string) => {
    const rows: T[] = [];
    let url: string | null = `${AZURE}${path}${path.includes("?") ? "&" : "?"}api-version=${version}`;
    for (let page = 0; url && page < 4; page++) {
      const answer: { value?: T[]; nextLink?: string | null } = await get<T>(url);
      rows.push(...(answer.value ?? []));
      url = answer.nextLink?.startsWith(`${AZURE}/`) ? answer.nextLink : null;
    }
    return rows;
  };
}

interface AzureItem<P> { id?: string; name?: string; kind?: string; sku?: { name?: string }; type?: string; properties?: P }
/** The path of something Azure listed, checked before more is read under it. */
function azurePath(id: string | undefined): string {
  if (!id || !/^\/subscriptions\/[A-Za-z0-9()._/-]+$/.test(id) || id.split("/").some((s) => /^\.+$/.test(s))) throw new ProviderError("azure", 404, "Azure sent an address Kavo could not use.");
  return id;
}
const azureSubscriptions = async (get: AzureGet) => (await get<{ subscriptionId?: string; displayName?: string; state?: string }>("/subscriptions", AZURE_VERSIONS.subscriptions)).filter((s) => s.subscriptionId && s.state !== "Deleted");
/** The same list from every subscription the application can see (the first five). */
async function acrossAzure<P>(get: AzureGet, type: string, version: string): Promise<AzureItem<P>[]> {
  const subs = (await azureSubscriptions(get)).slice(0, 5);
  if (subs.length === 0) throw new ProviderError("azure", 403, "The application can't see any subscription. Give it the Reader role on yours: Subscriptions > Access control (IAM). It can take up to 10 minutes to work.");
  return (await Promise.all(subs.map((s) => get<AzureItem<P>>(`/subscriptions/${enc(s.subscriptionId!)}/providers/${type}`, version)))).flat();
}

type WebApp = { state?: string; availabilityState?: string; enabled?: boolean; defaultHostName?: string; hostNames?: string[]; httpsOnly?: boolean; lastModifiedTimeUtc?: string };
type StaticApp = { defaultHostname?: string; customDomains?: string[]; repositoryUrl?: string; branch?: string };
/** Azure's build service numbers its results. */
const KUDU: Record<number, string> = { 0: "pending", 1: "building", 2: "deploying", 3: "failed", 4: "success", 5: "conflict", 6: "partly successful" };
type AzureRecord = { TTL?: number; fqdn?: string; ARecords?: { ipv4Address?: string }[]; AAAARecords?: { ipv6Address?: string }[]; CNAMERecord?: { cname?: string }; MXRecords?: { preference?: number; exchange?: string }[]; NSRecords?: { nsdname?: string }[]; TXTRecords?: { value?: string[] }[]; caaRecords?: { tag?: string; value?: string }[]; SOARecord?: { host?: string }; targetResource?: { id?: string } };

function azureRows(r: AzureItem<AzureRecord>): RecordRow[] {
  const p = r.properties ?? {};
  const row = (value: string | undefined | null, priority?: number): RecordRow => ({ type: r.type?.split("/").pop() ?? null, name: r.name ?? null, value: value ?? null, ttl: p.TTL ?? null, ...(priority !== undefined ? { priority } : {}) });
  const rows = [
    ...(p.ARecords ?? []).map((v) => row(v.ipv4Address)),
    ...(p.AAAARecords ?? []).map((v) => row(v.ipv6Address)),
    ...(p.CNAMERecord ? [row(p.CNAMERecord.cname)] : []),
    ...(p.MXRecords ?? []).map((v) => row(v.exchange, v.preference)),
    ...(p.NSRecords ?? []).map((v) => row(v.nsdname)),
    ...(p.TXTRecords ?? []).map((v) => row((v.value ?? []).join(""))),
    ...(p.caaRecords ?? []).map((v) => row(`${v.tag} ${v.value}`)),
    ...(p.SOARecord ? [row(p.SOARecord.host)] : []),
  ];
  if (p.targetResource?.id) rows.push(row(`Azure resource: ${p.targetResource.id.split("/").slice(-2).join("/")}`));
  return rows.length ? rows : [row("Empty: the Azure resource it pointed to may have been deleted.")];
}

const readAzure: Reader = async (cred, { what, name, fetchImpl }) => {
  const get = await azure(cred, fetchImpl);
  if (what === "dns") {
    const zones = await acrossAzure<{ nameServers?: string[] }>(get, "Microsoft.Network/dnszones?$top=100", AZURE_VERSIONS.dns);
    let nameServers: string[] = [];
    const answer = await readDns("azure", name, zones, (z) => z.name ?? "", async (z) => {
      nameServers = z.properties?.nameServers ?? [];
      return (await get<AzureItem<AzureRecord>>(`${azurePath(z.id)}/recordsets?$top=100`, AZURE_VERSIONS.dns)).flatMap(azureRows);
    });
    return name ? { ...answer, nameServers } : answer;
  }
  if (what === "cdn") {
    type Profile = { provisioningState?: string; resourceState?: string };
    type Endpoint = { hostName?: string; enabledState?: string; deploymentStatus?: string };
    type Domain = { hostName?: string; domainValidationState?: string; deploymentStatus?: string; tlsSettings?: { certificateType?: string; minimumTlsVersion?: string } };
    type Route = { patternsToMatch?: string[]; httpsRedirect?: string; forwardingProtocol?: string; enabledState?: string; cacheConfiguration?: { queryStringCachingBehavior?: string } | null };
    const profiles = (await acrossAzure<Profile>(get, "Microsoft.Cdn/profiles", AZURE_VERSIONS.cdn)).filter((p) => /FrontDoor/i.test(p.sku?.name ?? ""));
    const full = await Promise.all(
      profiles.slice(0, 6).map(async (p) => {
        const base = azurePath(p.id);
        const [endpoints, domains] = await Promise.all([get<AzureItem<Endpoint>>(`${base}/afdEndpoints`, AZURE_VERSIONS.cdn), get<AzureItem<Domain>>(`${base}/customDomains`, AZURE_VERSIONS.cdn)]);
        return { p, endpoints, domains };
      }),
    );
    const kept = name ? full.filter((f) => isSame(name, f.p.name, ...f.endpoints.map((e) => e.properties?.hostName), ...f.domains.map((d) => d.properties?.hostName))) : full;
    if (name && kept.length === 0) throw new ProviderError("azure", 404, missing("Front Door", "profile", name, full.flatMap((f) => f.domains[0]?.properties?.hostName ?? f.p.name ?? [])));
    return listed("profiles", await Promise.all(kept.map(async ({ p, endpoints, domains }) => ({
      name: p.name ?? null,
      state: p.properties?.resourceState ?? null,
      domains: domains.map((d) => ({ domain: d.properties?.hostName ?? null, validation: d.properties?.domainValidationState ?? null, deployment: d.properties?.deploymentStatus ?? null, certificate: d.properties?.tlsSettings?.certificateType ?? null, minimumTls: d.properties?.tlsSettings?.minimumTlsVersion ?? null })),
      endpoints: await Promise.all(endpoints.slice(0, 5).map(async (e) => ({
        host: e.properties?.hostName ?? null,
        enabled: e.properties?.enabledState === "Enabled",
        ...(name ? { routes: (await get<AzureItem<Route>>(`${azurePath(e.id)}/routes`, AZURE_VERSIONS.cdn).catch(() => [])).map((r) => ({ paths: r.properties?.patternsToMatch ?? [], enabled: r.properties?.enabledState === "Enabled", httpsRedirect: r.properties?.httpsRedirect ?? null, toOrigin: r.properties?.forwardingProtocol ?? null, cached: Boolean(r.properties?.cacheConfiguration) })) } : {}),
      }))),
    }))));
  }
  const [web, still] = await Promise.all([part(() => acrossAzure<WebApp>(get, "Microsoft.Web/sites", AZURE_VERSIONS.web)), part(() => acrossAzure<StaticApp>(get, "Microsoft.Web/staticSites", AZURE_VERSIONS.web))]);
  const notes = notesFor([["App Service", web], ["Static Web Apps", still]]);
  const webView = (a: AzureItem<WebApp>) => ({ name: a.name ?? null, kind: /functionapp/i.test(a.kind ?? "") ? "Function app" : "Web app", state: a.properties?.state ?? null, available: a.properties?.availabilityState ?? null, url: a.properties?.defaultHostName ?? null, domains: (a.properties?.hostNames ?? []).filter((h) => h !== a.properties?.defaultHostName).slice(0, 20), httpsOnly: a.properties?.httpsOnly ?? null, changedAt: a.properties?.lastModifiedTimeUtc ?? null });
  const staticView = (a: AzureItem<StaticApp>) => ({ name: a.name ?? null, kind: "Static web app", url: a.properties?.defaultHostname ?? null, domains: a.properties?.customDomains ?? [], repo: cleanRepo(a.properties?.repositoryUrl), branch: a.properties?.branch ?? null });
  if (!name) return { ...listed("apps", [...(web.value ?? []).map(webView), ...(still.value ?? []).map(staticView)]), ...notes };
  const app = web.value?.find((a) => isSame(name, a.name, ...(a.properties?.hostNames ?? [])));
  if (app) {
    type Deployment = { active?: boolean; status?: number; message?: string; start_time?: string; end_time?: string };
    const base = azurePath(app.id);
    const deployments = await get<AzureItem<Deployment>>(`${base}/deployments`, AZURE_VERSIONS.web).catch(() => null);
    return {
      ...webView(app),
      recentDeploys: deployments ? newestFirst(deployments, (d) => d.properties?.start_time).slice(0, 10).map((d) => ({ status: KUDU[d.properties?.status ?? -1] ?? d.properties?.status ?? null, live: d.properties?.active ?? null, message: clipText(d.properties?.message?.split("\n")[0], 200), startedAt: d.properties?.start_time ?? null, finishedAt: d.properties?.end_time ?? null })) : "Could not be read.",
    };
  }
  const site = still.value?.find((a) => isSame(name, a.name, a.properties?.defaultHostname, ...(a.properties?.customDomains ?? [])));
  if (!site) throw new ProviderError("azure", 404, missing("Azure", "app", name, [...(web.value ?? []), ...(still.value ?? [])].map((a) => a.name ?? "")));
  type Build = { buildId?: string; sourceBranch?: string; status?: string; createdTimeUtc?: string; lastUpdatedOn?: string; pullRequestTitle?: string | null };
  const builds = await get<AzureItem<Build>>(`${azurePath(site.id)}/builds`, AZURE_VERSIONS.web);
  return { ...staticView(site), environments: builds.slice(0, 15).map((b) => ({ environment: b.properties?.buildId === "default" ? "production" : (b.properties?.buildId ?? null), status: b.properties?.status ?? null, branch: b.properties?.sourceBranch ?? null, pullRequest: clipText(b.properties?.pullRequestTitle, 120), updatedAt: b.properties?.lastUpdatedOn ?? null })), next: "Static web apps build in GitHub Actions or Azure DevOps: read the builds there to see why one failed." };
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const verifyAzure: Verify = async (cred, input, fetchImpl) => {
  if (!UUID.test(cred.user ?? "")) throw invalid("azure", "The application (client) ID is the long code on the app registration's Overview page.");
  const tenant = input.site?.trim() ?? "";
  if (!UUID.test(tenant)) throw invalid("azure", "The directory (tenant) ID is the long code on the app registration's Overview page.");
  if (UUID.test(cred.token)) throw invalid("azure", "That is the Secret ID. Copy the secret's Value instead: Azure shows it once, right after you create it.");
  cred.site = tenant;
  const subs = await azureSubscriptions(await azure(cred, fetchImpl));
  if (subs.length === 0) throw new ProviderError("azure", 403, "The application works, but it can't see any subscription yet. Give it the Reader role: Subscriptions > yours > Access control (IAM). It can take up to 10 minutes to work.");
  return { accountLabel: countLabel(subs.length, "subscription", "subscriptions", subs[0]?.displayName), credential: cred };
};

// ---------- Jenkins ----------

const jenkinsRequest = (cred: Credential, fetchImpl?: FetchLike) => ({ headers: basic(cred.user ?? "", cred.token), secrets: [cred.token, Buffer.from(`${cred.user}:${cred.token}`).toString("base64")], hosted: true, fetchImpl });
const jenkinsGet = <T>(cred: Credential, path: string, tree: string, fetchImpl?: FetchLike) => serviceJson<T>("jenkins", `${cred.site}${path}/api/json?tree=${enc(tree)}`, jenkinsRequest(cred, fetchImpl));
type JenkinsJob = { name?: string; color?: string; jobs?: JenkinsJob[] };
type JenkinsChange = { items?: { commitId?: string; msg?: string }[] };
type JenkinsBuild = { number?: number; result?: string | null; building?: boolean; timestamp?: number; duration?: number; changeSets?: JenkinsChange[]; changeSet?: JenkinsChange };
const JENKINS_COLORS: Record<string, string> = { blue: "passing", red: "failing", yellow: "unstable", aborted: "aborted", disabled: "switched off", notbuilt: "never built", grey: "never built" };
const jenkinsState = (color?: string) => (color ? `${JENKINS_COLORS[color.replace(/_anime$/, "")] ?? color}${color.endsWith("_anime") ? ", building now" : ""}` : null);
/** A branch job is called feature%2Fheader. */
const readable = (name = "") => {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};
type FlatJob = { path: string[]; title: string; color?: string; folder: boolean };
const flatten = (jobs: JenkinsJob[] = [], above: string[] = []): FlatJob[] =>
  jobs.flatMap((j) => {
    const path = [...above, j.name ?? ""];
    return [{ path, title: path.map(readable).join("/"), color: j.color, folder: Boolean(j.jobs) }, ...flatten(j.jobs, path)];
  });
const jenkinsJobs = async (cred: Credential, fetchImpl?: FetchLike) => {
  const one = (inner: string) => `jobs[name,color${inner}]{0,100}`;
  return flatten((await jenkinsGet<{ jobs?: JenkinsJob[] }>(cred, "", one(`,${one(`,${one("")}`)}`), fetchImpl)).jobs);
};

const readJenkins: Reader = async (cred, { name, fetchImpl }) => {
  const jobs = await jenkinsJobs(cred, fetchImpl);
  const runnable = jobs.filter((j) => !j.folder);
  const list = (rows: FlatJob[]) => listed("jobs", rows.map((j) => ({ name: j.title, state: jenkinsState(j.color) })));
  if (!name) return list([...runnable].sort((a, b) => Number(!a.color?.startsWith("red")) - Number(!b.color?.startsWith("red"))));
  const wanted = name.replace(/^\/+|\/+$/g, "");
  const whole = jobs.filter((j) => j.title.toLowerCase() === wanted.toLowerCase());
  // Every project can have a branch called "main".
  const matches = whole.length ? whole : jobs.filter((j) => readable(j.path.at(-1)).toLowerCase() === wanted.toLowerCase());
  if (matches.length > 1) return several(matches.map((j) => j.title));
  const hit = matches[0];
  if (!hit) throw new ProviderError("jenkins", 404, missing("Jenkins", "job", name, runnable.map((j) => j.title)));
  if (hit.folder) return { folder: hit.title, ...list(runnable.filter((j) => j.title.startsWith(`${hit.title}/`))), next: "Ask again with one of these names for its builds." };
  const at = hit.path.map((p) => `/job/${enc(p)}`).join("");
  const change = "items[commitId,msg]{0,5}";
  const { builds = [] } = await jenkinsGet<{ builds?: JenkinsBuild[] }>(cred, at, `builds[number,result,building,timestamp,duration,changeSets[${change}],changeSet[${change}]]{0,12}`, fetchImpl);
  const bad = builds.find((b) => b.result === "FAILURE" || b.result === "UNSTABLE");
  let log = "";
  if (bad?.number) {
    // Newer versions can send only the end of a log. Older ones send all of it, up to the size limit.
    const read = (path: string) => serviceText("jenkins", `${cred.site}${at}/${bad.number}/${path}`, { ...jenkinsRequest(cred, fetchImpl), headers: { ...basic(cred.user ?? "", cred.token), accept: "text/plain" } });
    log = await read("logText/progressiveText?start=-8000").catch(() => read("consoleText")).catch(() => "");
  }
  return {
    job: hit.title,
    recentBuilds: builds.map((b) => {
      const change = [...(b.changeSets ?? []), ...(b.changeSet ? [b.changeSet] : [])].flatMap((c) => c.items ?? [])[0];
      return { build: b.number ?? null, result: b.building ? "building now" : (b.result ?? null), startedAt: isoTime(b.timestamp), seconds: b.duration ? Math.round(b.duration / 1000) : null, change: clipText(change?.msg?.split("\n")[0], 120), sha: change?.commitId?.slice(0, 7) ?? null };
    }),
    ...(bad ? { latestFailure: { build: bad.number ?? null, result: bad.result ?? null, endOfLog: log ? logTail(log) : "The log could not be read." } } : {}),
  };
};

const verifyJenkins: Verify = async (cred, input, fetchImpl) => {
  if (!cred.user) throw invalid("jenkins", "Enter the Jenkins username the token belongs to.");
  cred.site = toolAddress("jenkins", input.site, /\/(job|view|user|me|manage|login|api|blue)(\/.*)?$/i);
  try {
    const jobs = (await jenkinsJobs(cred, fetchImpl)).filter((j) => !j.folder);
    if (jobs.length === 0) throw new ProviderError("jenkins", 403, "Jenkins answered, but this user can't see any jobs. Give the user the Overall > Read and Job > Read permissions.");
    return { accountLabel: `${new URL(cred.site).hostname}: ${countLabel(jobs.length, "job", "jobs")}`, credential: cred };
  } catch (err) {
    if (err instanceof ProviderError && (err.status === 401 || (err.status >= 300 && err.status < 400))) throw new ProviderError("jenkins", 401, "Jenkins refused the username or token. Use an API token, not the password, and the username it was made for.");
    throw err;
  }
};

// ---------- TeamCity ----------

const teamcityGet = <T>(cred: Credential, path: string, locator: string, fields: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("teamcity", `${cred.site}/app/rest/${path}?${new URLSearchParams({ locator, fields }).toString()}`, { headers: bearer(cred), secrets: [cred.token], hosted: true, fetchImpl });
type TeamcityType = { id?: string; name?: string; projectName?: string; paused?: boolean };
type TeamcityBuild = { id?: number; number?: string; status?: string; state?: string; statusText?: string; branchName?: string; startDate?: string; finishDate?: string };
const teamcityTypes = async (cred: Credential, fetchImpl?: FetchLike) =>
  (await teamcityGet<{ buildType?: TeamcityType[] }>(cred, "buildTypes", "count:200", "buildType(id,name,projectName,paused)", fetchImpl)).buildType ?? [];
/** 20240408T162559+0200 */
const teamcityTime = (t?: string) => t?.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)([+-]\d\d)(\d\d)$/, "$1-$2-$3T$4:$5:$6$7:$8") ?? null;

const readTeamcity: Reader = async (cred, { name, fetchImpl }) => {
  const types = await teamcityTypes(cred, fetchImpl);
  const title = (t: TeamcityType) => `${t.projectName ?? ""} / ${t.name ?? ""}`;
  const fields = "build(id,number,status,state,statusText,branchName,startDate,finishDate,buildType(id,name,projectName))";
  const view = (b: TeamcityBuild) => ({ build: b.number ?? null, result: b.state === "finished" ? (b.status ?? null) : (b.state ?? null), summary: clipText(b.statusText, 200), branch: b.branchName ?? null, startedAt: teamcityTime(b.startDate), finishedAt: teamcityTime(b.finishDate) });
  // Without defaultFilter, builds of other branches and ones that could not start are hidden.
  const builds = async (locator: string) => (await teamcityGet<{ build?: (TeamcityBuild & { buildType?: TeamcityType })[] }>(cred, "builds", `${locator}defaultFilter:false,personal:false,count:15`, fields, fetchImpl)).build ?? [];
  if (!name) {
    const recent = await builds("");
    return { ...listed("configurations", types.map((t) => ({ name: title(t), id: t.id ?? null, ...(t.paused ? { paused: true } : {}) }))), recentBuilds: recent.slice(0, 10).map((b) => ({ configuration: b.buildType ? title(b.buildType) : null, ...view(b) })) };
  }
  const whole = types.filter((t) => isSame(name, t.id, title(t)));
  const matches = whole.length ? whole : types.filter((t) => isSame(name, t.name, t.projectName, t.projectName?.split(" / ").pop()));
  if (matches.length > 1) return several(matches.map(title));
  const type = matches[0];
  if (!type?.id) throw new ProviderError("teamcity", 404, missing("TeamCity", "build configuration", name, types.map(title)));
  const recent = await builds(`buildType:(id:${type.id}),`);
  const bad = recent.find((b) => b.state === "finished" && b.status === "FAILURE");
  let failure: unknown = null;
  if (bad?.id) {
    const [problems, tests] = await Promise.all([
      teamcityGet<{ problemOccurrence?: { type?: string; details?: string }[] }>(cred, "problemOccurrences", `build:(id:${Number(bad.id)}),count:10`, "problemOccurrence(type,details)", fetchImpl).catch(() => null),
      teamcityGet<{ testOccurrence?: { name?: string; details?: string }[] }>(cred, "testOccurrences", `build:(id:${Number(bad.id)}),status:FAILURE,count:8`, "testOccurrence(name,details)", fetchImpl).catch(() => null),
    ]);
    failure = { ...view(bad), problems: (problems?.problemOccurrence ?? []).map((p) => clipText(p.details || p.type, 400)), failedTests: (tests?.testOccurrence ?? []).map((t) => ({ test: clipText(t.name, 160), message: clipText(t.details?.trim(), 400) })) };
  }
  return { configuration: title(type), recentBuilds: recent.map(view), ...(failure ? { latestFailure: failure } : {}) };
};

const verifyTeamcity: Verify = async (cred, input, fetchImpl) => {
  cred.site = toolAddress("teamcity", input.site, /\/(project|buildConfiguration|build|admin|favorite|login\.html|overview\.html|profile\.html|app)(\/.*)?$/i);
  const types = await teamcityTypes(cred, fetchImpl);
  return { accountLabel: `${new URL(cred.site).hostname}: ${countLabel(types.length, "build configuration", "build configurations")}`, credential: cred };
};

// ---------- Octopus Deploy ----------

const octopusGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("octopus", `${cred.site}/api/${path}`, { headers: { "x-octopus-apikey": cred.token }, secrets: [cred.token], hosted: true, fetchImpl });
type Named = { Id: string; Name?: string; Slug?: string };
type OctopusBoard = { Projects?: Named[]; Environments?: Named[]; Items?: { ProjectId?: string; EnvironmentId?: string; ReleaseVersion?: string; State?: string; ErrorMessage?: string | null; HasWarningsOrErrors?: boolean; CompletedTime?: string | null; IsCurrent?: boolean }[] };
type OctopusLog = { Name?: string; Status?: string; Children?: OctopusLog[]; LogElements?: { Category?: string; MessageText?: string }[] };
const octopusSpaces = (cred: Credential, fetchImpl?: FetchLike) => octopusGet<Named[]>(cred, "spaces/all", fetchImpl);

/** The deepest steps that failed, with what they said. */
function failedSteps(nodes: OctopusLog[] = []): { step: string | null; said: string }[] {
  return nodes.filter((n) => n.Status === "Failed").flatMap((n) => {
    const below = failedSteps(n.Children);
    if (below.length) return below;
    const lines = n.LogElements ?? [];
    const errors = lines.filter((l) => l.Category === "Error" || l.Category === "Fatal");
    return [{ step: n.Name ?? null, said: logTail((errors.length ? errors : lines).map((l) => l.MessageText ?? "").join("\n"), 1_500) }];
  });
}

const readOctopus: Reader = async (cred, { name, fetchImpl }) => {
  const spaces = (await octopusSpaces(cred, fetchImpl)).slice(0, 4);
  const boards = await Promise.all(spaces.map(async (space) => ({ space, board: await octopusGet<OctopusBoard>(cred, `${enc(space.Id)}/dashboard`, fetchImpl) })));
  const projects = boards.flatMap(({ space, board }) => (board.Projects ?? []).map((project) => ({ space, board, project })));
  const kept = name ? projects.filter((p) => isSame(name, p.project.Name, p.project.Slug, `${p.space.Name}/${p.project.Name}`)) : projects;
  if (name && kept.length > 1) return several(kept.map((p) => `${p.space.Name}/${p.project.Name}`));
  if (name && kept.length === 0) throw new ProviderError("octopus", 404, missing("Octopus Deploy", "project", name, projects.map((p) => p.project.Name ?? "")));
  const view = ({ space, board, project }: (typeof projects)[number]) => ({
    project: project.Name ?? null,
    space: space.Name ?? null,
    environments: (board.Items ?? []).filter((i) => i.ProjectId === project.Id && i.IsCurrent !== false).map((i) => ({ environment: board.Environments?.find((e) => e.Id === i.EnvironmentId)?.Name ?? null, release: i.ReleaseVersion ?? null, state: i.State ?? null, ...(i.ErrorMessage ? { error: clipText(i.ErrorMessage, 400) } : {}), ...(i.HasWarningsOrErrors && !i.ErrorMessage ? { warnings: true } : {}), finishedAt: i.CompletedTime ?? null })),
  });
  if (!name) return listed("projects", kept.map(view));
  const { space, project } = kept[0];
  type Task = { Id: string; Description?: string; ErrorMessage?: string | null; CompletedTime?: string | null };
  const tasks = await part(() => octopusGet<{ Items?: Task[] }>(cred, `${enc(space.Id)}/tasks?name=Deploy&states=Failed&project=${enc(project.Id)}&take=3`, fetchImpl));
  const last = tasks.value?.Items?.[0];
  const detail = last ? await octopusGet<{ ActivityLogs?: OctopusLog[] }>(cred, `${enc(space.Id)}/tasks/${enc(last.Id)}/details?verbose=false&tail=50`, fetchImpl).catch(() => null) : null;
  return { ...view(kept[0]), ...(last ? { latestFailure: { deploy: clipText(last.Description, 200), error: clipText(last.ErrorMessage, 600), finishedAt: last.CompletedTime ?? null, failedSteps: failedSteps(detail?.ActivityLogs).slice(0, 4) } } : {}) };
};

const verifyOctopus: Verify = async (cred, input, fetchImpl) => {
  if (!cred.token.startsWith("API-")) throw invalid("octopus", "The API key starts with API-. Copy it again.");
  cred.site = toolAddress("octopus", input.site, /\/(app|api)([/#?].*)?$/i);
  const spaces = await octopusSpaces(cred, fetchImpl);
  if (!Array.isArray(spaces)) throw new ProviderError("octopus", 404, "No Octopus Deploy at that address.");
  return { accountLabel: `${new URL(cred.site).hostname}: ${countLabel(spaces.length, "space", "spaces", spaces[0]?.Name)}`, credential: cred };
};

// ---------- Argo CD ----------

const argoGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("argocd", `${cred.site}/api/v1/applications${path}`, { headers: bearer(cred), secrets: [cred.token], hosted: true, fetchImpl });
type ArgoSource = { repoURL?: string; path?: string; chart?: string; targetRevision?: string };
type ArgoApp = {
  metadata?: { name?: string; namespace?: string };
  spec?: { project?: string; source?: ArgoSource; sources?: ArgoSource[] };
  status?: { sync?: { status?: string; revision?: string }; health?: { status?: string; message?: string }; conditions?: { type?: string; message?: string }[]; operationState?: { phase?: string; message?: string; finishedAt?: string }; summary?: { images?: string[]; externalURLs?: string[] }; history?: { revision?: string; deployedAt?: string }[] };
};
// Only these paths work in a list: Argo CD leaves out any other without saying so.
const ARGO_FIELDS = ["metadata.name", "metadata.namespace", "spec.project", "spec.source", "spec.sources", "status.sync.status", "status.sync.revision", "status.health", "status.conditions", "status.operationState.phase", "status.operationState.finishedAt", "status.summary"].map((f) => `items.${f}`).join(",");
const argoApps = async (cred: Credential, fetchImpl?: FetchLike) => (await argoGet<{ items?: ArgoApp[] | null }>(cred, `?fields=${ARGO_FIELDS}`, fetchImpl)).items ?? [];

const readArgo: Reader = async (cred, { name, fetchImpl }) => {
  const apps = await argoApps(cred, fetchImpl);
  const view = (a: ArgoApp) => ({ name: a.metadata?.name ?? null, namespace: a.metadata?.namespace ?? null, project: a.spec?.project ?? null, health: a.status?.health?.status ?? null, sync: a.status?.sync?.status ?? null, lastSync: a.status?.operationState?.phase ?? null, lastSyncAt: a.status?.operationState?.finishedAt ?? null });
  const well = (a: ArgoApp) => a.status?.health?.status === "Healthy" && a.status?.sync?.status === "Synced";
  if (!name) return listed("applications", [...apps].sort((a, b) => Number(well(a)) - Number(well(b))).map(view));
  // Two teams can each have an app called "api".
  const full = (a: ArgoApp) => `${a.metadata?.namespace ?? ""}/${a.metadata?.name ?? ""}`;
  const whole = apps.filter((a) => full(a) === name.trim());
  const called = whole.length ? whole : apps.filter((a) => a.metadata?.name?.toLowerCase() === name.trim().toLowerCase());
  const matches = called.length ? called : apps.filter((a) => isSame(name, ...(a.status?.summary?.externalURLs ?? [])));
  if (matches.length > 1) return several(matches.map(full));
  const hit = matches[0];
  if (!hit?.metadata?.name) throw new ProviderError("argocd", 404, missing("Argo CD", "application", name, apps.map((a) => a.metadata?.name ?? "")));
  const app = await argoGet<ArgoApp>(cred, `/${enc(hit.metadata.name)}?${new URLSearchParams({ ...(hit.spec?.project ? { project: hit.spec.project } : {}), ...(hit.metadata.namespace ? { appNamespace: hit.metadata.namespace } : {}) }).toString()}`, fetchImpl);
  const s = app.status ?? {};
  return {
    ...view(app),
    healthMessage: clipText(s.health?.message, 400),
    lastSyncMessage: clipText(s.operationState?.message, 600),
    problems: (s.conditions ?? []).slice(0, 5).map((c) => ({ type: c.type ?? null, message: clipText(c.message, 500) })),
    sources: (app.spec?.sources ?? (app.spec?.source ? [app.spec.source] : [])).slice(0, 5).map((r) => ({ repo: cleanRepo(r.repoURL), path: r.path ?? null, chart: r.chart ?? null, revision: r.targetRevision ?? null })),
    liveRevision: s.sync?.revision?.slice(0, 12) ?? null,
    addresses: (s.summary?.externalURLs ?? []).slice(0, 10),
    images: (s.summary?.images ?? []).slice(0, 15),
    recentDeploys: (s.history ?? []).slice(-8).reverse().map((h) => ({ revision: h.revision?.slice(0, 12) ?? null, at: h.deployedAt ?? null })),
  };
};

const verifyArgo: Verify = async (cred, input, fetchImpl) => {
  cred.site = toolAddress("argocd", input.site, /\/(applications|settings|login|user-info|api)([/?].*)?$/i);
  const apps = await argoApps(cred, fetchImpl);
  if (apps.length === 0) throw new ProviderError("argocd", 403, "Argo CD answered, but this account can't see any applications. Give it the applications, get permission from the steps.");
  return { accountLabel: `${new URL(cred.site).hostname}: ${countLabel(apps.length, "application", "applications")}`, credential: cred };
};

export const CLOUD_READERS: Record<CloudProvider, Reader> = { googlecloud: readGoogle, azure: readAzure, jenkins: readJenkins, teamcity: readTeamcity, octopus: readOctopus, argocd: readArgo };
export const CLOUD_VERIFY: Record<CloudProvider, Verify> = { googlecloud: verifyGoogle, azure: verifyAzure, jenkins: verifyJenkins, teamcity: verifyTeamcity, octopus: verifyOctopus, argocd: verifyArgo };

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { all, awsEncode, parseXml, signAwsGet, textAt, type XmlNode } from "@/lib/ask/aws-sign";
import {
  ProviderError,
  isMoreProvider,
  label,
  normalizeWordPressSite,
  providerFetch,
  serviceJson,
  serviceText,
  type Credential,
  type FetchLike,
  type MoreProvider,
  type VerifiedCredential,
} from "@/lib/ask/providers";
import { CLOUD_READERS, CLOUD_READS, CLOUD_VERIFY, googleKey, isCloudProvider } from "@/lib/ask/cloud-services";
import { DNS_READERS, DNS_READS, DNS_VERIFY, isDnsProvider } from "@/lib/ask/dns-services";
import { EXTRA_READERS, EXTRA_READS, EXTRA_VERIFY } from "@/lib/ask/extra-services";
import { cloudflareApps, codeDeploy, githubPages } from "@/lib/ask/linked-services";
import { NETWORK_READERS, NETWORK_READS, NETWORK_VERIFY, isNetworkProvider } from "@/lib/ask/network-services";
import { SITE_READERS, SITE_READS, SITE_VERIFY, isSiteProvider } from "@/lib/ask/site-services";
import { bearer, countLabel, enc, firstAllowed, isSame, listed, logTail, missing, refused, zoneFor, type Read, type What } from "@/lib/ask/service-kit";
import { clipText, credentialOf, fail, hostOf, notConnected, ok, type ProviderToolResult, type ToolCtx } from "@/lib/ask/tool-kit";

/**
 * Read-only services for Ask Kavo (Beta), all behind one tool,
 * connected_service, so the tool list stays short however many are added:
 *   Hosting: AWS (CloudFront, Route 53, Amplify), DigitalOcean, Railway,
 *            Fly.io, Heroku. CDN: Bunny.net, Fastly.
 *   Sites and stores: WooCommerce, Wix, Squarespace, Ghost, HubSpot.
 *   Builds: GitHub Actions and GitLab CI/CD, with the connected GitHub and
 *           GitLab tokens.
 * More services: extra-services.ts, cloud-services.ts, dns-services.ts,
 * site-services.ts, network-services.ts, and linked-services.ts for
 * the ones read through a connection already there.
 *
 * Nothing here writes. Answers are built field by field, never passed
 * through whole: some of these APIs return keys, environment variables or
 * people's details next to what Kavo needs. Orders, customers and contacts
 * are never requested.
 */

/** What each service can be asked for. The keys are the tool's `what`. */
export const SERVICE_READS = {
  aws: ["cdn", "dns", "deploys"],
  digitalocean: ["deploys", "dns", "servers"],
  railway: ["deploys"],
  fly: ["servers"],
  heroku: ["deploys", "domains"],
  bunny: ["cdn", "dns"],
  fastly: ["cdn"],
  woocommerce: ["site", "products"],
  wix: ["site", "posts", "products"],
  squarespace: ["site", "products"],
  ghost: ["site", "posts", "pages"],
  hubspot: ["pages", "posts", "domains"],
  github_actions: ["builds"],
  gitlab_ci: ["builds"],
  ...EXTRA_READS,
  ...CLOUD_READS,
  ...DNS_READS,
  ...SITE_READS,
  ...NETWORK_READS,
  cloudflare_pages: ["deploys"],
  cloudflare_workers: ["deploys"],
  github_pages: ["deploys"],
  aws_codedeploy: ["deploys"],
} as const satisfies Record<MoreProvider | "github_actions" | "gitlab_ci" | "cloudflare_pages" | "cloudflare_workers" | "github_pages" | "aws_codedeploy", readonly What[]>;

// ---------- AWS ----------

const AWS_REGION = /^(us|eu|ap|sa|ca|me|af|il|mx)-[a-z]{4,10}-\d$/;

function awsRegion(cred: Credential): string {
  const region = (cred.site ?? "us-east-1").trim().toLowerCase();
  if (!AWS_REGION.test(region)) throw new ProviderError("aws", 400, "Enter an AWS region such as us-east-1 or eu-west-1.");
  return region;
}

async function awsGet(cred: Credential, service: string, url: string, region: string, fetchImpl?: FetchLike): Promise<string> {
  const keys = { accessKeyId: cred.user ?? "", secretAccessKey: cred.token };
  return serviceText("aws", url, { headers: signAwsGet(url, { keys, region, service }), secrets: [cred.token], fetchImpl });
}

function distributionView(d: XmlNode) {
  return {
    id: textAt(d, "Id"),
    domain: textAt(d, "DomainName"),
    aliases: all(d, "Aliases", "Items", "CNAME").map((n) => n.text.trim()),
    enabled: textAt(d, "Enabled") === "true",
    status: textAt(d, "Status"),
    origins: all(d, "Origins", "Items", "Origin").map((o) => textAt(o, "DomainName")),
    viewerProtocol: textAt(d, "DefaultCacheBehavior", "ViewerProtocolPolicy"),
    minimumTls: textAt(d, "ViewerCertificate", "MinimumProtocolVersion"),
    httpVersion: textAt(d, "HttpVersion"),
    lastModified: textAt(d, "LastModifiedTime"),
  };
}

async function readAws(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "cdn") {
    const root = parseXml(await awsGet(cred, "cloudfront", "https://cloudfront.amazonaws.com/2020-05-31/distribution?MaxItems=100", "us-east-1", fetchImpl));
    const list = all(root, "DistributionList")[0];
    const rows = all(list, "Items", "DistributionSummary").map(distributionView);
    if (!name) return listed("distributions", rows, textAt(list, "IsTruncated") === "true");
    const hit = rows.filter((r) => isSame(name, r.id, r.domain, ...r.aliases));
    if (hit.length) return { distributions: hit };
    throw new ProviderError("aws", 404, missing("CloudFront", "distribution", name, rows.map((r) => r.aliases[0] ?? r.domain ?? "")));
  }
  if (what === "dns") {
    const root = parseXml(await awsGet(cred, "route53", "https://route53.amazonaws.com/2013-04-01/hostedzone?maxitems=100", "us-east-1", fetchImpl));
    const zones = all(root, "ListHostedZonesResponse", "HostedZones", "HostedZone").map((z) => ({
      id: (textAt(z, "Id") ?? "").replace(/^\/hostedzone\//, ""),
      domain: (textAt(z, "Name") ?? "").replace(/\.$/, ""),
      private: textAt(z, "Config", "PrivateZone") === "true",
      records: Number(textAt(z, "ResourceRecordSetCount") ?? 0),
    }));
    if (!name) return listed("zones", zones, textAt(root, "ListHostedZonesResponse", "IsTruncated") === "true");
    const zone = zoneFor(name, zones.filter((z) => !z.private), (z) => z.domain);
    if (!zone) throw new ProviderError("aws", 404, missing("Route 53", "domain", name, zones.map((z) => z.domain)));
    const sets = parseXml(await awsGet(cred, "route53", `https://route53.amazonaws.com/2013-04-01/hostedzone/${enc(zone.id)}/rrset?maxitems=300`, "us-east-1", fetchImpl));
    const rows = all(sets, "ListResourceRecordSetsResponse", "ResourceRecordSets", "ResourceRecordSet").map((r) => ({
      type: textAt(r, "Type"),
      name: (textAt(r, "Name") ?? "").replace(/\.$/, "").replace(/\\052/g, "*"),
      values: all(r, "ResourceRecords", "ResourceRecord").map((v) => clipText(textAt(v, "Value"), 200)),
      alias: textAt(r, "AliasTarget", "DNSName")?.replace(/\.$/, "") ?? null,
      ttl: textAt(r, "TTL"),
    }));
    return { domain: zone.domain, ...listed("records", rows, textAt(sets, "ListResourceRecordSetsResponse", "IsTruncated") === "true") };
  }
  const region = awsRegion(cred);
  const base = `https://amplify.${region}.amazonaws.com`;
  const amplify = async <T>(path: string) => JSON.parse(await awsGet(cred, "amplify", `${base}${path}`, region, fetchImpl)) as T;
  interface App { appId: string; name?: string; defaultDomain?: string; repository?: string; productionBranch?: { branchName?: string; status?: string; lastDeployTime?: number; thumbnailUrl?: string } }
  const at = (t?: number) => (t ? new Date(t * 1000).toISOString() : null);
  const { apps = [] } = await amplify<{ apps?: App[] }>("/apps?maxResults=100");
  if (!name) {
    return {
      region,
      ...listed("apps", apps.map((a) => ({ name: a.name ?? a.appId, domain: a.defaultDomain ?? null, repo: a.repository ?? null, productionBranch: a.productionBranch?.branchName ?? null, lastDeploy: at(a.productionBranch?.lastDeployTime), lastStatus: a.productionBranch?.status ?? null }))),
    };
  }
  const app = apps.find((a) => isSame(name, a.name, a.appId, a.defaultDomain));
  if (!app) throw new ProviderError("aws", 404, `${missing("Amplify", "app", name, apps.map((a) => a.name ?? a.appId))} Kavo looked in ${region}: reconnect AWS to choose another region.`);
  let branch = app.productionBranch?.branchName;
  if (!branch) branch = (await amplify<{ branches?: { branchName: string }[] }>(`/apps/${enc(app.appId)}/branches?maxResults=5`)).branches?.[0]?.branchName;
  if (!branch) return { app: app.name, region, note: "This app has no branches connected yet." };
  type Job = { jobId: string; status?: string; commitMessage?: string; commitId?: string; startTime?: number; endTime?: number };
  const jobsPath = `/apps/${enc(app.appId)}/branches/${awsEncode(branch)}/jobs`;
  const { jobSummaries = [] } = await amplify<{ jobSummaries?: Job[] }>(`${jobsPath}?maxResults=10`);
  let failedSteps: unknown;
  if (jobSummaries[0]?.status === "FAILED") {
    const detail = await amplify<{ job?: { steps?: { stepName?: string; status?: string; statusReason?: string }[] } }>(`${jobsPath}/${enc(jobSummaries[0].jobId)}`).catch(() => null);
    failedSteps = detail?.job?.steps?.filter((s) => s.status === "FAILED").map((s) => ({ step: s.stepName ?? null, reason: clipText(s.statusReason, 500) }));
  }
  return {
    app: app.name ?? app.appId,
    region,
    branch,
    recentDeploys: jobSummaries.map((j) => ({ status: j.status ?? null, commit: clipText(j.commitMessage?.split("\n")[0], 120), sha: j.commitId?.slice(0, 7) ?? null, startedAt: at(j.startTime), finishedAt: at(j.endTime) })),
    ...(failedSteps ? { failedSteps } : {}),
  };
}

// ---------- DigitalOcean ----------

function doGet<T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<T> {
  return serviceJson<T>("digitalocean", `https://api.digitalocean.com/v2${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
}

interface DoApp {
  id: string;
  spec?: { name?: string; domains?: { domain?: string }[]; services?: DoComponent[]; static_sites?: DoComponent[] };
  live_url?: string;
  active_deployment?: { phase?: string; created_at?: string };
}
interface DoComponent { github?: { repo?: string; branch?: string }; gitlab?: { repo?: string; branch?: string } }

async function readDigitalOcean(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "dns") {
    const { domains = [] } = await doGet<{ domains?: { name: string }[] }>(cred, "/domains?per_page=200", fetchImpl);
    if (!name) return listed("domains", domains.map((d) => d.name));
    const zone = zoneFor(name, domains, (d) => d.name);
    if (!zone) throw new ProviderError("digitalocean", 404, missing("DigitalOcean", "domain", name, domains.map((d) => d.name)));
    const { domain_records = [] } = await doGet<{ domain_records?: { type: string; name: string; data?: string; ttl?: number; priority?: number | null }[] }>(cred, `/domains/${enc(zone.name)}/records?per_page=200`, fetchImpl);
    return { domain: zone.name, ...listed("records", domain_records.map((r) => ({ type: r.type, name: r.name, value: clipText(r.data, 200), ttl: r.ttl ?? null, ...(r.priority ? { priority: r.priority } : {}) }))) };
  }
  if (what === "servers") {
    type Droplet = { name: string; status?: string; size_slug?: string; region?: { slug?: string }; image?: { distribution?: string; name?: string }; networks?: { v4?: { ip_address?: string; type?: string }[] } };
    const { droplets = [] } = await doGet<{ droplets?: Droplet[] }>(cred, "/droplets?per_page=200", fetchImpl);
    const rows = name ? droplets.filter((d) => isSame(name, d.name)) : droplets;
    if (name && rows.length === 0) throw new ProviderError("digitalocean", 404, missing("DigitalOcean", "server", name, droplets.map((d) => d.name)));
    return listed("servers", rows.map((d) => ({ name: d.name, status: d.status ?? null, region: d.region?.slug ?? null, size: d.size_slug ?? null, system: [d.image?.distribution, d.image?.name].filter(Boolean).join(" ") || null, publicIp: d.networks?.v4?.find((n) => n.type === "public")?.ip_address ?? null })));
  }
  const { apps = [] } = await doGet<{ apps?: DoApp[] | null }>(cred, "/apps?per_page=100", fetchImpl).then((d) => ({ apps: d.apps ?? [] }));
  const domainsOf = (a: DoApp) => (a.spec?.domains ?? []).flatMap((d) => (d.domain ? [d.domain] : []));
  const source = (a: DoApp) => [...(a.spec?.services ?? []), ...(a.spec?.static_sites ?? [])].map((c) => c.github ?? c.gitlab).find(Boolean);
  if (!name) {
    return listed("apps", apps.map((a) => ({ name: a.spec?.name ?? a.id, url: a.live_url ?? null, domains: domainsOf(a), repo: source(a)?.repo ?? null, branch: source(a)?.branch ?? null, status: a.active_deployment?.phase ?? null })));
  }
  const app = apps.find((a) => isSame(name, a.spec?.name, a.id, a.live_url, ...domainsOf(a)));
  if (!app) throw new ProviderError("digitalocean", 404, missing("DigitalOcean", "app", name, apps.map((a) => a.spec?.name ?? a.id)));
  type Deployment = { phase?: string; cause?: string; created_at?: string; updated_at?: string; progress?: { summary_steps?: Step[]; steps?: Step[] } };
  type Step = { name?: string; status?: string; reason?: { code?: string; message?: string }; steps?: Step[] };
  const { deployments = [] } = await doGet<{ deployments?: Deployment[] }>(cred, `/apps/${enc(app.id)}/deployments?per_page=10`, fetchImpl);
  const failed = (steps: Step[] = []): { step: string | null; reason: string | null }[] =>
    steps.flatMap((s) => (s.status !== "ERROR" ? [] : s.steps?.some((c) => c.status === "ERROR") ? failed(s.steps) : [{ step: s.name ?? null, reason: clipText(s.reason?.message ?? s.reason?.code, 400) }]));
  return {
    app: app.spec?.name ?? app.id,
    url: app.live_url ?? null,
    domains: domainsOf(app),
    recentDeploys: deployments.map((d) => ({ status: d.phase ?? null, cause: clipText(d.cause, 160), createdAt: d.created_at ?? null, finishedAt: d.updated_at ?? null, ...(d.phase === "ERROR" ? { failedSteps: failed(d.progress?.steps).slice(0, 5) } : {}) })),
  };
}

// ---------- Railway ----------

async function railway<T>(cred: Credential, query: string, variables: Record<string, unknown>, fetchImpl?: FetchLike): Promise<T> {
  const answer = await serviceJson<{ data?: T | null; errors?: { message?: string }[] }>("railway", "https://backboard.railway.com/graphql/v2", {
    method: "POST",
    headers: { ...bearer(cred), "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
    secrets: [cred.token],
    fetchImpl,
  });
  // GraphQL answers 200 for a refused token too.
  if (answer.errors?.length || !answer.data) {
    const denied = answer.errors?.some((e) => /not authorized|unauthorized/i.test(e.message ?? ""));
    throw new ProviderError("railway", denied ? 403 : 502, denied ? "Railway refused the token. Use an account or workspace token, not a project token." : "Railway could not answer that right now.");
  }
  return answer.data;
}

type Edges<T> = { edges?: { node: T }[] };
const nodes = <T>(c?: Edges<T>): T[] => (c?.edges ?? []).map((e) => e.node);
type Named = { id: string; name: string };

const railwayProjects = async (cred: Credential, fetchImpl?: FetchLike) =>
  nodes((await railway<{ projects: Edges<Named> }>(cred, "query { projects(first: 100) { edges { node { id name } } } }", {}, fetchImpl)).projects);

async function readRailway(cred: Credential, { name, fetchImpl }: Read): Promise<unknown> {
  const projects = await railwayProjects(cred, fetchImpl);
  if (!name) return listed("projects", projects.map((p) => p.name));
  const project = projects.find((p) => isSame(name, p.name, p.id));
  if (!project) throw new ProviderError("railway", 404, missing("Railway", "project", name, projects.map((p) => p.name)));
  type Deployment = { id: string; status: string; createdAt?: string; url?: string | null; staticUrl?: string | null; serviceId?: string | null; environmentId?: string | null };
  const data = await railway<{ project: { services: Edges<Named>; environments: Edges<Named> }; deployments: Edges<Deployment> }>(
    cred,
    "query ($id: String!) { project(id: $id) { services { edges { node { id name } } } environments { edges { node { id name } } } } deployments(first: 12, input: { projectId: $id }) { edges { node { id status createdAt url staticUrl serviceId environmentId } } } }",
    { id: project.id },
    fetchImpl,
  );
  const nameOf = (list: Named[], id?: string | null) => list.find((x) => x.id === id)?.name ?? null;
  const services = nodes(data.project.services);
  const environments = nodes(data.project.environments);
  const deploys = nodes(data.deployments);
  const failed = deploys.find((d) => d.status === "FAILED");
  let buildLog: string | null = null;
  if (failed && failed === deploys.find((d) => d.serviceId === failed.serviceId)) {
    const logs = await railway<{ buildLogs: { message?: string }[] }>(cred, "query ($id: String!) { buildLogs(deploymentId: $id, limit: 60) { message } }", { id: failed.id }, fetchImpl).catch(() => null);
    buildLog = logs ? logTail(logs.buildLogs.map((l) => l.message ?? "").join("\n")) || null : null;
  }
  return {
    project: project.name,
    services: services.map((s) => s.name),
    environments: environments.map((e) => e.name),
    recentDeploys: deploys.map((d) => ({ service: nameOf(services, d.serviceId), environment: nameOf(environments, d.environmentId), status: d.status, url: d.staticUrl ?? d.url ?? null, createdAt: d.createdAt ?? null })),
    ...(buildLog ? { lastFailure: { service: nameOf(services, failed?.serviceId), endOfBuildLog: buildLog } } : {}),
  };
}

// ---------- Fly.io ----------

const flyGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("fly", `https://api.machines.dev/v1${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });

const flyApps = async (cred: Credential, fetchImpl?: FetchLike) =>
  (await flyGet<{ apps?: { name: string; machine_count?: number }[] }>(cred, `/apps?org_slug=${enc(cred.user ?? "personal")}`, fetchImpl)).apps ?? [];

async function readFly(cred: Credential, { name, fetchImpl }: Read): Promise<unknown> {
  const apps = await flyApps(cred, fetchImpl);
  if (!name) return listed("apps", apps.map((a) => ({ name: a.name, url: `https://${a.name}.fly.dev`, machines: a.machine_count ?? null })));
  const app = apps.find((a) => isSame(name, a.name, `${a.name}.fly.dev`));
  if (!app) throw new ProviderError("fly", 404, missing("Fly.io", "app", name, apps.map((a) => a.name)));
  type Machine = { name?: string; state?: string; region?: string; image_ref?: { repository?: string; tag?: string }; updated_at?: string; checks?: { name?: string; status?: string; output?: string }[] };
  const machines = await flyGet<Machine[]>(cred, `/apps/${enc(app.name)}/machines`, fetchImpl);
  return {
    app: app.name,
    url: `https://${app.name}.fly.dev`,
    ...listed("machines", machines.map((m) => ({ name: m.name ?? null, state: m.state ?? null, region: m.region ?? null, version: m.image_ref?.tag ?? null, updatedAt: m.updated_at ?? null, checks: (m.checks ?? []).map((c) => ({ name: c.name ?? null, status: c.status ?? null, ...(c.status !== "passing" ? { output: clipText(c.output, 300) } : {}) })) }))),
  };
}

// ---------- Heroku ----------

const herokuGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike, range?: string) =>
  serviceJson<T>("heroku", `https://api.heroku.com${path}`, {
    headers: { ...bearer(cred), accept: "application/vnd.heroku+json; version=3", ...(range ? { range } : {}) },
    secrets: [cred.token],
    fetchImpl,
  });

type HerokuApp = { name: string; web_url?: string | null; region?: { name?: string }; stack?: { name?: string }; maintenance?: boolean; released_at?: string | null };

async function readHeroku(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  const apps = await herokuGet<HerokuApp[]>(cred, "/apps", fetchImpl);
  if (!name) return listed("apps", apps.map((a) => ({ name: a.name, url: a.web_url ?? null, region: a.region?.name ?? null, stack: a.stack?.name ?? null, maintenance: a.maintenance ?? false, lastRelease: a.released_at ?? null })));
  const domainsOf = (app: string) => herokuGet<{ hostname: string; kind?: string; cname?: string | null; status?: string; acm_status?: string | null; acm_status_reason?: string | null }[]>(cred, `/apps/${enc(app)}/domains`, fetchImpl);
  const app = apps.find((a) => isSame(name, a.name, a.web_url));
  if (!app) throw new ProviderError("heroku", 404, missing("Heroku", "app", name, apps.map((a) => a.name)));
  if (what === "domains") {
    return { app: app.name, ...listed("domains", (await domainsOf(app.name)).map((d) => ({ domain: d.hostname, kind: d.kind ?? null, pointTo: d.cname ?? null, status: d.status ?? null, certificate: d.acm_status ?? null, certificateProblem: d.acm_status_reason ?? null }))) };
  }
  const [releases, builds, dynos] = await Promise.all([
    herokuGet<{ version?: number; status?: string; description?: string; created_at?: string; current?: boolean }[]>(cred, `/apps/${enc(app.name)}/releases`, fetchImpl, "version ..; order=desc,max=10"),
    herokuGet<{ status?: string; created_at?: string; source_blob?: { version?: string | null } }[]>(cred, `/apps/${enc(app.name)}/builds`, fetchImpl).catch(() => []),
    herokuGet<{ name?: string; state?: string; size?: string }[]>(cred, `/apps/${enc(app.name)}/dynos`, fetchImpl).catch(() => []),
  ]);
  return {
    app: app.name,
    url: app.web_url ?? null,
    maintenance: app.maintenance ?? false,
    dynos: dynos.slice(0, 20).map((d) => ({ name: d.name ?? null, state: d.state ?? null, size: d.size ?? null })),
    recentReleases: releases.slice(0, 10).map((r) => ({ version: r.version ?? null, status: r.status ?? null, what: clipText(r.description, 160), current: r.current ?? false, createdAt: r.created_at ?? null })),
    recentBuilds: [...builds].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "")).slice(0, 10).map((b) => ({ status: b.status ?? null, commit: b.source_blob?.version?.slice(0, 12) ?? null, createdAt: b.created_at ?? null })),
  };
}

// ---------- Bunny.net ----------

const bunnyList = async <T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<{ rows: T[]; more: boolean }> => {
  const data = await serviceJson<T[] | { Items?: T[]; HasMoreItems?: boolean }>("bunny", `https://api.bunny.net${path}?page=1&perPage=100`, { headers: { accesskey: cred.token }, secrets: [cred.token], fetchImpl });
  return Array.isArray(data) ? { rows: data, more: false } : { rows: data.Items ?? [], more: data.HasMoreItems ?? false };
};

type PullZone = { Name: string; OriginUrl?: string; Enabled?: boolean; Suspended?: boolean; CacheControlMaxAgeOverride?: number; Hostnames?: { Value?: string; ForceSSL?: boolean; HasCertificate?: boolean; IsSystemHostname?: boolean }[] };
type BunnyZone = { Id: number; Domain: string; NameserversDetected?: boolean; Records?: { Type?: number; Name?: string; Value?: string; Ttl?: number; Priority?: number }[] };
const BUNNY_TYPES = ["A", "AAAA", "CNAME", "TXT", "MX", "Redirect", "Flatten", "PullZone", "SRV", "CAA", "PTR", "Script", "NS"];

async function readBunny(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "dns") {
    const { rows, more } = await bunnyList<BunnyZone>(cred, "/dnszone", fetchImpl);
    if (!name) return listed("domains", rows.map((z) => ({ domain: z.Domain, nameserversActive: z.NameserversDetected ?? null })), more);
    const zone = zoneFor(name, rows, (z) => z.Domain);
    if (!zone) throw new ProviderError("bunny", 404, missing("Bunny.net", "domain", name, rows.map((z) => z.Domain)));
    return { domain: zone.Domain, nameserversActive: zone.NameserversDetected ?? null, ...listed("records", (zone.Records ?? []).map((r) => ({ type: BUNNY_TYPES[r.Type ?? -1] ?? "other", name: r.Name || "@", value: clipText(r.Value, 200), ttl: r.Ttl ?? null }))) };
  }
  const { rows, more } = await bunnyList<PullZone>(cred, "/pullzone", fetchImpl);
  const view = (z: PullZone) => ({
    name: z.Name,
    origin: z.OriginUrl ? hostOf(z.OriginUrl) : null,
    enabled: z.Enabled ?? null,
    suspended: z.Suspended ?? false,
    cacheSecondsOverride: z.CacheControlMaxAgeOverride ?? null,
    hostnames: (z.Hostnames ?? []).map((h) => ({ host: h.Value ?? null, forceHttps: h.ForceSSL ?? false, certificate: h.HasCertificate ?? false })),
  });
  if (!name) return listed("pullZones", rows.map(view), more);
  const zone = rows.find((z) => isSame(name, z.Name, ...(z.Hostnames ?? []).map((h) => h.Value)));
  if (!zone) throw new ProviderError("bunny", 404, missing("Bunny.net", "pull zone", name, rows.map((z) => z.Name)));
  return { pullZone: view(zone) };
}

// ---------- Fastly ----------

const fastlyGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("fastly", `https://api.fastly.com${path}`, { headers: { "fastly-key": cred.token }, secrets: [cred.token], fetchImpl });

type FastlyService = { id: string; name: string; type?: string };
const fastlyServices = (cred: Credential, fetchImpl?: FetchLike) => fastlyGet<FastlyService[]>(cred, "/service?page=1&per_page=100&sort=name", fetchImpl);

async function readFastly(cred: Credential, { name, fetchImpl }: Read): Promise<unknown> {
  const services = await fastlyServices(cred, fetchImpl);
  if (!name) return listed("services", services.map((s) => ({ name: s.name, type: s.type ?? null })));
  type Version = { number?: number; updated_at?: string; comment?: string; domains?: { name: string }[]; backends?: { name?: string; address?: string; port?: number; use_ssl?: boolean; override_host?: string | null }[]; settings?: Record<string, unknown> };
  const details = (id: string) => fastlyGet<{ name: string; active_version?: Version | null }>(cred, `/service/${enc(id)}/details`, fetchImpl);
  let service = services.find((s) => isSame(name, s.name, s.id));
  let info = service ? await details(service.id) : null;
  // A domain is not in the list: look inside a few services for it.
  if (!service && name.includes(".")) {
    for (const s of services.slice(0, 10)) {
      const d = await details(s.id);
      if (d.active_version?.domains?.some((x) => isSame(name, x.name))) {
        service = s;
        info = d;
        break;
      }
    }
  }
  if (!service || !info) throw new ProviderError("fastly", 404, missing("Fastly", "service", name, services.map((s) => s.name)));
  const v = info.active_version;
  if (!v) return { service: service.name, note: "This service has no active version, so it is not serving traffic." };
  return {
    service: service.name,
    activeVersion: v.number ?? null,
    changedAt: v.updated_at ?? null,
    changeNote: clipText(v.comment, 200) || null,
    domains: (v.domains ?? []).map((d) => d.name).slice(0, 50),
    origins: (v.backends ?? []).slice(0, 20).map((b) => ({ name: b.name ?? null, address: b.address ?? null, port: b.port ?? null, https: b.use_ssl ?? false, overrideHost: b.override_host ?? null })),
    defaultCacheSeconds: v.settings?.["general.default_ttl"] ?? null,
  };
}

// ---------- WooCommerce ----------

function wooGet<T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<T> {
  const site = normalizeWordPressSite(cred.site ?? "", "woocommerce");
  // The plain /wp-json/ path: WooCommerce does not check its own keys on ?rest_route=.
  return serviceJson<T>("woocommerce", `${site}/wp-json/wc/v3${path}`, {
    headers: { authorization: `Basic ${Buffer.from(`${cred.user ?? ""}:${cred.token}`, "utf8").toString("base64")}` },
    secrets: [cred.token, cred.user ?? ""],
    hosted: true,
    fetchImpl,
  });
}

async function readWoo(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "products") {
    type Product = { name: string; permalink?: string; status?: string; price?: string; regular_price?: string; sale_price?: string; on_sale?: boolean; stock_status?: string; catalog_visibility?: string };
    const fields = "name,permalink,status,price,regular_price,sale_price,on_sale,stock_status,catalog_visibility";
    const rows = await wooGet<Product[]>(cred, `/products?per_page=50&orderby=modified&_fields=${enc(fields)}${name ? `&search=${enc(name)}` : ""}`, fetchImpl);
    return { store: cred.site, ...listed("products", rows.map((p) => ({ name: p.name, url: p.permalink ?? null, status: p.status ?? null, price: p.price || null, regularPrice: p.regular_price || null, salePrice: p.sale_price || null, onSale: p.on_sale ?? false, stock: p.stock_status ?? null, visibility: p.catalog_visibility ?? null })), rows.length === 50) };
  }
  type Status = {
    environment?: { home_url?: string; version?: string; wp_version?: string; php_version?: string; wp_debug_mode?: boolean };
    settings?: { currency?: string; force_ssl?: boolean; coming_soon?: boolean | string };
    pages?: { page_name?: string; page_set?: boolean; page_exists?: boolean; page_visible?: boolean; shortcode_present?: boolean; block_present?: boolean }[];
    active_plugins?: { name?: string; version?: string; version_latest?: string }[];
    theme?: { name?: string; version?: string; version_latest?: string; has_outdated_templates?: boolean };
  };
  const s = await wooGet<Status>(cred, "/system_status?_fields=environment,settings,pages,active_plugins,theme", fetchImpl);
  return {
    store: s.environment?.home_url ?? cred.site,
    woocommerceVersion: s.environment?.version ?? null,
    wordpressVersion: s.environment?.wp_version ?? null,
    phpVersion: s.environment?.php_version ?? null,
    debugModeOn: s.environment?.wp_debug_mode ?? null,
    currency: s.settings?.currency ?? null,
    pages: (s.pages ?? []).map((p) => ({ page: p.page_name ?? null, set: p.page_set ?? null, exists: p.page_exists ?? null, visible: p.page_visible ?? null })),
    theme: s.theme ? { name: s.theme.name ?? null, version: s.theme.version ?? null, latest: s.theme.version_latest ?? null, outdatedTemplates: s.theme.has_outdated_templates ?? null } : null,
    plugins: (s.active_plugins ?? []).slice(0, 80).map((p) => ({ name: p.name ?? null, version: p.version ?? null, latest: p.version_latest ?? null })),
  };
}

// ---------- Wix ----------

function wixCall<T>(cred: Credential, path: string, fetchImpl?: FetchLike, body?: unknown): Promise<T> {
  return serviceJson<T>("wix", `https://www.wixapis.com${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: cred.token, "wix-site-id": cred.user ?? "", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    secrets: [cred.token],
    fetchImpl,
  });
}

type WixUrl = { base?: string; path?: string; url?: string; relativePath?: string };
type WixSeo = { tags?: { type?: string; children?: string; props?: Record<string, unknown> }[] };
const wixUrl = (u?: WixUrl) => u?.url ?? (u?.base ? `${u.base.replace(/\/$/, "")}/${(u.path ?? "").replace(/^\//, "")}` : u?.relativePath ?? null);
const wixSeo = (s?: WixSeo) => ({
  seoTitle: clipText(s?.tags?.find((t) => t.type === "title")?.children, 200),
  seoDescription: clipText(String(s?.tags?.find((t) => t.type === "meta" && t.props?.name === "description")?.props?.content ?? "") || null, 300),
});
type WixProperties = { siteDisplayName?: string; businessName?: string; locale?: { languageCode?: string; country?: string }; language?: string; timeZone?: string; paymentCurrency?: string; description?: string; multilingual?: { supportedLanguages?: { languageCode?: string }[] } };
const wixProperties = async (cred: Credential, fetchImpl?: FetchLike) => (await wixCall<{ properties?: WixProperties }>(cred, "/site-properties/v4/properties", fetchImpl)).properties ?? {};

async function readWix(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "site") {
    const p = await wixProperties(cred, fetchImpl);
    return { name: p.siteDisplayName ?? p.businessName ?? null, description: clipText(p.description, 300), language: p.language ?? p.locale?.languageCode ?? null, timeZone: p.timeZone ?? null, currency: p.paymentCurrency ?? null, languages: (p.multilingual?.supportedLanguages ?? []).map((l) => l.languageCode) };
  }
  const match = (n?: string) => !name || (n ?? "").toLowerCase().includes(name.trim().toLowerCase());
  if (what === "posts") {
    const { posts = [] } = await wixCall<{ posts?: { title?: string; url?: WixUrl; firstPublishedDate?: string; lastPublishedDate?: string; seoData?: WixSeo }[] }>(cred, "/blog/v3/posts?paging.limit=100&fieldsets=URL&fieldsets=SEO", fetchImpl);
    return listed("posts", posts.filter((p) => match(p.title)).map((p) => ({ title: p.title ?? null, url: wixUrl(p.url), publishedAt: p.firstPublishedDate ?? null, updatedAt: p.lastPublishedDate ?? null, ...wixSeo(p.seoData) })), posts.length === 100);
  }
  type V3 = { name?: string; url?: WixUrl; slug?: string; visible?: boolean; seoData?: WixSeo; inventory?: { availabilityStatus?: string }; actualPriceRange?: { minValue?: { amount?: string }; maxValue?: { amount?: string } } };
  type V1 = { name?: string; slug?: string; visible?: boolean; productPageUrl?: WixUrl; price?: { formatted?: { price?: string; discountedPrice?: string } }; stock?: { inventoryStatus?: string }; seoData?: WixSeo };
  try {
    const { products = [] } = await wixCall<{ products?: V3[] }>(cred, "/stores/v3/products/query", fetchImpl, { fields: ["URL"], query: { cursorPaging: { limit: 100 } } });
    return listed("products", products.filter((p) => match(p.name)).map((p) => ({ name: p.name ?? null, url: wixUrl(p.url) ?? p.slug ?? null, visible: p.visible ?? null, price: p.actualPriceRange?.minValue?.amount ?? null, highestPrice: p.actualPriceRange?.maxValue?.amount ?? null, stock: p.inventory?.availabilityStatus ?? null, ...wixSeo(p.seoData) })), products.length === 100);
  } catch (err) {
    // Stores that Wix has not moved to its new catalog only answer on the older route.
    if (!(err instanceof ProviderError) || refused(err) || err.status === 0 || err.status === 429 || err.status >= 500) throw err;
    const { products = [] } = await wixCall<{ products?: V1[] }>(cred, "/stores-reader/v1/products/query", fetchImpl, { query: { paging: { limit: 100 } } });
    return listed("products", products.filter((p) => match(p.name)).map((p) => ({ name: p.name ?? null, url: wixUrl(p.productPageUrl) ?? p.slug ?? null, visible: p.visible ?? null, price: p.price?.formatted?.discountedPrice ?? p.price?.formatted?.price ?? null, stock: p.stock?.inventoryStatus ?? null, ...wixSeo(p.seoData) })), products.length === 100);
  }
}

// ---------- Squarespace ----------

const sqGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("squarespace", `https://api.squarespace.com${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });

type SqSite = { title?: string; url?: string; siteId?: string; currency?: string; language?: string; timeZone?: string };
const sqSite = (cred: Credential, fetchImpl?: FetchLike) => sqGet<SqSite>(cred, "/1.0/authorization/website", fetchImpl);

async function readSquarespace(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "site") {
    const [site, pages] = await Promise.all([
      sqSite(cred, fetchImpl),
      sqGet<{ storePages?: { title?: string; isEnabled?: boolean }[] }>(cred, "/1.0/commerce/store_pages", fetchImpl).catch(() => null),
    ]);
    return { title: site.title ?? null, url: site.url ?? null, language: site.language ?? null, timeZone: site.timeZone ?? null, currency: site.currency ?? null, storePages: pages?.storePages?.map((p) => ({ title: p.title ?? null, enabled: p.isEnabled ?? null })) ?? null };
  }
  type Product = { name?: string; url?: string; urlSlug?: string; isVisible?: boolean; type?: string; seoOptions?: { title?: string; description?: string } | null; variants?: { pricing?: { basePrice?: { value?: string; currency?: string }; onSale?: boolean; salePrice?: { value?: string } } }[] };
  const { products = [], pagination } = await sqGet<{ products?: Product[]; pagination?: { hasNextPage?: boolean } }>(cred, "/v2/commerce/products", fetchImpl);
  const rows = name ? products.filter((p) => (p.name ?? "").toLowerCase().includes(name.trim().toLowerCase())) : products;
  return listed("products", rows.map((p) => {
    const price = p.variants?.[0]?.pricing;
    return { name: p.name ?? null, url: p.url ?? p.urlSlug ?? null, visible: p.isVisible ?? null, price: price?.basePrice?.value ? `${price.basePrice.value} ${price.basePrice.currency ?? ""}`.trim() : null, salePrice: price?.onSale ? (price.salePrice?.value ?? null) : null, seoTitle: p.seoOptions?.title ?? null, seoDescription: clipText(p.seoOptions?.description, 300) };
  }), pagination?.hasNextPage ?? false);
}

// ---------- Ghost ----------

async function ghostGet<T>(cred: Credential, path: string, query: Record<string, string>, fetchImpl?: FetchLike): Promise<T> {
  const site = normalizeWordPressSite(cred.site ?? "", "ghost");
  const params = new URLSearchParams({ ...query, key: cred.token });
  return serviceJson<T>("ghost", `${site}/ghost/api/content/${path}/?${params.toString()}`, { headers: { "accept-version": "v5.0" }, secrets: [cred.token], hosted: true, fetchImpl });
}

type GhostSettings = { title?: string; description?: string; url?: string; lang?: string; timezone?: string; meta_title?: string | null; meta_description?: string | null; codeinjection_head?: string | null; codeinjection_foot?: string | null };
const ghostSettings = async (cred: Credential, fetchImpl?: FetchLike) => (await ghostGet<{ settings?: GhostSettings }>(cred, "settings", {}, fetchImpl)).settings ?? {};

async function readGhost(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "site") {
    const s = await ghostSettings(cred, fetchImpl);
    return { title: s.title ?? null, url: s.url ?? null, description: clipText(s.description, 300), language: s.lang ?? null, timeZone: s.timezone ?? null, seoTitle: s.meta_title ?? null, seoDescription: s.meta_description ?? null, headCode: clipText(s.codeinjection_head, 3_000), footerCode: clipText(s.codeinjection_foot, 1_500) };
  }
  type Post = { title?: string; url?: string; published_at?: string; updated_at?: string; meta_title?: string | null; meta_description?: string | null; canonical_url?: string | null };
  const kind = what === "pages" ? "pages" : "posts";
  const data = await ghostGet<Partial<Record<"posts" | "pages", Post[]>> & { meta?: { pagination?: { total?: number } } }>(cred, kind, { limit: "100", order: "updated_at desc", fields: "title,url,published_at,updated_at,meta_title,meta_description,canonical_url" }, fetchImpl);
  const rows = (data[kind] ?? []).filter((p) => !name || (p.title ?? "").toLowerCase().includes(name.trim().toLowerCase()) || isSame(name, p.url));
  return { published: data.meta?.pagination?.total ?? null, ...listed(kind, rows.map((p) => ({ title: p.title ?? null, url: p.url ?? null, publishedAt: p.published_at ?? null, updatedAt: p.updated_at ?? null, seoTitle: p.meta_title ?? null, seoDescription: clipText(p.meta_description, 300), canonical: p.canonical_url ?? null }))) };
}

// ---------- HubSpot ----------

const hubGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("hubspot", `https://api.hubapi.com${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });

type HubPage = { name?: string; htmlTitle?: string; metaDescription?: string; url?: string; currentState?: string; linkRelCanonicalUrl?: string | null; publishDate?: string; updated?: string; updatedAt?: string };
const HUB_VERSION = "2026-09";
const hubDomains = async (cred: Credential, fetchImpl?: FetchLike) =>
  (await hubGet<{ results?: { domain?: string; isResolving?: boolean; isSslEnabled?: boolean; isSslOnly?: boolean; isUsedForSitePage?: boolean; isUsedForBlogPost?: boolean; isUsedForLandingPage?: boolean }[] }>(cred, `/cms/domains/${HUB_VERSION}?limit=100`, fetchImpl)).results ?? [];
const hubPages = async (cred: Credential, path: string, limit: number, fetchImpl?: FetchLike) => {
  const data = await hubGet<{ total?: number; results?: HubPage[]; paging?: { next?: unknown } }>(cred, `/cms/${path}?limit=${limit}&sort=-updatedAt`, fetchImpl);
  return { rows: data.results ?? [], more: Boolean(data.paging?.next) };
};

async function readHubspot(cred: Credential, { what, name, fetchImpl }: Read): Promise<unknown> {
  if (what === "domains") {
    return listed("domains", (await hubDomains(cred, fetchImpl)).map((d) => ({ domain: d.domain ?? null, working: d.isResolving ?? null, https: d.isSslEnabled ?? null, httpsOnly: d.isSslOnly ?? null, usedFor: [d.isUsedForSitePage && "website pages", d.isUsedForLandingPage && "landing pages", d.isUsedForBlogPost && "blog"].filter(Boolean) })));
  }
  const paths = what === "posts" ? [`blogs/${HUB_VERSION}/posts`] : [`pages/${HUB_VERSION}/site-pages`, `pages/${HUB_VERSION}/landing-pages`];
  const lists = await Promise.all(paths.map((p) => hubPages(cred, p, 50, fetchImpl)));
  const view = (kind: string) => (p: HubPage) => ({ name: p.name ?? null, kind, url: p.url ?? null, state: p.currentState ?? null, seoTitle: p.htmlTitle ?? null, seoDescription: clipText(p.metaDescription, 300), canonical: p.linkRelCanonicalUrl || null, updatedAt: p.updated ?? p.updatedAt ?? null });
  const rows = lists.flatMap((l, i) => l.rows.map(view(what === "posts" ? "blog post" : i === 0 ? "website page" : "landing page")));
  const kept = name ? rows.filter((r) => isSame(name, r.url) || [r.name, r.seoTitle].some((t) => (t ?? "").toLowerCase().includes(name.trim().toLowerCase()))) : rows;
  return listed(what === "posts" ? "posts" : "pages", kept, lists.some((l) => l.more));
}

// ---------- Builds: GitHub Actions and GitLab CI/CD ----------

const GITHUB_REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const GITLAB_REPO = /^[A-Za-z0-9_.-]{1,100}(\/[A-Za-z0-9_.-]{1,100}){1,9}$/;
const dotted = (repo: string) => repo.split("/").some((s) => /^\.+$/.test(s));

async function githubActions(ctx: ToolCtx, repo?: string): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "github");
  if (!cred) return notConnected("github");
  if (!repo || !GITHUB_REPO.test(repo) || dotted(repo)) return fail("Give the repository as owner/name.");
  const get = <T>(path: string) => providerFetch<T>("github", cred.token, `/repos/${repo}${path}`, { fetchImpl: ctx.fetchImpl });
  type Run = { id: number; name?: string; display_title?: string; head_branch?: string; head_sha?: string; event?: string; status?: string; conclusion?: string | null; created_at?: string; updated_at?: string; html_url?: string };
  let runs: Run[];
  try {
    runs = (await get<{ workflow_runs?: Run[] }>("/actions/runs?per_page=15")).workflow_runs ?? [];
  } catch (err) {
    if (refused(err)) return fail("GitHub: the connected token can't read GitHub Actions. Add the Actions > Read permission to the token (GitHub > Settings > Developer settings > Fine-grained tokens), or reconnect GitHub with a token that has it.");
    throw err;
  }
  const bad = runs.find((r) => r.conclusion === "failure" || r.conclusion === "timed_out" || r.conclusion === "startup_failure");
  let failure: unknown = null;
  if (bad) {
    type Job = { id: number; name?: string; conclusion?: string | null; steps?: { name?: string; conclusion?: string | null }[] };
    const jobs = (await get<{ jobs?: Job[] }>(`/actions/runs/${bad.id}/jobs?per_page=50`).catch(() => null))?.jobs ?? [];
    const failed = jobs.filter((j) => j.conclusion === "failure" || j.conclusion === "timed_out").slice(0, 3);
    failure = {
      workflow: bad.name ?? null,
      branch: bad.head_branch ?? null,
      url: bad.html_url ?? null,
      jobs: await Promise.all(
        failed.map(async (j) => {
          // The errors a workflow marks. Needs one more permission, so it is fine without.
          const notes = await get<{ annotation_level?: string; path?: string; start_line?: number; message?: string }[]>(`/check-runs/${j.id}/annotations?per_page=10`).catch(() => []);
          return { job: j.name ?? null, failedSteps: (j.steps ?? []).filter((s) => s.conclusion === "failure").map((s) => s.name ?? null), errors: notes.filter((n) => n.annotation_level === "failure").map((n) => ({ file: n.path ?? null, line: n.start_line ?? null, message: clipText(n.message, 400) })) };
        }),
      ),
    };
  }
  return ok({
    repo,
    recentRuns: runs.map((r) => ({ workflow: r.name ?? null, title: clipText(r.display_title, 120), branch: r.head_branch ?? null, sha: r.head_sha?.slice(0, 7) ?? null, trigger: r.event ?? null, status: r.status ?? null, result: r.conclusion ?? null, startedAt: r.created_at ?? null, url: r.html_url ?? null })),
    ...(failure ? { latestFailure: failure } : {}),
  });
}

async function gitlabCi(ctx: ToolCtx, repo?: string): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "gitlab");
  if (!cred) return notConnected("gitlab");
  if (!repo || !GITLAB_REPO.test(repo) || dotted(repo)) return fail("Give the project as group/name.");
  const base = `/projects/${enc(repo)}`;
  const get = <T>(path: string) => providerFetch<T>("gitlab", cred.token, `${base}${path}`, { fetchImpl: ctx.fetchImpl });
  type Pipeline = { id: number; status?: string; ref?: string; sha?: string; source?: string; created_at?: string; web_url?: string };
  const pipelines = await get<Pipeline[]>("/pipelines?per_page=15");
  const bad = pipelines.find((p) => p.status === "failed");
  let failure: unknown = null;
  if (bad) {
    type Job = { id: number; name?: string; stage?: string; failure_reason?: string; allow_failure?: boolean };
    const jobs = ((await get<Job[]>(`/pipelines/${bad.id}/jobs?scope[]=failed&per_page=20`).catch(() => null)) ?? []).filter((j) => !j.allow_failure);
    const first = jobs[0];
    const log = first
      ? await serviceText("gitlab", `https://gitlab.com/api/v4${base}/jobs/${first.id}/trace`, { headers: { ...bearer(cred), accept: "text/plain" }, secrets: [cred.token], fetchImpl: ctx.fetchImpl }).catch(() => "")
      : "";
    failure = { branch: bad.ref ?? null, url: bad.web_url ?? null, failedJobs: jobs.slice(0, 10).map((j) => ({ job: j.name ?? null, stage: j.stage ?? null, reason: j.failure_reason ?? null })), endOfFirstJobLog: log ? logTail(log) : null };
  }
  return ok({
    repo,
    recentPipelines: pipelines.map((p) => ({ status: p.status ?? null, branch: p.ref ?? null, sha: p.sha?.slice(0, 7) ?? null, trigger: p.source ?? null, startedAt: p.created_at ?? null, url: p.web_url ?? null })),
    ...(failure ? { latestFailure: failure } : {}),
  });
}

// ---------- Checking a key ----------

const PRINTABLE = /^[\x21-\x7e]+( [\x21-\x7e]+)*$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Checks a key with its service before it is stored. Throws ProviderError with what to fix. */
export async function verifyMore(provider: MoreProvider, input: Credential, fetchImpl?: FetchLike): Promise<VerifiedCredential> {
  // Google's key is a whole file, so it is taken apart before the checks for one-line keys.
  if (provider === "googlecloud") return CLOUD_VERIFY.googlecloud(googleKey(input.token), input, fetchImpl);
  const token = input.token.trim();
  const user = input.user?.trim() || undefined;
  const bad = (message: string) => new ProviderError(provider, 400, message);
  if (!PRINTABLE.test(token)) throw bad("That does not look like a complete key. Copy it again, in one piece.");
  if (user && !PRINTABLE.test(user)) throw bad("Check the fields for spaces or special characters.");
  const cred: Credential = { token, ...(user ? { user } : {}) };
  switch (provider) {
    case "aws": {
      if (!user || !/^[A-Z0-9]{16,128}$/.test(user)) throw bad("The access key ID is 20 capital letters and numbers, starting with AKIA.");
      if (user.startsWith("ASIA")) throw bad("That is a temporary key, which stops working within hours. Create an access key for an IAM user instead: it starts with AKIA.");
      cred.site = awsRegion({ token, site: input.site?.trim() || undefined });
      const url = `https://sts.${cred.site}.amazonaws.com/?Action=GetCallerIdentity&Version=2011-06-15`;
      const who = parseXml(await awsGet(cred, "sts", url, cred.site, fetchImpl));
      const result = all(who, "GetCallerIdentityResponse", "GetCallerIdentityResult")[0];
      const arn = textAt(result, "Arn") ?? "";
      if (/:root$/.test(arn)) throw bad("That key belongs to the root account, which can change everything. Create a read-only user for Kavo and use its key.");
      const name = arn.split("/").pop();
      return { accountLabel: `Account ${textAt(result, "Account") ?? "connected"}${name ? ` (${name})` : ""}, ${cred.site}`, credential: cred };
    }
    case "digitalocean": {
      const accountLabel = await firstAllowed([
        async () => {
          const { account } = await doGet<{ account?: { email?: string; team?: { name?: string } } }>(cred, "/account", fetchImpl);
          return account?.team?.name ?? account?.email ?? "DigitalOcean account";
        },
        async () => countLabel(((await doGet<{ apps?: unknown[] | null }>(cred, "/apps?per_page=100", fetchImpl)).apps ?? []).length, "app", "apps"),
        async () => countLabel(((await doGet<{ domains?: unknown[] }>(cred, "/domains?per_page=200", fetchImpl)).domains ?? []).length, "domain", "domains"),
        async () => countLabel(((await doGet<{ droplets?: unknown[] }>(cred, "/droplets?per_page=200", fetchImpl)).droplets ?? []).length, "server", "servers"),
      ]);
      return { accountLabel, credential: cred };
    }
    case "railway": {
      const projects = await railwayProjects(cred, fetchImpl);
      return { accountLabel: countLabel(projects.length, "project", "projects", projects[0]?.name), credential: cred };
    }
    case "fly": {
      // Pasted with or without its "Bearer" or "FlyV1" word in front.
      cred.token = token.replace(/^Bearer /i, "");
      if (user && !/^[a-z0-9][a-z0-9-]{0,80}$/i.test(user)) throw bad("The organization is its short name, such as acme or personal.");
      const apps = await flyApps(cred, fetchImpl);
      return { accountLabel: `${user ?? "personal"}: ${countLabel(apps.length, "app", "apps", apps[0]?.name)}`, credential: cred };
    }
    case "heroku": {
      const apps = await herokuGet<HerokuApp[]>(cred, "/apps", fetchImpl);
      return { accountLabel: countLabel(apps.length, "app", "apps", apps[0]?.name), credential: cred };
    }
    case "bunny": {
      const accountLabel = await firstAllowed([
        async () => {
          const { rows } = await bunnyList<PullZone>(cred, "/pullzone", fetchImpl);
          return countLabel(rows.length, "pull zone", "pull zones", rows[0]?.Name);
        },
        async () => {
          const { rows } = await bunnyList<BunnyZone>(cred, "/dnszone", fetchImpl);
          return countLabel(rows.length, "domain", "domains", rows[0]?.Domain);
        },
      ]);
      return { accountLabel, credential: cred };
    }
    case "fastly": {
      const services = await fastlyServices(cred, fetchImpl);
      return { accountLabel: countLabel(services.length, "service", "services", services[0]?.name), credential: cred };
    }
    case "woocommerce": {
      cred.site = normalizeWordPressSite(input.site ?? "", "woocommerce");
      if (!user?.startsWith("ck_")) throw bad("The consumer key starts with ck_. Copy both keys again.");
      if (!token.startsWith("cs_")) throw bad("The consumer secret starts with cs_. Copy both keys again.");
      try {
        await wooGet<unknown[]>(cred, "/products?per_page=1&_fields=id", fetchImpl);
      } catch (err) {
        if (refused(err)) throw new ProviderError(provider, err.status, "WooCommerce refused the keys. Check both, that the key has Read permission, and that a security plugin is not blocking the REST API.");
        if (err instanceof ProviderError && err.status === 404) throw new ProviderError(provider, 404, "No WooCommerce API at that address. Check the address, that WooCommerce is active, and that Settings > Permalinks is not set to Plain.");
        throw err;
      }
      return { accountLabel: `Store on ${new URL(cred.site).hostname}`, credential: cred };
    }
    case "wix": {
      if (!user || !UUID.test(user)) throw bad("The site ID is the long code after /dashboard/ in the site's address bar, such as 1a2b3c4d-....");
      const p = await wixProperties(cred, fetchImpl);
      return { accountLabel: p.siteDisplayName ?? p.businessName ?? "Wix site", credential: cred };
    }
    case "squarespace": {
      const site = await sqSite(cred, fetchImpl);
      return { accountLabel: site.title ?? (site.url ? hostOf(site.url) : "Squarespace site"), credential: cred };
    }
    case "ghost": {
      cred.site = normalizeWordPressSite(input.site ?? "", "ghost");
      if (token.includes(":")) throw bad("That is the Admin API key, which can change your site. Paste the Content API key instead.");
      if (!/^[0-9a-f]{20,40}$/i.test(token)) throw bad("The Content API key is 26 letters and numbers. Copy it again.");
      const s = await ghostSettings(cred, fetchImpl);
      return { accountLabel: `${s.title ?? "Ghost site"} (${new URL(cred.site).hostname})`, credential: cred };
    }
    case "hubspot": {
      const accountLabel = await firstAllowed([
        async () => {
          const domains = await hubDomains(cred, fetchImpl);
          return countLabel(domains.length, "domain", "domains", domains[0]?.domain);
        },
        async () => {
          const { rows } = await hubPages(cred, `pages/${HUB_VERSION}/site-pages`, 1, fetchImpl);
          return rows[0]?.url ? hostOf(rows[0].url) : "HubSpot account";
        },
      ]);
      return { accountLabel, credential: cred };
    }
    default:
      return (isCloudProvider(provider) ? CLOUD_VERIFY[provider] : isDnsProvider(provider) ? DNS_VERIFY[provider] : isSiteProvider(provider) ? SITE_VERIFY[provider] : isNetworkProvider(provider) ? NETWORK_VERIFY[provider] : EXTRA_VERIFY[provider])(cred, input, fetchImpl);
  }
}

// ---------- The tool ----------

const READERS: Record<MoreProvider, (cred: Credential, read: Read) => Promise<unknown>> = {
  aws: readAws,
  digitalocean: readDigitalOcean,
  railway: readRailway,
  fly: readFly,
  heroku: readHeroku,
  bunny: readBunny,
  fastly: readFastly,
  woocommerce: readWoo,
  wix: readWix,
  squarespace: readSquarespace,
  ghost: readGhost,
  hubspot: readHubspot,
  ...EXTRA_READERS,
  ...CLOUD_READERS,
  ...DNS_READERS,
  ...SITE_READERS,
  ...NETWORK_READERS,
};

/** What a connected service holds, for list_connected_services: the first thing it can be asked for. */
export async function summarizeMore(provider: MoreProvider, cred: Credential, fetchImpl?: FetchLike): Promise<unknown> {
  // A key may allow only some reads, so a refused one is not the end.
  return firstAllowed(SERVICE_READS[provider].filter((w) => w !== "products").map((what) => () => READERS[provider](cred, { what, fetchImpl })));
}

const SERVICES = Object.keys(SERVICE_READS) as (keyof typeof SERVICE_READS)[];
const WHATS = [...new Set(SERVICES.flatMap((s) => SERVICE_READS[s] as readonly What[]))];

const serviceInput = z.object({
  service: z.enum(SERVICES as [keyof typeof SERVICE_READS, ...(keyof typeof SERVICE_READS)[]]),
  what: z.enum(WHATS as [What, ...What[]]),
  name: z.string().trim().min(1).max(253).optional(),
});

export const CONNECTED_SERVICE_TOOL: Anthropic.Beta.Messages.BetaTool = {
  name: "connected_service",
  description: [
    "Read one of these connected services (read-only). Leave name out to list what is there; give name (an app, project, domain, product or repository) for its details.",
    "aws: cdn (CloudFront distributions, origins, TLS), dns (Route 53 zones, or a domain's records), deploys (Amplify apps, or one app's recent deploys and failed steps).",
    "digitalocean: deploys (App Platform apps, or one app's deploys and failed steps), dns, servers (Droplets).",
    "railway: deploys (projects, or one project's deploys with the end of a failed build log).",
    "fly: servers (apps, or one app's machines and health checks). heroku: deploys (apps, or one app's releases, builds and dynos), domains (needs name; certificates and DNS targets).",
    "bunny: cdn (pull zones), dns. fastly: cdn (services, or one service's domains, origins and cache time).",
    "woocommerce: site (versions, cart and checkout pages, plugins), products (prices, stock, visibility).",
    "wix: site, posts, products. squarespace: site, products. ghost: site (SEO defaults, injected code), posts, pages. hubspot: pages, posts, domains.",
    "circleci: builds (projects, or one project's runs with the failed jobs and tests). azuredevops: builds (projects, or one project's builds with the failed steps; project/pipeline for one pipeline).",
    "linode, vultr, hetzner: servers (status, region, address), dns.",
    "kinsta: site (WordPress sites, environments, versions, domains), dns. wpengine: site (WordPress and PHP versions), domains (needs name; redirects and certificates).",
    "bigcommerce: site, products (prices, stock, visibility, SEO). contentful, sanity, storyblok, prismic: content (what was published last; with name, the published fields of the entries that match, to find a wrong price or SEO title at its source).",
    "googlecloud: deploys (Cloud Run services and Firebase Hosting sites, or one's traffic, releases and domains), builds (Cloud Build, with the failed step), dns. azure: deploys (App Service, function and static web apps, or one app's deploys), dns, cdn (Front Door).",
    "jenkins, teamcity: builds (jobs or build configurations, or one's builds with why the latest failure failed). octopus: deploys (projects with the release in each environment, or one with its failed steps). argocd: deploys (applications with health and sync, or one with its errors).",
    "hostinger: site (websites and whether one is suspended), domains, dns, servers. godaddy: domains (expiry, name servers), dns. ns1, dnsmadeeasy: dns. keycdn: cdn. gcore: cdn, dns.",
    "cloudflare_pages and cloudflare_workers: deploys (projects or Workers, or one's recent deploys and failed build log), through the connected Cloudflare. github_pages: deploys (needs name = the repository; domain, certificate and build errors), through the connected GitHub.",
    "strapi, drupal, contentstack, builder: content (what was published last; with name = a page address, title or content type, the published fields of what matches). magento: products (prices, stock, visibility, SEO; name = SKU or product name), pages (CMS pages), site (store addresses and currencies). duda: site (sites and whether each is published, or one's domain and certificate), pages (needs name = the site; SEO title, description and no-index per page).",
    "ovh: domains, dns, site (web hosting), servers (VPS). akamai: cdn (properties and their domains, or one's active version and last activations), dns. harness: builds (projects, or one project's runs with the failed step).",
    "aws_codedeploy: deploys (applications, or one's deploys with the failed step and the end of its log), through the connected AWS.",
    "github_actions and gitlab_ci: builds (needs name = the repository; recent runs and why the latest failure failed), through the connected GitHub or GitLab.",
    "Use it for failed builds, 'my change is not live', DNS, CDN and certificate questions, and wrong prices or SEO tags on these platforms.",
  ].join(" "),
  input_schema: {
    type: "object",
    properties: {
      service: { type: "string", enum: SERVICES },
      what: { type: "string", enum: WHATS },
      name: { type: "string", description: "App, project, service, domain, product or page name; owner/name for builds." },
    },
    required: ["service", "what"],
  },
  eager_input_streaming: true,
};

/** Runs connected_service. Throws ProviderError for the caller to turn into a result. */
export async function runConnectedService(input: unknown, ctx: ToolCtx): Promise<ProviderToolResult> {
  const p = serviceInput.safeParse(input);
  if (!p.success) return fail("Invalid input: service and what are required, and must be ones this tool lists.");
  const { service, what, name } = p.data;
  const allowed = SERVICE_READS[service] as readonly What[];
  if (!allowed.includes(what)) return fail(`${service} can be asked for: ${allowed.join(", ")}.`);
  if (service === "github_actions") return githubActions(ctx, name);
  if (service === "gitlab_ci") return gitlabCi(ctx, name);
  if (service === "cloudflare_pages") return cloudflareApps(ctx, "pages", name);
  if (service === "cloudflare_workers") return cloudflareApps(ctx, "workers", name);
  if (service === "aws_codedeploy") {
    const aws = await credentialOf(ctx, "aws");
    return aws ? codeDeploy(ctx, aws, awsRegion(aws), name) : notConnected("aws");
  }
  if (service === "github_pages") {
    const github = await credentialOf(ctx, "github");
    if (!github) return notConnected("github");
    if (!name || !GITHUB_REPO.test(name) || dotted(name)) return fail("Give the repository as owner/name.");
    return githubPages(ctx, github, name);
  }
  if (!isMoreProvider(service)) return fail("Unknown service.");
  const cred = await credentialOf(ctx, service);
  if (!cred) return notConnected(service);
  if (what === "domains" && !name && (service === "heroku" || service === "wpengine")) return fail(`Give the ${label(service)} ${service === "heroku" ? "app" : "site"}'s name.`);
  return ok({ service: label(service), ...((await READERS[service](cred, { what, name, fetchImpl: ctx.fetchImpl })) as Record<string, unknown>) });
}

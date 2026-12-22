import { ProviderError, serviceJson, type Credential, type FetchLike, type MoreProvider, type VerifiedCredential } from "@/lib/ask/providers";
import { bearer, contentFields, countLabel, enc, firstAllowed, isSame, listed, missing, named, readDns, refused, type Read, type What } from "@/lib/ask/service-kit";
import { clipText } from "@/lib/ask/tool-kit";

/**
 * The second set of read-only services behind connected_service (the first
 * set and the tool are in more-services.ts):
 *   Builds: CircleCI, Azure DevOps.
 *   Hosting: Linode, Vultr, Hetzner, Kinsta, WP Engine.
 *   Sites and stores: BigCommerce, Contentful, Sanity, Storyblok, Prismic.
 *
 * The same rules hold: only GET requests, and answers built field by field.
 * Build settings and variables, orders, customers, SSH details and people's
 * names or email addresses are never asked for or passed on.
 */
export type ExtraProvider = Extract<
  MoreProvider,
  "circleci" | "azuredevops" | "linode" | "vultr" | "hetzner" | "kinsta" | "wpengine" | "bigcommerce" | "contentful" | "sanity" | "storyblok" | "prismic"
>;

export const EXTRA_READS = {
  circleci: ["builds"],
  azuredevops: ["builds"],
  linode: ["servers", "dns"],
  vultr: ["servers", "dns"],
  hetzner: ["servers", "dns"],
  kinsta: ["site", "dns"],
  wpengine: ["site", "domains"],
  bigcommerce: ["site", "products"],
  contentful: ["content"],
  sanity: ["content"],
  storyblok: ["content"],
  prismic: ["content"],
} as const satisfies Record<ExtraProvider, readonly What[]>;

type Reader = (cred: Credential, read: Read) => Promise<unknown>;
type Verify = (cred: Credential, input: Credential, fetchImpl?: FetchLike) => Promise<VerifiedCredential>;

const invalid = (provider: ExtraProvider, message: string) => new ProviderError(provider, 400, message);
const basic = (user: string, secret: string) => ({ authorization: `Basic ${Buffer.from(`${user}:${secret}`).toString("base64")}` });
const shortBranch = (ref?: string) => ref?.replace(/^refs\/heads\//, "") ?? null;

// ---------- CircleCI ----------

const circleGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("circleci", `https://circleci.com/api/v2${path}`, { headers: { "circle-token": cred.token }, secrets: [cred.token], fetchImpl });

type CircleOrg = { name?: string; slug?: string };
type CirclePipeline = { id: string; number?: number; state?: string; errors?: { type?: string; message?: string }[]; project_slug?: string; created_at?: string; trigger?: { type?: string }; vcs?: { branch?: string; revision?: string; commit?: { subject?: string } } };
type CircleWorkflow = { id: string; name?: string; status?: string; created_at?: string; stopped_at?: string };

const CIRCLE_PART = /^[A-Za-z0-9_.-]{1,100}$/;
const CIRCLE_BAD = new Set(["failed", "error", "failing", "unauthorized"]);

/** gh/acme/shop from that, from acme/shop, or null when it is only a project's name. */
function circleSlug(name: string): string | null {
  const parts = name.trim().replace(/^https:\/\/(app\.)?circleci\.com\/(pipelines\/)?/, "").split("/");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !CIRCLE_PART.test(p) || /^\.+$/.test(p))) return null;
  if (parts.length === 2) return `gh/${parts.join("/")}`;
  const vcs = { github: "gh", bitbucket: "bb" }[parts[0]] ?? parts[0];
  return ["gh", "bb", "circleci"].includes(vcs) ? [vcs, ...parts.slice(1)].join("/") : null;
}

const circleOrgs = (cred: Credential, fetchImpl?: FetchLike) => circleGet<CircleOrg[]>(cred, "/me/collaborations", fetchImpl);

async function readCircle(cred: Credential, { name, fetchImpl }: Read): Promise<unknown> {
  let slug = name ? circleSlug(name) : null;
  if (!slug) {
    const orgs = (await circleOrgs(cred, fetchImpl)).filter((o) => o.slug).slice(0, 4);
    const lists = await Promise.all(orgs.map((o) => circleGet<{ items?: CirclePipeline[] }>(cred, `/pipeline?org-slug=${enc(o.slug!)}`, fetchImpl).catch(() => null)));
    const recent = lists.flatMap((l) => l?.items ?? []);
    const slugs = [...new Set(recent.flatMap((p) => p.project_slug ?? []))].slice(0, 12);
    // Newer projects have codes instead of names in their address.
    const projects = await Promise.all(
      slugs.map(async (s) => ({ slug: s, name: s.startsWith("circleci/") ? ((await circleGet<{ name?: string }>(cred, `/project/${s}`, fetchImpl).catch(() => null))?.name ?? s) : s.split("/").slice(1).join("/") })),
    );
    if (!name) {
      return listed("projects", projects.map((p) => {
        const last = recent.find((r) => r.project_slug === p.slug);
        return { project: p.name, name: p.slug, lastRunAt: last?.created_at ?? null, lastBranch: last?.vcs?.branch ?? null };
      }));
    }
    slug = projects.find((p) => isSame(name, p.name, p.slug, p.name.split("/").pop()))?.slug ?? null;
    if (!slug) throw new ProviderError("circleci", 404, missing("CircleCI", "project", name, projects.map((p) => p.name)));
  }
  const { items = [] } = await circleGet<{ items?: CirclePipeline[] }>(cred, `/project/${slug}/pipeline`, fetchImpl);
  const runs = await Promise.all(
    items.slice(0, 8).map(async (p) => ({ p, workflows: (await circleGet<{ items?: CircleWorkflow[] }>(cred, `/pipeline/${enc(p.id)}/workflow`, fetchImpl).catch(() => null))?.items ?? [] })),
  );
  const broken = runs.find((r) => r.p.state === "errored" || r.workflows.some((w) => CIRCLE_BAD.has(w.status ?? "")));
  let failure: unknown = null;
  if (broken) {
    const workflow = broken.workflows.find((w) => CIRCLE_BAD.has(w.status ?? ""));
    type Job = { name?: string; status?: string; job_number?: number };
    const jobs = workflow ? ((await circleGet<{ items?: Job[] }>(cred, `/workflow/${enc(workflow.id)}/job`, fetchImpl).catch(() => null))?.items ?? []) : [];
    const failed = jobs.filter((j) => ["failed", "infrastructure_fail", "timedout", "unauthorized"].includes(j.status ?? "")).slice(0, 3);
    failure = {
      branch: broken.p.vcs?.branch ?? null,
      sha: broken.p.vcs?.revision?.slice(0, 7) ?? null,
      workflow: workflow?.name ?? null,
      setupErrors: (broken.p.errors ?? []).slice(0, 5).map((e) => clipText(e.message, 400)),
      jobs: await Promise.all(
        failed.map(async (j) => {
          type Test = { name?: string; file?: string; result?: string; message?: string };
          const tests = j.job_number ? ((await circleGet<{ items?: Test[] }>(cred, `/project/${slug}/${j.job_number}/tests`, fetchImpl).catch(() => null))?.items ?? []) : [];
          return { job: j.name ?? null, status: j.status ?? null, failedTests: tests.filter((t) => t.result === "failure").slice(0, 8).map((t) => ({ test: clipText(t.name, 160), file: t.file ?? null, message: clipText(t.message, 400) })) };
        }),
      ),
      note: "CircleCI only shares step logs on its own page: open the job there for the full output.",
    };
  }
  return {
    project: slug,
    recentRuns: runs.map(({ p, workflows }) => ({ number: p.number ?? null, title: clipText(p.vcs?.commit?.subject, 120), branch: p.vcs?.branch ?? null, sha: p.vcs?.revision?.slice(0, 7) ?? null, trigger: p.trigger?.type ?? null, startedAt: p.created_at ?? null, workflows: workflows.map((w) => ({ name: w.name ?? null, status: w.status ?? null, finishedAt: w.stopped_at ?? null })), ...(p.state === "errored" ? { status: "could not start" } : {}) })),
    ...(failure ? { latestFailure: failure } : {}),
  };
}

const verifyCircle: Verify = async (cred, _input, fetchImpl) => {
  if (cred.token.startsWith("CCIPRJ_")) throw invalid("circleci", "That is a project token, which can't list runs. Create a personal API token instead: it starts with CCIPAT_.");
  const orgs = await circleOrgs(cred, fetchImpl);
  return { accountLabel: countLabel(orgs.length, "organization", "organizations", orgs[0]?.name), credential: cred };
};

// ---------- Azure DevOps ----------

const ADO_ORG = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,48}[A-Za-z0-9])?$/;

async function adoGet<T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<T> {
  try {
    return await serviceJson<T>("azuredevops", `https://dev.azure.com/${enc(cred.user ?? "")}${path}${path.includes("?") ? "&" : "?"}api-version=7.1`, { headers: basic("", cred.token), secrets: [cred.token, Buffer.from(`:${cred.token}`).toString("base64")], fetchImpl });
  } catch (err) {
    // Azure answers a wrong or expired token with its sign-in page, not a 401.
    if (err instanceof ProviderError && ((err.status >= 300 && err.status < 400) || err.status === 200)) {
      throw new ProviderError("azuredevops", 401, "The token was refused. Check that it has not expired, and that it was made in this organization.");
    }
    throw err;
  }
}

type AdoBuild = { id: number; buildNumber?: string; status?: string; result?: string; sourceBranch?: string; sourceVersion?: string; startTime?: string; finishTime?: string; reason?: string; definition?: { name?: string }; repository?: { name?: string }; triggerInfo?: { "ci.message"?: string } };
const adoProjects = async (cred: Credential, fetchImpl?: FetchLike) => (await adoGet<{ value?: { name?: string }[] }>(cred, "/_apis/projects?$top=200", fetchImpl)).value?.flatMap((p) => p.name ?? []) ?? [];

async function readAzureDevops(cred: Credential, { name, fetchImpl }: Read): Promise<unknown> {
  const projects = await adoProjects(cred, fetchImpl);
  if (!name && projects.length !== 1) return { ...listed("projects", projects), next: "Ask again with a project's name for its recent builds, or project/pipeline for one pipeline." };
  const [wanted, ...rest] = (name ?? projects[0]).split("/");
  const project = projects.find((p) => isSame(wanted, p));
  if (!project) throw new ProviderError("azuredevops", 404, missing("Azure DevOps", "project", wanted, projects));
  const base = `/${enc(project)}/_apis/build/builds`;
  const { value: builds = [] } = await adoGet<{ value?: AdoBuild[] }>(cred, `${base}?$top=40&queryOrder=queueTimeDescending`, fetchImpl);
  const pipeline = rest.join("/").trim();
  const pipelines = [...new Set(builds.flatMap((b) => b.definition?.name ?? []))];
  const kept = (pipeline ? builds.filter((b) => isSame(pipeline, b.definition?.name, b.repository?.name)) : builds).slice(0, 15);
  if (pipeline && kept.length === 0) throw new ProviderError("azuredevops", 404, missing("Azure DevOps", "pipeline", pipeline, pipelines));
  const bad = kept.find((b) => b.result === "failed");
  let failure: unknown = null;
  if (bad) {
    type Step = { name?: string; type?: string; result?: string; issues?: { type?: string; message?: string }[] };
    const steps = (await adoGet<{ records?: Step[] }>(cred, `${base}/${bad.id}/timeline`, fetchImpl).catch(() => null))?.records ?? [];
    failure = {
      pipeline: bad.definition?.name ?? null,
      build: bad.buildNumber ?? null,
      branch: shortBranch(bad.sourceBranch),
      failedSteps: steps.filter((s) => s.result === "failed" && s.type === "Task").slice(0, 5).map((s) => ({ step: s.name ?? null, errors: (s.issues ?? []).filter((i) => i.type === "error").slice(0, 5).map((i) => clipText(i.message, 400)) })),
    };
  }
  return {
    project,
    pipelines: pipelines.slice(0, 30),
    recentBuilds: kept.map((b) => ({ pipeline: b.definition?.name ?? null, build: b.buildNumber ?? null, title: clipText(b.triggerInfo?.["ci.message"], 120), status: b.status ?? null, result: b.result ?? null, branch: shortBranch(b.sourceBranch), sha: b.sourceVersion?.slice(0, 7) ?? null, trigger: b.reason ?? null, startedAt: b.startTime ?? null, finishedAt: b.finishTime ?? null })),
    ...(failure ? { latestFailure: failure } : {}),
  };
}

const verifyAzureDevops: Verify = async (cred, _input, fetchImpl) => {
  // Pasted as acme, or as the address of the organization.
  const raw = (cred.user ?? "").replace(/^https?:\/\//i, "").replace(/^dev\.azure\.com\//i, "").replace(/\.visualstudio\.com.*$/i, "").split("/")[0];
  if (!ADO_ORG.test(raw)) throw invalid("azuredevops", "The organization is the word after dev.azure.com/ in the address bar, such as acme.");
  cred.user = raw;
  const projects = await adoProjects(cred, fetchImpl);
  return { accountLabel: `${raw}: ${countLabel(projects.length, "project", "projects", projects[0])}`, credential: cred };
};

// ---------- Linode (Akamai) ----------

const linodeGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<{ data?: T[]; pages?: number }>("linode", `https://api.linode.com/v4${path}${path.includes("?") ? "&" : "?"}page_size=200`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type Linode = { label?: string; status?: string; region?: string; type?: string; ipv4?: string[]; image?: string | null; updated?: string };
type LinodeDomain = { id: number; domain?: string };
const PRIVATE_V4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

const readLinode: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    const { data = [] } = await linodeGet<LinodeDomain>(cred, "/domains", fetchImpl);
    return readDns("linode", name, data, (d) => d.domain ?? "", async (d) =>
      ((await linodeGet<{ type?: string; name?: string; target?: string; priority?: number; ttl_sec?: number }>(cred, `/domains/${d.id}/records`, fetchImpl)).data ?? []).map((r) => ({ type: r.type ?? null, name: r.name || "@", value: r.target ?? null, ttl: r.ttl_sec || null, ...(r.priority ? { priority: r.priority } : {}) })),
    );
  }
  const { data = [], pages = 1 } = await linodeGet<Linode>(cred, "/linode/instances", fetchImpl);
  const rows = named("linode", "server", name, data, (s) => [s.label, ...(s.ipv4 ?? [])]);
  return listed("servers", rows.map((s) => ({ name: s.label ?? null, status: s.status ?? null, region: s.region ?? null, size: s.type ?? null, system: s.image ?? null, publicIp: s.ipv4?.find((ip) => !PRIVATE_V4.test(ip)) ?? null, updatedAt: s.updated ?? null })), !name && pages > 1);
};

const verifyLinode: Verify = async (cred, _input, fetchImpl) => ({
  accountLabel: await firstAllowed([
    async () => {
      const { data = [] } = await linodeGet<Linode>(cred, "/linode/instances", fetchImpl);
      return countLabel(data.length, "server", "servers", data[0]?.label);
    },
    async () => {
      const { data = [] } = await linodeGet<LinodeDomain>(cred, "/domains", fetchImpl);
      return countLabel(data.length, "domain", "domains", data[0]?.domain);
    },
  ]),
  credential: cred,
});

// ---------- Vultr ----------

const vultrGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T & { meta?: { total?: number } }>("vultr", `https://api.vultr.com/v2${path}?per_page=500`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type VultrServer = { label?: string; hostname?: string; main_ip?: string; region?: string; os?: string; plan?: string; status?: string; power_status?: string; server_status?: string };
const vultrServers = async (cred: Credential, fetchImpl?: FetchLike) => (await vultrGet<{ instances?: VultrServer[] }>(cred, "/instances", fetchImpl)).instances ?? [];

const readVultr: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    const { domains = [] } = await vultrGet<{ domains?: { domain?: string }[] }>(cred, "/domains", fetchImpl);
    return readDns("vultr", name, domains, (d) => d.domain ?? "", async (d) =>
      ((await vultrGet<{ records?: { type?: string; name?: string; data?: string; priority?: number; ttl?: number }[] }>(cred, `/domains/${enc(d.domain ?? "")}/records`, fetchImpl)).records ?? []).map((r) => ({ type: r.type ?? null, name: r.name || "@", value: r.data ?? null, ttl: r.ttl ?? null, ...(r.priority && r.priority > 0 ? { priority: r.priority } : {}) })),
    );
  }
  const rows = named("vultr", "server", name, await vultrServers(cred, fetchImpl), (s) => [s.label, s.hostname, s.main_ip]);
  return listed("servers", rows.map((s) => ({ name: s.label || s.hostname || null, status: s.status ?? null, power: s.power_status ?? null, health: s.server_status ?? null, region: s.region ?? null, size: s.plan ?? null, system: s.os ?? null, publicIp: s.main_ip ?? null })));
};

const verifyVultr: Verify = async (cred, _input, fetchImpl) => {
  try {
    const servers = await vultrServers(cred, fetchImpl);
    return { accountLabel: countLabel(servers.length, "server", "servers", servers[0]?.label), credential: cred };
  } catch (err) {
    if (refused(err)) throw new ProviderError("vultr", err.status, "Vultr refused the key. Check it, and that the key's Access Control allows all IPv4 and all IPv6 addresses: Kavo has no fixed address.");
    throw err;
  }
};

// ---------- Hetzner Cloud ----------

const hetznerGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T & { meta?: { pagination?: { next_page?: number | null } } }>("hetzner", `https://api.hetzner.cloud/v1${path}?per_page=50`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type HetznerServer = { name?: string; status?: string; public_net?: { ipv4?: { ip?: string } | null }; server_type?: { name?: string }; location?: { name?: string }; datacenter?: { location?: { name?: string } }; image?: { description?: string } | null };
type HetznerZone = { id: number; name?: string; status?: string; authoritative_nameservers?: { delegation_status?: string } };

const readHetzner: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    const { zones = [] } = await hetznerGet<{ zones?: HetznerZone[] }>(cred, "/zones", fetchImpl);
    let delegation: string | null = null;
    const answer = await readDns("hetzner", name, zones, (z) => z.name ?? "", async (z) => {
      delegation = z.authoritative_nameservers?.delegation_status ?? null;
      const { rrsets = [] } = await hetznerGet<{ rrsets?: { name?: string; type?: string; ttl?: number | null; records?: { value?: string }[] }[] }>(cred, `/zones/${z.id}/rrsets`, fetchImpl);
      return rrsets.flatMap((r) => (r.records ?? []).map((v) => ({ type: r.type ?? null, name: r.name ?? null, value: v.value ?? null, ttl: r.ttl ?? null })));
    });
    return delegation ? { ...answer, nameserversPointHere: delegation } : answer;
  }
  const { servers = [], meta } = await hetznerGet<{ servers?: HetznerServer[] }>(cred, "/servers", fetchImpl);
  const rows = named("hetzner", "server", name, servers, (s) => [s.name, s.public_net?.ipv4?.ip]);
  return listed("servers", rows.map((s) => ({ name: s.name ?? null, status: s.status ?? null, region: s.location?.name ?? s.datacenter?.location?.name ?? null, size: s.server_type?.name ?? null, system: s.image?.description ?? null, publicIp: s.public_net?.ipv4?.ip ?? null })), !name && Boolean(meta?.pagination?.next_page));
};

const verifyHetzner: Verify = async (cred, _input, fetchImpl) => {
  const { servers = [] } = await hetznerGet<{ servers?: HetznerServer[] }>(cred, "/servers", fetchImpl);
  return { accountLabel: countLabel(servers.length, "server", "servers", servers[0]?.name), credential: cred };
};

// ---------- Kinsta ----------

const kinstaGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("kinsta", `https://api.kinsta.com/v2${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type KinstaEnv = { display_name?: string; is_blocked?: boolean; is_premium?: boolean; is_opt_out_from_automatic_php_update?: boolean | null; wordpress_version?: string | null; domains?: { name?: string }[]; primaryDomain?: { name?: string } | null; container_info?: { php_engine_version?: string }; id_edge_cache?: string | null; cdn_cache_id?: string | null };
type KinstaSite = { name?: string; display_name?: string; status?: string; environments?: KinstaEnv[] };
const kinstaSites = async (cred: Credential, fetchImpl?: FetchLike) =>
  (await kinstaGet<{ company?: { sites?: KinstaSite[] } }>(cred, `/sites?company=${enc(cred.user ?? "")}&include_environments=true`, fetchImpl)).company?.sites ?? [];
/** Kinsta gives every site a spare address for each of its environments. */
const ownDomains = (e: KinstaEnv) => (e.domains ?? []).flatMap((d) => (d.name && !d.name.startsWith("*.") ? [d.name] : []));

const readKinsta: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    const domains = (await kinstaGet<{ company?: { domains?: { id: string; name?: string }[] } }>(cred, `/domains?company=${enc(cred.user ?? "")}`, fetchImpl)).company?.domains ?? [];
    return readDns("kinsta", name, domains, (d) => d.name ?? "", async (d) =>
      ((await kinstaGet<{ domain?: { dns_records?: { type?: string; name?: string; ttl?: number; resource_records?: { value?: string }[] }[] } }>(cred, `/domains/${enc(d.id)}/dns-records`, fetchImpl)).domain?.dns_records ?? []).flatMap((r) => (r.resource_records ?? []).map((v) => ({ type: r.type ?? null, name: r.name ?? null, value: v.value ?? null, ttl: r.ttl ?? null }))),
    );
  }
  const rows = named("kinsta", "site", name, await kinstaSites(cred, fetchImpl), (s) => [s.display_name, s.name, ...(s.environments ?? []).flatMap(ownDomains)]);
  return listed("sites", rows.map((s) => ({
    name: s.display_name ?? s.name ?? null,
    status: s.status ?? null,
    environments: (s.environments ?? []).map((e) => ({ name: e.display_name ?? null, mainDomain: e.primaryDomain?.name ?? null, wordpress: e.wordpress_version ?? null, php: e.container_info?.php_engine_version?.replace(/^php/, "") ?? null, ...(e.is_blocked ? { blocked: true } : {}), ...(name ? { domains: ownDomains(e).slice(0, 40), edgeCache: Boolean(e.id_edge_cache), cdn: Boolean(e.cdn_cache_id), automaticPhpUpdates: e.is_opt_out_from_automatic_php_update === null || e.is_opt_out_from_automatic_php_update === undefined ? null : !e.is_opt_out_from_automatic_php_update } : {}) })),
  })));
};

const verifyKinsta: Verify = async (cred, _input, fetchImpl) => {
  // The key says which company it belongs to, so nobody has to look that up.
  const { company } = await kinstaGet<{ company?: string }>(cred, "/validate", fetchImpl);
  if (!company) throw invalid("kinsta", "Kinsta did not say which company the key belongs to. Create a new key in MyKinsta and try again.");
  cred.user = company;
  const sites = await kinstaSites(cred, fetchImpl);
  return { accountLabel: countLabel(sites.length, "site", "sites", sites[0]?.display_name), credential: cred };
};

// ---------- WP Engine ----------

const wpeGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<{ results?: T[]; next?: string | null }>("wpengine", `https://api.wpengineapi.com/v1${path}`, { headers: basic(cred.user ?? "", cred.token), secrets: [cred.token, Buffer.from(`${cred.user}:${cred.token}`).toString("base64")], fetchImpl });
type WpeInstall = { id: string; name?: string; environment?: string; status?: string; primary_domain?: string; cname?: string; php_version?: string; wp_version?: string; is_multisite?: boolean };
const wpeInstalls = (cred: Credential, fetchImpl?: FetchLike) => wpeGet<WpeInstall>(cred, "/installs?limit=100", fetchImpl);

const readWpe: Reader = async (cred, { what, name, fetchImpl }) => {
  const { results = [], next } = await wpeInstalls(cred, fetchImpl);
  const rows = named("wpengine", "site", name, results, (i) => [i.name, i.primary_domain, i.cname]);
  const view = (i: WpeInstall) => ({ name: i.name ?? null, environment: i.environment ?? null, status: i.status ?? null, mainDomain: i.primary_domain ?? null, wordpress: i.wp_version || null, php: i.php_version ?? null });
  if (what === "site") return listed("sites", rows.map(view), !name && Boolean(next));
  const site = rows[0];
  type Domain = { name?: string; primary?: boolean; redirects_to?: { name?: string }[] | null; secure_all_urls?: boolean; ownership_status?: string };
  type Certificate = { common_name?: string; domains?: string[]; status?: string; expires_time?: string; auto_renew?: boolean };
  const [domains, certificates] = await Promise.all([
    wpeGet<Domain>(cred, `/installs/${enc(site.id)}/domains?limit=100`, fetchImpl),
    serviceJson<{ certificates?: Certificate[] }>("wpengine", `https://api.wpengineapi.com/v1/installs/${enc(site.id)}/ssl_certificates`, { headers: basic(cred.user ?? "", cred.token), secrets: [cred.token], fetchImpl }).catch(() => null),
  ]);
  return {
    ...view(site),
    pointDnsTo: site.cname ?? null,
    ...listed("domains", (domains.results ?? []).map((d) => ({ domain: d.name ?? null, main: d.primary ?? null, redirectsTo: d.redirects_to?.map((r) => r.name).filter(Boolean).join(", ") || null, httpsOnly: d.secure_all_urls ?? null, ownership: d.ownership_status ?? null }))),
    certificates: certificates ? (certificates.certificates ?? []).slice(0, 20).map((c) => ({ for: c.common_name ?? c.domains?.join(", ") ?? null, status: c.status ?? null, expires: c.expires_time ?? null, renewsItself: c.auto_renew ?? null })) : "Could not be read.",
  };
};

const verifyWpe: Verify = async (cred, _input, fetchImpl) => {
  if (!cred.user) throw invalid("wpengine", "Enter both parts: the API user ID and its password.");
  const { results = [] } = await wpeInstalls(cred, fetchImpl);
  return { accountLabel: countLabel(results.length, "site", "sites", results[0]?.name), credential: cred };
};

// ---------- BigCommerce ----------

const bigGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("bigcommerce", `https://api.bigcommerce.com/stores/${enc(cred.user ?? "")}${path}`, { headers: { "x-auth-token": cred.token }, secrets: [cred.token], fetchImpl });
type BigStore = { name?: string; domain?: string; secure_url?: string; status?: string; currency?: string; language?: string; timezone?: { name?: string } };
type BigProduct = { name?: string; price?: number; sale_price?: number; is_visible?: boolean; availability?: string; inventory_level?: number; inventory_tracking?: string; custom_url?: { url?: string }; page_title?: string; meta_description?: string; date_modified?: string };
const BIG_FIELDS = "name,price,sale_price,is_visible,availability,inventory_level,inventory_tracking,custom_url,page_title,meta_description,date_modified";
const bigProducts = (cred: Credential, query: string, fetchImpl?: FetchLike) =>
  bigGet<{ data?: BigProduct[]; meta?: { pagination?: { total?: number } } }>(cred, `/v3/catalog/products?${query}&include_fields=${BIG_FIELDS}`, fetchImpl);

const readBig: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "site") {
    const s = await bigGet<BigStore>(cred, "/v2/store", fetchImpl);
    return { store: s.name ?? null, address: s.secure_url ?? s.domain ?? null, status: s.status ?? null, currency: s.currency ?? null, language: s.language ?? null, timeZone: s.timezone?.name ?? null };
  }
  const { data = [], meta } = await bigProducts(cred, `limit=50&sort=date_modified&direction=desc${name ? `&keyword=${enc(name)}` : ""}`, fetchImpl);
  if (name && data.length === 0) throw new ProviderError("bigcommerce", 404, `No BigCommerce product matches "${clipText(name, 100)}".`);
  const total = meta?.pagination?.total ?? data.length;
  return { products: listed("list", data.map((p) => ({ name: p.name ?? null, price: p.price ?? null, salePrice: p.sale_price || null, visible: p.is_visible ?? null, availability: p.availability ?? null, stock: p.inventory_tracking && p.inventory_tracking !== "none" ? (p.inventory_level ?? null) : null, path: p.custom_url?.url ?? null, seoTitle: p.page_title || null, seoDescription: clipText(p.meta_description, 300) || null, updatedAt: p.date_modified ?? null }))).list, total, ...(total > data.length ? { note: "Only the most recently changed are listed." } : {}) };
};

const verifyBig: Verify = async (cred, _input, fetchImpl) => {
  // Pasted as the store hash, or as the API path BigCommerce shows.
  const hash = /^(?:https:\/\/api\.bigcommerce\.com\/)?(?:stores\/)?([a-z0-9]{4,20})(?:\/.*)?$/i.exec(cred.user ?? "")?.[1]?.toLowerCase();
  if (!hash) throw invalid("bigcommerce", "The store hash is the code after /stores/ in the API path, such as abc123xyz.");
  cred.user = hash;
  const accountLabel = await firstAllowed([
    async () => (await bigGet<BigStore>(cred, "/v2/store", fetchImpl)).name ?? "BigCommerce store",
    async () => countLabel((await bigProducts(cred, "limit=1", fetchImpl)).meta?.pagination?.total ?? 0, "product", "products"),
  ]);
  return { accountLabel, credential: cred };
};

// ---------- Contentful ----------

const contentfulGet = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("contentful", `https://cdn.${cred.site === "eu" ? "eu." : ""}contentful.com/spaces/${enc(cred.user ?? "")}${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type ContentfulEntry = { sys?: { updatedAt?: string; contentType?: { sys?: { id?: string } } }; fields?: Record<string, unknown> };

const readContentful: Reader = async (cred, { name, fetchImpl }) => {
  const env = "/environments/master";
  const { items: types = [] } = await contentfulGet<{ items?: { sys?: { id?: string }; name?: string; displayField?: string }[] }>(cred, `${env}/content_types?limit=200`, fetchImpl);
  const typeOf = (e: ContentfulEntry) => types.find((t) => t.sys?.id === e.sys?.contentType?.sys?.id);
  const titleOf = (e: ContentfulEntry) => {
    const title = e.fields?.[typeOf(e)?.displayField ?? "title"];
    return typeof title === "string" ? clipText(title, 160) : null;
  };
  const type = name ? types.find((t) => isSame(name, t.name, t.sys?.id)) : undefined;
  const filter = type ? `&content_type=${enc(type.sys?.id ?? "")}` : name ? `&query=${enc(name)}` : "";
  const { items = [], total = 0 } = await contentfulGet<{ items?: ContentfulEntry[]; total?: number }>(cred, `${env}/entries?limit=${name ? 20 : 30}&include=0&order=-sys.updatedAt${filter}`, fetchImpl);
  const row = (e: ContentfulEntry) => ({ title: titleOf(e), type: typeOf(e)?.name ?? null, updatedAt: e.sys?.updatedAt ?? null });
  if (!name) return { contentTypes: types.flatMap((t) => t.name ?? []).slice(0, 60), published: total, ...listed("recent", items.map(row)) };
  return found(items, total, row, (e) => e.fields);
};

/** What every CMS answers for a name: the first three matches with their content, and the names of the rest. */
function found<T>(rows: T[], total: number, view: (r: T) => Record<string, unknown>, content: (r: T) => unknown): Record<string, unknown> {
  return { matches: total, entries: rows.slice(0, 3).map((r) => ({ ...view(r), ...contentFields(content(r)) })), ...(rows.length > 3 ? { others: rows.slice(3, 20).map(view) } : {}), ...(rows.length === 0 ? { note: "Nothing published matches. Drafts are not included." } : {}) };
}

/** Tries each regional address of a service, and keeps the one that knows the key. */
async function firstRegion<T>(regions: (string | undefined)[], cred: Credential, read: () => Promise<T>): Promise<T> {
  let error: unknown;
  for (const region of regions) {
    if (region) cred.site = region;
    else delete cred.site;
    try {
      return await read();
    } catch (err) {
      if (!refused(err) && !(err instanceof ProviderError && err.status === 404)) throw err;
      error ??= err;
    }
  }
  delete cred.site;
  throw error;
}

const verifyContentful: Verify = async (cred, _input, fetchImpl) => {
  if (cred.token.startsWith("CFPAT-")) throw invalid("contentful", "That is a management token, which can change your content. Paste the Content Delivery API access token instead.");
  if (!/^[a-z0-9_-]{4,64}$/i.test(cred.user ?? "")) throw invalid("contentful", "The space ID is the code after /spaces/ in Contentful's address bar.");
  const space = await firstRegion([undefined, "eu"], cred, () => contentfulGet<{ name?: string }>(cred, "", fetchImpl));
  return { accountLabel: space.name ?? "Contentful space", credential: cred };
};

// ---------- Sanity ----------

type SanityDoc = Record<string, unknown> & { _type?: string; _updatedAt?: string };

/** One GROQ query. Values go in as parameters, never into the query's text. */
async function groq<T>(cred: Credential, query: string, params: Record<string, string>, fetchImpl?: FetchLike): Promise<T> {
  const search = new URLSearchParams({ query, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [`$${k}`, JSON.stringify(v)])) });
  const { result } = await serviceJson<{ result: T }>("sanity", `https://${cred.user}.api.sanity.io/v2021-06-07/data/query/${enc(cred.site ?? "production")}?${search.toString()}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
  return result;
}

/** path("*") leaves out drafts and everything else Sanity keeps private. */
const SANITY_PUBLIC = '_id in path("*") && !(_type match "system*") && !(_type match "sanity*")';
const sanityTitle = (d: SanityDoc) => [d.title, d.name, d.heading, d.label].map((t) => (typeof t === "string" ? clipText(t, 160) : null)).find(Boolean) ?? null;
const sanityRow = (d: SanityDoc) => ({ title: sanityTitle(d), type: d._type ?? null, slug: (d.slug as { current?: string } | undefined)?.current ?? null, updatedAt: d._updatedAt ?? null });

const readSanity: Reader = async (cred, { name, fetchImpl }) => {
  if (!name) {
    const data = await groq<{ types?: string[]; published?: number; recent?: SanityDoc[] }>(cred, `{"types": array::unique(*[${SANITY_PUBLIC}][0...2000]._type), "published": count(*[${SANITY_PUBLIC}]), "recent": *[${SANITY_PUBLIC}] | order(_updatedAt desc)[0...30]{_type, _updatedAt, title, name, heading, label, slug}}`, {}, fetchImpl);
    return { contentTypes: (data.types ?? []).slice(0, 60), published: data.published ?? null, ...listed("recent", (data.recent ?? []).map(sanityRow)) };
  }
  const where = `${SANITY_PUBLIC} && (_type == $q || slug.current == $q || slug.current == $path || [title, name, heading, label] match $words)`;
  const words = name.replace(/[*]/g, " ").trim();
  const docs = await groq<SanityDoc[]>(cred, `*[${where}] | order(_updatedAt desc)[0...20]`, { q: name.trim(), path: name.trim().replace(/^\/+|\/+$/g, ""), words: `${words}*` }, fetchImpl);
  return found(docs, docs.length, sanityRow, (d) => d);
};

const verifySanity: Verify = async (cred, input, fetchImpl) => {
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(cred.user ?? "")) throw invalid("sanity", "The project ID is the short code on the project's page at sanity.io/manage, such as abc12xyz.");
  const dataset = input.site?.trim() || "production";
  if (!/^[a-z0-9~][a-z0-9_~-]{0,63}$/.test(dataset)) throw invalid("sanity", "The dataset is a short lowercase name, usually production.");
  cred.site = dataset;
  const count = await groq<number>(cred, `count(*[${SANITY_PUBLIC}])`, {}, fetchImpl);
  return { accountLabel: `${dataset}: ${countLabel(Number(count) || 0, "published document", "published documents")}`, credential: cred };
};

// ---------- Storyblok ----------

const STORYBLOK_HOSTS: Record<string, string> = { eu: "api.storyblok.com", us: "api-us.storyblok.com", ca: "api-ca.storyblok.com", ap: "api-ap.storyblok.com" };

/** Storyblok sends every list to its latest version with one redirect. Followed once, and only on the same host. */
function oneHop(fetchImpl: FetchLike = (u, i) => fetch(u, i)): FetchLike {
  return async (url, init) => {
    const res = await fetchImpl(url, init);
    if (res.status < 301 || res.status > 308) return res;
    const next = new URL(res.headers.get("location") ?? "", url);
    return next.origin === new URL(url).origin && next.pathname === new URL(url).pathname ? fetchImpl(next.toString(), init) : res;
  };
}

const storyblokGet = <T>(cred: Credential, path: string, query: Record<string, string>, fetchImpl?: FetchLike) =>
  serviceJson<T>("storyblok", `https://${STORYBLOK_HOSTS[cred.site ?? "eu"] ?? STORYBLOK_HOSTS.eu}/v2/cdn/${path}?${new URLSearchParams({ ...query, token: cred.token }).toString()}`, { headers: {}, secrets: [cred.token], fetchImpl: oneHop(fetchImpl) });
type Story = { name?: string; full_slug?: string; published_at?: string; updated_at?: string; content?: Record<string, unknown> & { component?: string } };
const storyblokSpace = async (cred: Credential, fetchImpl?: FetchLike) => (await storyblokGet<{ space?: { name?: string; domain?: string } }>(cred, "spaces/me", {}, fetchImpl)).space ?? {};

const readStoryblok: Reader = async (cred, { name, fetchImpl }) => {
  const row = (s: Story) => ({ title: s.name ?? null, type: s.content?.component ?? null, path: s.full_slug ?? null, publishedAt: s.published_at ?? null });
  const list = async (query: Record<string, string>) => (await storyblokGet<{ stories?: Story[] }>(cred, "stories", { version: "published", ...query }, fetchImpl)).stories ?? [];
  if (name) {
    const path = name.trim().replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+|\/+$/g, "");
    let stories = path && !/[\s,]/.test(path) ? await list({ by_slugs: path, per_page: "3" }) : [];
    if (stories.length === 0) stories = await list({ search_term: name.trim(), per_page: "20" });
    return found(stories, stories.length, row, (s) => s.content);
  }
  const [space, stories] = await Promise.all([storyblokSpace(cred, fetchImpl), list({ per_page: "50", sort_by: "published_at:desc" })]);
  return { space: space.name ?? null, siteAddress: space.domain ?? null, ...listed("recent", stories.map(row), stories.length === 50) };
};

const verifyStoryblok: Verify = async (cred, _input, fetchImpl) => {
  const space = await firstRegion([undefined, "us", "ca", "ap"], cred, () => storyblokSpace(cred, fetchImpl));
  return { accountLabel: space.name ?? "Storyblok space", credential: cred };
};

// ---------- Prismic ----------

const prismicGet = <T>(cred: Credential, path: string, query: Record<string, string>, fetchImpl?: FetchLike) =>
  serviceJson<T>("prismic", `https://${cred.user}.cdn.${cred.site === "eu" ? "eu." : ""}prismic.io/api/v2${path}?${new URLSearchParams({ ...query, access_token: cred.token }).toString()}`, { headers: {}, secrets: [cred.token], fetchImpl });
type PrismicApi = { refs?: { ref?: string; isMasterRef?: boolean }[]; types?: Record<string, string>; languages?: { name?: string }[] };
type PrismicDoc = { uid?: string | null; type?: string; url?: string | null; slugs?: string[]; lang?: string; last_publication_date?: string; data?: Record<string, unknown> };

/** Prismic titles are rich text; the first one found names the document. */
function prismicTitle(d: PrismicDoc): string | null {
  for (const key of ["title", "name", "heading", "meta_title"]) {
    const v = d.data?.[key];
    const text = typeof v === "string" ? v : Array.isArray(v) ? (v[0] as { text?: string } | undefined)?.text : undefined;
    if (text) return clipText(text, 160);
  }
  // Without one of those, Prismic's own short name for the document.
  return clipText(d.slugs?.[0] ?? d.uid, 160);
}

const readPrismic: Reader = async (cred, { name, fetchImpl }) => {
  const api = await prismicGet<PrismicApi>(cred, "", {}, fetchImpl);
  const ref = api.refs?.find((r) => r.isMasterRef)?.ref;
  if (!ref) throw new ProviderError("prismic", 404, "Prismic has nothing published in this repository.");
  const types = api.types ?? {};
  const row = (d: PrismicDoc) => ({ title: prismicTitle(d), type: types[d.type ?? ""] ?? d.type ?? null, uid: d.uid ?? null, path: d.url ?? null, language: d.lang ?? null, publishedAt: d.last_publication_date ?? null });
  const search = (q: string, pageSize: number) =>
    prismicGet<{ results?: PrismicDoc[]; total_results_size?: number }>(cred, "/documents/search", { ref, pageSize: String(pageSize), lang: "*", orderings: "[document.last_publication_date desc]", ...(q ? { q } : {}) }, fetchImpl);
  if (!name) {
    const { results = [], total_results_size: total } = await search("", 30);
    return { contentTypes: Object.values(types).slice(0, 60), languages: (api.languages ?? []).flatMap((l) => l.name ?? []), published: total ?? null, ...listed("recent", results.map(row)) };
  }
  const type = Object.entries(types).find(([id, title]) => isSame(name, id, title))?.[0];
  // Quotes and backslashes would end the text inside Prismic's query.
  const words = name.replace(/["\\]/g, " ").trim();
  const { results = [], total_results_size: total } = await search(type ? `[[at(document.type,"${type.replace(/["\\]/g, "")}")]]` : `[[fulltext(document,"${words}")]]`, 20);
  return found(results, total ?? results.length, row, (d) => d.data);
};

const verifyPrismic: Verify = async (cred, _input, fetchImpl) => {
  const repo = (cred.user ?? "").replace(/^https?:\/\//i, "").split(/[./]/)[0].toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(repo)) throw invalid("prismic", "The repository name is the first part of its address, before .prismic.io.");
  cred.user = repo;
  const api = await firstRegion([undefined, "eu"], cred, () => prismicGet<PrismicApi>(cred, "", {}, fetchImpl));
  return { accountLabel: `${repo}: ${countLabel(Object.keys(api.types ?? {}).length, "content type", "content types")}`, credential: cred };
};

export const EXTRA_READERS: Record<ExtraProvider, Reader> = {
  circleci: readCircle,
  azuredevops: readAzureDevops,
  linode: readLinode,
  vultr: readVultr,
  hetzner: readHetzner,
  kinsta: readKinsta,
  wpengine: readWpe,
  bigcommerce: readBig,
  contentful: readContentful,
  sanity: readSanity,
  storyblok: readStoryblok,
  prismic: readPrismic,
};

export const EXTRA_VERIFY: Record<ExtraProvider, Verify> = {
  circleci: verifyCircle,
  azuredevops: verifyAzureDevops,
  linode: verifyLinode,
  vultr: verifyVultr,
  hetzner: verifyHetzner,
  kinsta: verifyKinsta,
  wpengine: verifyWpe,
  bigcommerce: verifyBig,
  contentful: verifyContentful,
  sanity: verifySanity,
  storyblok: verifyStoryblok,
  prismic: verifyPrismic,
};

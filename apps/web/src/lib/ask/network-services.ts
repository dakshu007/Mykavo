import { createHash, createHmac, randomUUID } from "node:crypto";
import { ProviderError, serviceJson, type Credential, type FetchLike, type MoreProvider } from "@/lib/ask/providers";
import { bareHost, countLabel, enc, firstAllowed, isSame, isoTime, listed, missing, named, readDns, refused, several, type Reader, type RecordRow, type Verify, type What } from "@/lib/ask/service-kit";
import { clipText } from "@/lib/ask/tool-kit";

/**
 * The sixth set of read-only services behind connected_service: OVHcloud
 * (domains, DNS, hosting), Akamai (CDN, DNS) and Harness (CI/CD).
 *
 * Fixed hosts only. OVHcloud and Akamai have four-part keys that sign each
 * request, and the secret part is never sent. Harness lists its runs with a
 * POST that only reads. Answers are built field by field: these APIs return
 * tokens, zone transfer keys and people's email addresses too.
 */
export type NetworkProvider = Extract<MoreProvider, "ovh" | "akamai" | "harness">;

export const NETWORK_READS = {
  ovh: ["domains", "dns", "site", "servers"],
  akamai: ["cdn", "dns"],
  harness: ["builds"],
} as const satisfies Record<NetworkProvider, readonly What[]>;

const invalid = (provider: NetworkProvider, message: string) => new ProviderError(provider, 400, message);
/** These list names only, so each row costs a request. */
const MAX_DETAILS = 12;

// ---------- OVHcloud ----------
// user: application key. token: application secret. team: consumer key, which holds the rights. site: region.

const OVH_HOSTS: Record<string, string> = { eu: "eu.api.ovh.com", ca: "ca.api.ovh.com", us: "api.us.ovhcloud.com" };

export function ovhSignature(secret: string, consumerKey: string, url: string, seconds: number): string {
  return `$1$${createHash("sha1").update([secret, consumerKey, "GET", url, "", seconds].join("+")).digest("hex")}`;
}

function ovh<T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<T> {
  const url = `https://${OVH_HOSTS[cred.site ?? "eu"] ?? OVH_HOSTS.eu}/1.0${path}`;
  const seconds = Math.floor(Date.now() / 1000);
  return serviceJson<T>("ovh", url, {
    headers: { "x-ovh-application": cred.user ?? "", "x-ovh-consumer": cred.team ?? "", "x-ovh-timestamp": String(seconds), "x-ovh-signature": ovhSignature(cred.token, cred.team ?? "", url, seconds) },
    secrets: [cred.token, cred.team ?? ""].filter(Boolean),
    fetchImpl,
  });
}

/** The records in a zone file, which is how OVHcloud gives a whole zone at once. */
export function zoneFileRecords(file: string): RecordRow[] {
  const rows: RecordRow[] = [];
  // A long SOA is spread over lines in brackets. It is only for DNS servers, so it goes.
  const lines = file.replace(/^[^\n;]*\bSOA\b[^(\n]*\([^)]*\).*$/gm, "").split(/\r?\n/);
  let name = "@";
  for (const line of lines) {
    if (!line.trim() || /^\s*[;$]/.test(line)) continue;
    const m = /^(\S*)\s+(?:(\d+)\s+)?(?:IN\s+)?(?:(\d+)\s+)?([A-Z][A-Z0-9]*)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    name = m[1] || name;
    const type = m[4] ?? "";
    if (type === "SOA") continue;
    const mx = type === "MX" ? /^(\d+)\s+(.+)$/.exec(m[5] ?? "") : null;
    const ttl = m[2] ?? m[3];
    rows.push({ type, name, value: mx?.[2] ?? m[5] ?? null, ...(ttl ? { ttl: Number(ttl) } : {}), ...(mx ? { priority: Number(mx[1]) } : {}) });
  }
  return rows;
}

type OvhDomain = { domain?: string; state?: string; expirationDate?: string | null; renewalState?: string; suspensionState?: string; transferLockStatus?: string; dnssecState?: string; nameServers?: { nameServer?: string }[] };
type OvhHosting = { serviceName?: string; displayName?: string | null; state?: string; offer?: string; datacenter?: string; hostingIp?: string | null; phpVersions?: { version?: string; support?: string }[]; hasCdn?: boolean | null };
type OvhAttached = { domain?: string; path?: string; ssl?: boolean | null; cdn?: string; firewall?: string; status?: string };
type OvhVps = { name?: string; displayName?: string | null; state?: string; zone?: string; offerType?: string; model?: { name?: string; disk?: number } };
const plain = (s?: string | null) => s?.replace(/_/g, " ") ?? null;

const readOvh: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") return readDns("ovh", name, await ovh<string[]>(cred, "/domain/zone", fetchImpl), (z) => z, async (z) => zoneFileRecords(await ovh<string>(cred, `/domain/zone/${enc(z)}/export`, fetchImpl)));
  if (what === "domains") {
    const names = await ovh<string[]>(cred, "/domain", fetchImpl);
    const kept = named("ovh", "domain", name, names, (d) => [d]);
    const rows = await Promise.all(kept.slice(0, MAX_DETAILS).map((d) => ovh<OvhDomain>(cred, `/domain/${enc(d)}`, fetchImpl)));
    const view = (d: OvhDomain) => ({ domain: d.domain ?? null, state: plain(d.state), expires: d.expirationDate ?? null, renewal: plain(d.renewalState) });
    if (!name) return { ...listed("domains", rows.map(view)), ...(kept.length > MAX_DETAILS ? { others: kept.slice(MAX_DETAILS, 150) } : {}) };
    const d = rows[0] ?? {};
    return { ...view(d), suspension: plain(d.suspensionState), transferLock: d.transferLockStatus ?? null, dnssec: d.dnssecState ?? null, nameServers: (d.nameServers ?? []).flatMap((n) => n.nameServer ?? []) };
  }
  if (what === "servers") {
    const names = await ovh<string[]>(cred, "/vps", fetchImpl);
    const rows = await Promise.all(names.slice(0, MAX_DETAILS).map((v) => ovh<OvhVps>(cred, `/vps/${enc(v)}`, fetchImpl)));
    return listed("servers", named("ovh", "server", name, rows, (v) => [v.name, v.displayName]).map((v) => ({ name: v.displayName || v.name || null, id: v.name ?? null, state: v.state ?? null, region: v.zone ?? null, plan: v.model?.name ?? null })), names.length > MAX_DETAILS);
  }
  const plans = await ovh<string[]>(cred, "/hosting/web", fetchImpl);
  const shown = plans.slice(0, MAX_DETAILS);
  const sites = await Promise.all(shown.map(async (p) => ({ plan: p, domains: await ovh<string[]>(cred, `/hosting/web/${enc(p)}/attachedDomain`, fetchImpl) })));
  if (!name) return listed("webHosting", sites.map((s) => ({ plan: s.plan, domains: s.domains.slice(0, 30) })), plans.length > shown.length);
  const hit = sites.find((s) => isSame(name, s.plan, ...s.domains));
  if (!hit) throw new ProviderError("ovh", 404, missing("OVHcloud", "website", name, sites.flatMap((s) => s.domains)));
  const domain = hit.domains.find((d) => isSame(name, d)) ?? hit.domains[0];
  const [h, a] = await Promise.all([ovh<OvhHosting>(cred, `/hosting/web/${enc(hit.plan)}`, fetchImpl), domain ? ovh<OvhAttached>(cred, `/hosting/web/${enc(hit.plan)}/attachedDomain/${enc(domain)}`, fetchImpl) : null]);
  return {
    plan: hit.plan,
    state: /block|bloq/i.test(h.state ?? "") ? "blocked by OVHcloud" : (h.state ?? null),
    offer: h.offer ?? null,
    address: h.hostingIp ?? null,
    php: (h.phpVersions ?? []).map((v) => `${v.version}${v.support ? ` (${plain(v.support.toLowerCase())})` : ""}`),
    ...(a ? { website: { domain: a.domain ?? null, folder: a.path ?? null, https: a.ssl ?? null, cdn: a.cdn ?? null, firewall: a.firewall ?? null, status: a.status ?? null } } : {}),
    domains: hit.domains.slice(0, 40),
  };
};

const verifyOvh: Verify = async (cred, input, fetchImpl) => {
  const region = input.site?.trim().toLowerCase() || "eu";
  if (!(region in OVH_HOSTS)) throw invalid("ovh", "The region is eu, ca or us.");
  const team = input.team?.trim();
  if (!cred.user || !team) throw invalid("ovh", "Enter all three keys: application key, application secret and consumer key.");
  Object.assign(cred, { site: region, team });
  try {
    const count = (path: string, one: string, many: string) => async () => {
      const rows = await ovh<string[]>(cred, path, fetchImpl);
      return countLabel(rows.length, one, many, rows[0]);
    };
    return { accountLabel: await firstAllowed([count("/domain", "domain", "domains"), count("/domain/zone", "DNS zone", "DNS zones"), count("/hosting/web", "hosting plan", "hosting plans"), count("/vps", "server", "servers")]), credential: cred };
  } catch (err) {
    if (refused(err)) throw new ProviderError("ovh", err.status, "OVHcloud refused the keys. Check all three, that the region is right, that they have not expired, and that they allow GET on the paths in the steps.");
    throw err;
  }
};

// ---------- Akamai ----------
// site: the API client's host. user: client token. token: client secret. team: access token.

const AKAMAI_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)?\.akamaiapis\.net$/;

/** Akamai's EdgeGrid signature for a GET. */
export function edgeGrid(cred: Credential, url: string, now: Date, nonce: string): string {
  const { host, pathname, search } = new URL(url);
  const at = now.toISOString().replace(/-/g, "").replace(/\.\d+Z$/, "+0000");
  const auth = `EG1-HMAC-SHA256 client_token=${cred.user};access_token=${cred.team};timestamp=${at};nonce=${nonce};`;
  const hmac = (key: string, text: string) => createHmac("sha256", key).update(text).digest("base64");
  return `${auth}signature=${hmac(hmac(cred.token, at), ["GET", "https", host, pathname + search, "", "", auth].join("\t"))}`;
}
function akamai<T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<T> {
  const url = new URL(`https://${cred.site}${path}`).toString();
  return serviceJson<T>("akamai", url, { headers: { authorization: edgeGrid(cred, url, new Date(), randomUUID()) }, secrets: [cred.token, cred.team ?? "", cred.user ?? ""].filter(Boolean), fetchImpl });
}

type AkamaiHostname = { cnameFrom?: string; propertyId?: string; propertyName?: string; contractId?: string; groupId?: string; latestVersion?: number; productionCnameTo?: string; stagingCnameTo?: string; productionCertType?: string };
type AkamaiActivation = { activationType?: string; propertyVersion?: number; network?: string; status?: string; submitDate?: string; note?: string };
const akamaiHostnames = async (cred: Credential, query: string, fetchImpl?: FetchLike) => {
  const { hostnames } = await akamai<{ hostnames?: { items?: AkamaiHostname[]; totalItems?: number } }>(cred, `/papi/v1/hostnames?${query}`, fetchImpl);
  return { rows: hostnames?.items ?? [], total: hostnames?.totalItems ?? hostnames?.items?.length ?? 0 };
};
type AkamaiZone = { zone?: string; type?: string };
const akamaiZones = async (cred: Credential, fetchImpl?: FetchLike) => (await akamai<{ zones?: AkamaiZone[] }>(cred, "/config-dns/v2/zones?showAll=true", fetchImpl)).zones ?? [];

const readAkamai: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    return readDns("akamai", name, await akamaiZones(cred, fetchImpl), (z) => z.zone ?? "", async (z) => {
      if (z.type === "ALIAS") throw new ProviderError("akamai", 400, `${z.zone} is an alias of another zone, so it has no records of its own.`);
      const { recordsets = [] } = await akamai<{ recordsets?: { name?: string; type?: string; ttl?: number; rdata?: string[] }[] }>(cred, `/config-dns/v2/zones/${enc(z.zone ?? "")}/recordsets?showAll=true`, fetchImpl);
      return recordsets.filter((r) => r.type !== "SOA").flatMap((r) => (r.rdata ?? []).map((value): RecordRow => ({ type: r.type ?? null, name: r.name ?? null, value, ttl: r.ttl ?? null })));
    });
  }
  const { rows, total } = await akamaiHostnames(cred, "limit=500", fetchImpl);
  const view = (h: AkamaiHostname) => ({ domain: h.cnameFrom ?? null, property: h.propertyName ?? null, pointsTo: h.productionCnameTo ?? null, ...(h.productionCnameTo ? {} : { note: "Not active in production." }) });
  if (!name) return listed("domains", rows.map(view), total > rows.length);
  const matches = (list: AkamaiHostname[]) => list.filter((h) => isSame(name, h.cnameFrom, h.propertyName));
  let kept = matches(rows);
  if (kept.length === 0 && total > rows.length) kept = matches((await akamaiHostnames(cred, `hostname=${enc(bareHost(name))}`, fetchImpl)).rows);
  const first = kept[0];
  if (!first) throw new ProviderError("akamai", 404, missing("Akamai", "domain", name, rows.map((h) => h.cnameFrom ?? "")));
  const { activations } = await akamai<{ activations?: { items?: AkamaiActivation[] } }>(cred, `/papi/v1/properties/${enc(first.propertyId ?? "")}/activations?contractId=${enc(first.contractId ?? "")}&groupId=${enc(first.groupId ?? "")}`, fetchImpl);
  const all = [...(activations?.items ?? [])].sort((a, b) => (b.submitDate ?? "").localeCompare(a.submitDate ?? ""));
  return {
    ...listed("domains", kept.map(view)),
    property: first.propertyName ?? null,
    latestVersion: first.latestVersion ?? null,
    activeInProduction: all.find((a) => a.network === "PRODUCTION" && a.status === "ACTIVE")?.propertyVersion ?? null,
    certificate: first.productionCertType ?? null,
    recentActivations: all.slice(0, 6).map((a) => ({ version: a.propertyVersion ?? null, network: a.network?.toLowerCase() ?? null, status: a.status?.toLowerCase().replace(/_/g, " ") ?? null, at: a.submitDate ?? null, note: clipText(a.note, 200) })),
  };
};

const verifyAkamai: Verify = async (cred, input, fetchImpl) => {
  const site = (input.site ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!AKAMAI_HOST.test(site)) throw invalid("akamai", "The host looks like akab-xxxx.luna.akamaiapis.net. Copy it from the credentials file.");
  const team = input.team?.trim();
  if (!cred.user || !team) throw invalid("akamai", "Enter all four parts of the credentials file.");
  Object.assign(cred, { site, team });
  const accountLabel = await firstAllowed([
    async () => {
      const { rows, total } = await akamaiHostnames(cred, "limit=5", fetchImpl);
      return countLabel(total, "domain", "domains", rows[0]?.cnameFrom);
    },
    async () => {
      const zones = await akamaiZones(cred, fetchImpl);
      return countLabel(zones.length, "DNS zone", "DNS zones", zones[0]?.zone);
    },
  ]);
  return { accountLabel, credential: cred };
};

// ---------- Harness ----------
// token: a service account's token. user: the account ID, which is usually inside the token. site: the host you sign in to.

const HARNESS_HOSTS = ["app.harness.io", "app3.harness.io", "accounts.harness.io", "accounts.eu.harness.io"];

const harness = async <T>(cred: Credential, path: string, fetchImpl?: FetchLike, body?: unknown): Promise<T | undefined> =>
  (
    await serviceJson<{ data?: T | null }>("harness", `https://${cred.site}/gateway/${path}${path.includes("?") ? "&" : "?"}accountIdentifier=${enc(cred.user ?? "")}`, {
      ...(body ? { method: "POST" as const, body: JSON.stringify(body) } : {}),
      headers: { "x-api-key": cred.token, ...(body ? { "content-type": "application/json" } : {}) },
      secrets: [cred.token],
      fetchImpl,
    })
  ).data ?? undefined;

type HarnessProject = { orgIdentifier?: string; identifier?: string; name?: string };
type HarnessFailure = { message?: string | null } | null;
type HarnessRun = { pipelineIdentifier?: string; planExecutionId?: string; name?: string; runSequence?: number; status?: string; startTs?: number; endTs?: number; failureInfo?: HarnessFailure; executionErrorInfo?: HarnessFailure; executionTriggerInfo?: { triggerType?: string } | null };
type HarnessNode = { name?: string; stepType?: string; status?: string; startTs?: number; failureInfo?: { message?: string | null; responseMessages?: { message?: string | null }[] | null } | null };
const HARNESS_FAILED = /^(Failed|Errored|Expired|ApprovalRejected)$/i;
/** These hold steps. Their failure only repeats the step's own. */
const HARNESS_GROUP = /^(PIPELINE_SECTION|STAGES_STEP|STEPS|NG_SECTION|NG_FORK|STEP_GROUP|.*_STAGE.*|.*STAGE_STEP.*|NG_EXECUTION|.*Stage.*)$/;

const harnessProjects = async (cred: Credential, fetchImpl?: FetchLike) => {
  const page = await harness<{ content?: { project?: HarnessProject }[]; totalItems?: number }>(cred, "ng/api/projects?pageIndex=0&pageSize=100", fetchImpl);
  const rows = (page?.content ?? []).flatMap((c) => c.project ?? []);
  return { rows, total: page?.totalItems ?? rows.length };
};
const harnessName = (p: HarnessProject) => `${p.orgIdentifier}/${p.identifier}`;
const scope = (p: HarnessProject) => `orgIdentifier=${enc(p.orgIdentifier ?? "")}&projectIdentifier=${enc(p.identifier ?? "")}`;
const harnessRuns = async (cred: Credential, p: HarnessProject, size: number, fetchImpl?: FetchLike) =>
  (await harness<{ content?: HarnessRun[] }>(cred, `pipeline/api/pipelines/execution/summary?${scope(p)}&page=0&size=${size}`, fetchImpl, { filterType: "PipelineExecution" }))?.content ?? [];

const readHarness: Reader = async (cred, { name, fetchImpl }) => {
  const { rows: projects, total } = await harnessProjects(cred, fetchImpl);
  // Who started a run is left out: it is a person's email address.
  const view = (r: HarnessRun) => ({ pipeline: r.name ?? r.pipelineIdentifier ?? null, run: r.runSequence ?? null, status: r.status ?? null, started: isoTime(r.startTs), ended: isoTime(r.endTs), trigger: r.executionTriggerInfo?.triggerType?.toLowerCase().replace(/_/g, " ") ?? null });
  if (!name) {
    const recent = await Promise.all(projects.slice(0, 6).map(async (p) => ({ project: harnessName(p), latest: (await harnessRuns(cred, p, 3, fetchImpl)).map(view) })));
    return { ...listed("projects", projects.map((p) => ({ name: p.name ?? null, project: harnessName(p) })), total > projects.length), recent };
  }
  const kept = named("harness", "project", name, projects, (p) => [harnessName(p), p.identifier, p.name]);
  const [p] = kept;
  if (!p || kept.length > 1) return several(kept.map(harnessName));
  const runs = await harnessRuns(cred, p, 15, fetchImpl);
  // Newest first: a pipeline whose latest finished run passed is not broken.
  const latest = new Map<string, HarnessRun>();
  for (const r of runs) if (r.endTs && !latest.has(r.pipelineIdentifier ?? "")) latest.set(r.pipelineIdentifier ?? "", r);
  const failed = [...latest.values()].find((r) => HARNESS_FAILED.test(r.status ?? ""));
  const answer = { project: harnessName(p), ...listed("recentBuilds", runs.map(view)) };
  if (!failed) return answer;
  const detail = await harness<{ executionGraph?: { nodeMap?: Record<string, HarnessNode> | null } | null }>(cred, `pipeline/api/pipelines/execution/v2/${enc(failed.planExecutionId ?? "")}?${scope(p)}&renderFullBottomGraph=true`, fetchImpl);
  const reason = (n: HarnessNode) => n.failureInfo?.message || n.failureInfo?.responseMessages?.find((m) => m.message)?.message || null;
  const nodes = Object.values(detail?.executionGraph?.nodeMap ?? {}).filter((n) => HARNESS_FAILED.test(n.status ?? "")).sort((a, b) => (a.startTs ?? 0) - (b.startTs ?? 0));
  const steps = nodes.filter((n) => !HARNESS_GROUP.test(n.stepType ?? ""));
  return {
    ...answer,
    latestFailure: { ...view(failed), error: clipText(failed.failureInfo?.message || failed.executionErrorInfo?.message, 600), failedSteps: (steps.length ? steps : nodes).slice(0, 3).map((n) => ({ step: n.name ?? null, type: n.stepType ?? null, reason: clipText(reason(n), 1_200) })) },
  };
};

const verifyHarness: Verify = async (cred, input, fetchImpl) => {
  const site = (input.site?.trim().toLowerCase() || "app.harness.io").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!HARNESS_HOSTS.includes(site)) throw invalid("harness", `The address is one of: ${HARNESS_HOSTS.join(", ")}.`);
  // "sat.<account>.<token id>.<secret>": older tokens leave the account out.
  const parts = cred.token.split(".");
  const account = cred.user || (parts.length === 4 ? parts[1] : undefined);
  if (!account || !/^[\w-]{5,64}$/.test(account)) throw invalid("harness", "Enter the account ID too. It is the code after /account/ in Harness's address bar.");
  Object.assign(cred, { site, user: account });
  const { rows, total } = await harnessProjects(cred, fetchImpl);
  return { accountLabel: countLabel(total, "project", "projects", rows[0]?.name), credential: cred };
};

export const isNetworkProvider = (p: MoreProvider): p is NetworkProvider => p in NETWORK_READS;
export const NETWORK_READERS: Record<NetworkProvider, Reader> = { ovh: readOvh, akamai: readAkamai, harness: readHarness };
export const NETWORK_VERIFY: Record<NetworkProvider, Verify> = { ovh: verifyOvh, akamai: verifyAkamai, harness: verifyHarness };

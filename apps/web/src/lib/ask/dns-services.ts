import { createHmac } from "node:crypto";
import { ProviderError, serviceJson, type Credential, type FetchLike, type MoreProvider } from "@/lib/ask/providers";
import { basic, bearer, countLabel, enc, firstAllowed, listed, named, readDns, refused, type Reader, type RecordRow, type Verify, type What } from "@/lib/ask/service-kit";

/**
 * The fourth set of read-only services behind connected_service, for
 * domains, DNS and CDN: Hostinger, GoDaddy, NS1, KeyCDN, Gcore, DNS Made Easy.
 *
 * Only GET requests, on fixed hosts, and answers built field by field: these
 * APIs return a zone's TLS private key, signing secrets, dynamic DNS
 * passwords and contact addresses next to what Kavo needs. A domain's
 * transfer code has its own address at some of them, which is never called.
 */
export type DnsProvider = Extract<MoreProvider, "hostinger" | "godaddy" | "ns1" | "keycdn" | "gcore" | "dnsmadeeasy">;

export const DNS_READS = {
  hostinger: ["site", "domains", "dns", "servers"],
  godaddy: ["domains", "dns"],
  ns1: ["dns"],
  keycdn: ["cdn"],
  gcore: ["cdn", "dns"],
  dnsmadeeasy: ["dns"],
} as const satisfies Record<DnsProvider, readonly What[]>;

const plainName = (name?: string | null) => name?.replace(/\.$/, "") ?? null;
/** "Only part of it" when a service has more pages than Kavo reads. */
const cutNote = (more: boolean) => (more ? { more: "There are more than Kavo read. Give a name to look for one." } : {});

// ---------- Hostinger ----------

const hostinger = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) => serviceJson<T>("hostinger", `https://developers.hostinger.com/api/${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type HostingerDomain = { domain?: string | null; type?: string; status?: string; expires_at?: string | null };
type HostingerSite = { domain?: string; is_enabled?: boolean; website_type?: string | null; parent_domain?: string | null; created_at?: string };
const hostingerDomains = async (cred: Credential, fetchImpl?: FetchLike) => (await hostinger<HostingerDomain[]>(cred, "domains/v1/portfolio", fetchImpl)).filter((d) => d.domain);
const hostingerSites = async (cred: Credential, fetchImpl?: FetchLike) => (await hostinger<{ data?: HostingerSite[]; meta?: { total?: number } }>(cred, "hosting/v1/websites?per_page=100", fetchImpl));

const readHostinger: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    type Row = { name?: string; type?: string; ttl?: number; records?: { content?: string; is_disabled?: boolean }[] };
    return readDns("hostinger", name, await hostingerDomains(cred, fetchImpl), (d) => d.domain ?? "", async (d) =>
      (await hostinger<Row[]>(cred, `dns/v1/zones/${enc(d.domain ?? "")}`, fetchImpl)).flatMap((r) => (r.records ?? []).map((v): RecordRow => ({ type: r.type ?? null, name: r.name ?? null, value: `${v.content ?? ""}${v.is_disabled ? " (switched off)" : ""}`, ttl: r.ttl ?? null }))));
  }
  if (what === "servers") {
    type Vps = { hostname?: string | null; plan?: string | null; state?: string; ipv4?: { address?: string }[] | null; created_at?: string };
    const rows = await hostinger<Vps[]>(cred, "vps/v1/virtual-machines", fetchImpl);
    return listed("servers", named("hostinger", "server", name, rows, (v) => [v.hostname, ...(v.ipv4 ?? []).map((a) => a.address)]).map((v) => ({ name: v.hostname ?? null, state: v.state ?? null, plan: v.plan ?? null, address: v.ipv4?.[0]?.address ?? null })));
  }
  if (what === "domains") {
    const kept = named("hostinger", "domain", name, await hostingerDomains(cred, fetchImpl), (d) => [d.domain]);
    if (!name) return listed("domains", kept.map((d) => ({ domain: d.domain, status: d.status ?? null, expires: d.expires_at ?? null })));
    type Detail = { status?: string; message?: string | null; is_locked?: boolean; name_servers?: Record<string, string | null> | null; expires_at?: string | null };
    const d = await hostinger<Detail>(cred, `domains/v1/portfolio/${enc(kept[0]?.domain ?? "")}`, fetchImpl);
    return { domain: kept[0]?.domain, status: d.status ?? null, message: d.message ?? null, locked: d.is_locked ?? null, expires: d.expires_at ?? null, nameServers: Object.values(d.name_servers ?? {}).filter(Boolean) };
  }
  const { data = [], meta } = await hostingerSites(cred, fetchImpl);
  const kept = named("hostinger", "website", name, data, (s) => [s.domain]);
  return listed("websites", kept.map((s) => ({ domain: s.domain ?? null, running: s.is_enabled ?? null, ...(s.is_enabled === false ? { note: "Hostinger has suspended this website." } : {}), type: s.website_type ?? null, partOf: s.parent_domain ?? null })), !name && (meta?.total ?? 0) > data.length);
};

const verifyHostinger: Verify = async (cred, _input, fetchImpl) => ({
  accountLabel: await firstAllowed([
    async () => {
      const domains = await hostingerDomains(cred, fetchImpl);
      return countLabel(domains.length, "domain", "domains", domains[0]?.domain);
    },
    async () => {
      const { data = [] } = await hostingerSites(cred, fetchImpl);
      return countLabel(data.length, "website", "websites", data[0]?.domain);
    },
  ]),
  credential: cred,
});

// ---------- GoDaddy ----------

const GODADDY = "https://api.godaddy.com";
const godaddy = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) => serviceJson<T>("godaddy", `${GODADDY}${path}`, { headers: bearer(cred), secrets: [cred.token], fetchImpl });
type GodaddyDomain = { domain?: string; status?: string; expiresAt?: string; autoRenew?: boolean; nameServers?: string[] };

async function godaddyDomains(cred: Credential, fetchImpl?: FetchLike): Promise<{ rows: GodaddyDomain[]; more: boolean }> {
  const rows: GodaddyDomain[] = [];
  const list = "/v3/domains/domain-names?";
  let next: string | undefined = `${list}pageSize=200`;
  for (let page = 0; next && page < 5; page++) {
    const answer: { items?: GodaddyDomain[]; links?: { rel?: string; href?: string }[] } = await godaddy(cred, next, fetchImpl);
    rows.push(...(answer.items ?? []));
    const href = answer.links?.find((l) => l.rel === "next")?.href;
    next = href?.startsWith(list) ? href : undefined;
  }
  return { rows, more: Boolean(next) };
}

const readGodaddy: Reader = async (cred, { what, name, fetchImpl }) => {
  const { rows, more } = await godaddyDomains(cred, fetchImpl);
  if (what === "dns") {
    type Row = { name?: string; type?: string; data?: string; ttl?: number; priority?: number };
    let cut = false;
    const answer = await readDns("godaddy", name, rows, (d) => d.domain ?? "", async (d) => {
      const out: Row[] = [];
      for (let page = 1; page <= 3; page++) {
        const { items = [], totalPages = 1 } = await godaddy<{ items?: Row[]; totalPages?: number }>(cred, `/v3/domains/zones/${enc(d.domain ?? "")}/dns-records?page=${page}&pageSize=100&totalRequired=true`, fetchImpl);
        out.push(...items);
        cut = page < totalPages;
        if (!cut) break;
      }
      return out.map((r): RecordRow => ({ type: r.type ?? null, name: r.name ?? null, value: r.data ?? null, ttl: r.ttl ?? null, ...(r.priority !== undefined ? { priority: r.priority } : {}) }));
    });
    return { ...answer, ...(cut ? { more: "This domain has more than 300 records. Only the first 300 were read." } : {}) };
  }
  const kept = named("godaddy", "domain", name, rows, (d) => [d.domain]);
  return { ...listed("domains", kept.map((d) => ({ domain: d.domain ?? null, status: d.status ?? null, expires: d.expiresAt ?? null, autoRenew: d.autoRenew ?? null, nameServers: d.nameServers ?? [] }))), ...cutNote(more) };
};

const verifyGodaddy: Verify = async (cred, _input, fetchImpl) => {
  try {
    const { rows } = await godaddyDomains(cred, fetchImpl);
    return { accountLabel: countLabel(rows.length, "domain", "domains", rows[0]?.domain), credential: cred };
  } catch (err) {
    if (!refused(err)) throw err;
    throw new ProviderError("godaddy", err.status, err.status === 401
      ? "GoDaddy refused the token. Create a personal access token: the older API key and secret do not work here."
      : "The token works, but it can't read domains. Give it the domains.domain:read permission. GoDaddy also needs the account to own at least one domain.");
  }
};

// ---------- NS1 ----------

const ns1 = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) => serviceJson<T>("ns1", `https://api.nsone.net/v1/${path}`, { headers: { "x-nsone-key": cred.token }, secrets: [cred.token], fetchImpl });
type Ns1Zone = { zone?: string; name?: string };
const ns1Zones = (cred: Credential, fetchImpl?: FetchLike) => ns1<Ns1Zone[]>(cred, "zones", fetchImpl);

const readNs1: Reader = async (cred, { name, fetchImpl }) => {
  let nameServers: string[] = [];
  const answer = await readDns("ns1", name, await ns1Zones(cred, fetchImpl), (z) => z.zone ?? "", async (z) => {
    type Full = { dns_servers?: string[]; records?: { domain?: string; type?: string; ttl?: number; short_answers?: string[] }[] };
    const full = await ns1<Full>(cred, `zones/${enc(z.name ?? z.zone ?? "")}`, fetchImpl);
    nameServers = full.dns_servers ?? [];
    return (full.records ?? []).flatMap((r) => (r.short_answers?.length ? r.short_answers : [null]).map((value): RecordRow => ({ type: r.type ?? null, name: plainName(r.domain), value, ttl: r.ttl ?? null })));
  });
  return name ? { ...answer, nameServers } : answer;
};

const verifyNs1: Verify = async (cred, _input, fetchImpl) => {
  const zones = await ns1Zones(cred, fetchImpl);
  return { accountLabel: countLabel(zones.length, "zone", "zones", zones[0]?.zone), credential: cred };
};

// ---------- KeyCDN ----------

type KeycdnZone = { id?: string; name?: string; status?: string; type?: string; originurl?: string; sslcert?: string; forcessl?: string; http2?: string; expire?: string; cachemaxexpire?: string; cacheignorecachecontrol?: string; cacheignorequerystring?: string };
async function keycdn<T>(cred: Credential, path: string, fetchImpl?: FetchLike): Promise<T | undefined> {
  const answer = await serviceJson<{ status?: string; description?: string; data?: T }>("keycdn", `https://api.keycdn.com/${path}`, { headers: basic(cred.token, ""), secrets: [cred.token, Buffer.from(`${cred.token}:`).toString("base64")], fetchImpl });
  // Some failures come back as a normal answer.
  if (answer.status !== "success") throw new ProviderError("keycdn", 502, "KeyCDN could not answer that. Try again in a minute.");
  return answer.data;
}
const keycdnZones = async (cred: Credential, fetchImpl?: FetchLike) => (await keycdn<{ zones?: KeycdnZone[] }>(cred, "zones.json", fetchImpl))?.zones ?? [];

const readKeycdn: Reader = async (cred, { name, fetchImpl }) => {
  const [zones, aliases] = await Promise.all([
    keycdnZones(cred, fetchImpl),
    keycdn<{ zonealiases?: { zone_id?: string; name?: string }[] }>(cred, "zonealiases.json", fetchImpl).then((d) => d?.zonealiases ?? []).catch(() => []),
  ]);
  const hosts = (z: KeycdnZone) => aliases.filter((a) => String(a.zone_id) === String(z.id)).map((a) => a.name ?? "");
  return listed("zones", named("keycdn", "zone", name, zones, (z) => [z.name, ...hosts(z), z.originurl]).map((z) => ({
    name: z.name ?? null,
    status: z.status ?? null,
    type: z.type ?? null,
    domains: hosts(z),
    origin: z.originurl ?? null,
    certificate: z.sslcert ?? null,
    forceHttps: z.forcessl ?? null,
    ...(name ? { cacheMinutes: z.expire ?? null, longestCacheMinutes: z.cachemaxexpire ?? null, ignoresOriginCacheControl: z.cacheignorecachecontrol ?? null, ignoresQueryString: z.cacheignorequerystring ?? null } : {}),
  })));
};

const verifyKeycdn: Verify = async (cred, _input, fetchImpl) => {
  const zones = await keycdnZones(cred, fetchImpl);
  return { accountLabel: countLabel(zones.length, "zone", "zones", zones[0]?.name), credential: cred };
};

// ---------- Gcore ----------

const gcore = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) => serviceJson<T>("gcore", `https://api.gcore.com/${path}`, { headers: { authorization: `APIKey ${cred.token}` }, secrets: [cred.token], fetchImpl });
type GcoreResource = { cname?: string; status?: string; enabled?: boolean; suspended?: boolean; originGroup?: number; originProtocol?: string; secondaryHostnames?: string[]; sslEnabled?: boolean };
async function gcoreResources(cred: Credential, fetchImpl?: FetchLike): Promise<GcoreResource[]> {
  const answer = await gcore<GcoreResource[] | { results?: GcoreResource[] }>(cred, "cdn/resources?limit=200&offset=0", fetchImpl);
  return Array.isArray(answer) ? answer : (answer.results ?? []);
}
type GcoreZone = { name?: string; enabled?: boolean };
const gcoreZones = async (cred: Credential, fetchImpl?: FetchLike) => (await gcore<{ zones?: GcoreZone[] }>(cred, "dns/v2/zones?limit=200&offset=0", fetchImpl)).zones ?? [];

const readGcore: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "dns") {
    type Set = { name?: string; type?: string; ttl?: number; resource_records?: { content?: (string | number)[]; enabled?: boolean }[] };
    return readDns("gcore", name, await gcoreZones(cred, fetchImpl), (z) => plainName(z.name) ?? "", async (z) =>
      ((await gcore<{ rrsets?: Set[] }>(cred, `dns/v2/zones/${enc(z.name ?? "")}/rrsets?limit=300&offset=0`, fetchImpl)).rrsets ?? []).flatMap((r) =>
        (r.resource_records ?? []).map((v): RecordRow => ({ type: r.type ?? null, name: plainName(r.name), value: `${(v.content ?? []).join(" ")}${v.enabled === false ? " (switched off)" : ""}`, ttl: r.ttl ?? null }))));
  }
  const kept = named("gcore", "CDN resource", name, await gcoreResources(cred, fetchImpl), (r) => [r.cname, ...(r.secondaryHostnames ?? [])]);
  return listed("resources", await Promise.all(kept.map(async (r) => {
    const origins = name && r.originGroup ? await gcore<{ sources?: { source?: string; backup?: boolean; enabled?: boolean }[] }>(cred, `cdn/origin_groups/${Number(r.originGroup)}`, fetchImpl).catch(() => null) : null;
    return { domain: r.cname ?? null, status: r.status ?? null, enabled: r.enabled ?? null, suspended: r.suspended ?? null, otherDomains: r.secondaryHostnames ?? [], https: r.sslEnabled ?? null, toOrigin: r.originProtocol ?? null, ...(origins ? { origins: (origins.sources ?? []).map((s) => ({ address: s.source ?? null, backup: s.backup ?? null, enabled: s.enabled ?? null })) } : {}) };
  })));
};

const verifyGcore: Verify = async (cred, _input, fetchImpl) => {
  cred.token = cred.token.replace(/^APIKey /i, "");
  return {
    accountLabel: await firstAllowed([
      async () => {
        const rows = await gcoreResources(cred, fetchImpl);
        // An account may use only its DNS.
        if (rows.length === 0) return countLabel((await gcoreZones(cred, fetchImpl).catch(() => [])).length, "DNS zone", "DNS zones");
        return countLabel(rows.length, "CDN resource", "CDN resources", rows[0]?.cname);
      },
      async () => {
        const zones = await gcoreZones(cred, fetchImpl);
        return countLabel(zones.length, "DNS zone", "DNS zones", zones[0]?.name);
      },
    ]),
    credential: cred,
  };
};

// ---------- DNS Made Easy ----------
// token: the secret key, which signs each request and is never sent. user: the API key.

const dnsme = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) => {
  const date = new Date().toUTCString();
  return serviceJson<T>("dnsmadeeasy", `https://api.dnsmadeeasy.com/V2.0/dns/managed/${path}`, {
    headers: { "x-dnsme-apikey": cred.user ?? "", "x-dnsme-requestdate": date, "x-dnsme-hmac": createHmac("sha1", cred.token).update(date).digest("hex") },
    secrets: [cred.token, cred.user ?? ""],
    fetchImpl,
  });
};
type DnsmePage<T> = { data?: T[]; totalPages?: number };
type DnsmeDomain = { id?: number; name?: string };
const dnsmeDomains = (cred: Credential, fetchImpl?: FetchLike) => dnsme<DnsmePage<DnsmeDomain>>(cred, "", fetchImpl);

const readDnsme: Reader = async (cred, { name, fetchImpl }) => {
  const { data = [], totalPages = 1 } = await dnsmeDomains(cred, fetchImpl);
  let more = totalPages > 1;
  const answer = await readDns("dnsmadeeasy", name, data, (d) => d.name ?? "", async (d) => {
    type Row = { name?: string; type?: string; value?: string; ttl?: number; mxLevel?: number; failed?: boolean };
    const records = await dnsme<DnsmePage<Row>>(cred, `${Number(d.id)}/records`, fetchImpl);
    more = (records.totalPages ?? 1) > 1;
    return (records.data ?? []).map((r): RecordRow => ({ type: r.type ?? null, name: r.name || "@", value: `${r.value ?? ""}${r.failed ? " (its monitor says it is down)" : ""}`, ttl: r.ttl ?? null, ...(r.mxLevel !== undefined ? { priority: r.mxLevel } : {}) }));
  });
  return { ...answer, ...(more ? { more: "DNS Made Easy has more than it sent, so this is only the first part." } : {}) };
};

const verifyDnsme: Verify = async (cred, _input, fetchImpl) => {
  if (!cred.user) throw new ProviderError("dnsmadeeasy", 400, "Enter both the API key and the secret key.");
  try {
    const { data = [] } = await dnsmeDomains(cred, fetchImpl);
    return { accountLabel: countLabel(data.length, "domain", "domains", data[0]?.name), credential: cred };
  } catch (err) {
    if (err instanceof ProviderError && (refused(err) || (err.status >= 300 && err.status < 400))) throw new ProviderError("dnsmadeeasy", 401, "DNS Made Easy refused the keys. Check that both are copied whole, and in the right boxes.");
    throw err;
  }
};

export const isDnsProvider = (p: MoreProvider): p is DnsProvider => p in DNS_READS;
export const DNS_READERS: Record<DnsProvider, Reader> = { hostinger: readHostinger, godaddy: readGodaddy, ns1: readNs1, keycdn: readKeycdn, gcore: readGcore, dnsmadeeasy: readDnsme };
export const DNS_VERIFY: Record<DnsProvider, Verify> = { hostinger: verifyHostinger, godaddy: verifyGodaddy, ns1: verifyNs1, keycdn: verifyKeycdn, gcore: verifyGcore, dnsmadeeasy: verifyDnsme };

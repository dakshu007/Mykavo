import type { NfSite } from "@/lib/ask/provider-tools";
import type { GlProject, RenderService, VercelProject, WfSite } from "@/lib/ask/platform-tools";
import { label, providerFetch, vercelPath, type Credential, type FetchLike, type FixedProvider } from "@/lib/ask/providers";
import { hostOf } from "@/lib/ask/tool-kit";

/**
 * Everything a connected token can see, read page by page with a limit, and
 * the error for something it can't see: what it CAN see, and that it may
 * belong to another account.
 */

export interface Listed<T> {
  rows: T[];
  /** true when the list was cut at the page limit, so there may be more. */
  more: boolean;
}

/**
 * Reads pages until one is short, adds nothing new, or `maxPages` is reached.
 * `read` gets the page number (from 1) and the last row of the page before.
 */
export async function readPages<T>(
  opts: { size: number; maxPages: number; id: (row: T) => string | number },
  read: (page: number, last: T | undefined) => Promise<T[] | null | undefined>,
): Promise<Listed<T>> {
  const rows: T[] = [];
  const seen = new Set<string | number>();
  for (let page = 1; page <= opts.maxPages; page++) {
    const got = await read(page, rows[rows.length - 1]);
    const batch = Array.isArray(got) ? got : [];
    const fresh = batch.filter((r) => !seen.has(opts.id(r)));
    for (const r of fresh) {
      seen.add(opts.id(r));
      rows.push(r);
    }
    if (batch.length < opts.size || fresh.length === 0) return { rows, more: false };
  }
  return { rows, more: true };
}

export interface CfZone {
  id: string;
  name: string;
  status: string;
  plan?: { name?: string };
  name_servers?: string[];
}

export function cloudflareZones(token: string, fetchImpl?: FetchLike): Promise<Listed<CfZone>> {
  return readPages<CfZone>({ size: 50, maxPages: 10, id: (z) => z.id ?? z.name }, async (page) =>
    (await providerFetch<{ result?: CfZone[] | null }>("cloudflare", token, `/zones?per_page=50&page=${page}`, { fetchImpl })).result,
  );
}

/** The zone a domain or subdomain belongs to: shop.example.com is in the zone example.com. */
export async function findCloudflareZone(token: string, domain: string, fetchImpl?: FetchLike): Promise<CfZone | null> {
  const labels = hostOf(domain).replace(/^www\./, "").split(".");
  // The closest zone wins; at most four parents are tried.
  const names = labels.slice(0, -1).map((_, i) => labels.slice(i).join(".")).slice(-5);
  for (const name of names) {
    const zones = await providerFetch<{ result?: CfZone[] | null }>("cloudflare", token, `/zones?name=${encodeURIComponent(name)}`, { fetchImpl });
    const zone = zones.result?.find((z) => z.name.toLowerCase() === name);
    if (zone) return zone;
  }
  return null;
}

export function netlifySites(token: string, fetchImpl?: FetchLike): Promise<Listed<NfSite>> {
  return readPages<NfSite>({ size: 100, maxPages: 10, id: (s) => s.id ?? s.name }, (page) =>
    providerFetch<NfSite[]>("netlify", token, `/sites?filter=all&per_page=100&page=${page}`, { fetchImpl }),
  );
}

export interface GhRepo {
  full_name: string;
  default_branch: string;
  private: boolean;
}

export function githubRepos(token: string, fetchImpl?: FetchLike): Promise<Listed<GhRepo>> {
  return readPages<GhRepo>({ size: 100, maxPages: 3, id: (r) => r.full_name }, (page) =>
    providerFetch<GhRepo[]>("github", token, `/user/repos?per_page=100&sort=updated&page=${page}`, { fetchImpl }),
  );
}

export function gitlabProjects(token: string, fetchImpl?: FetchLike): Promise<Listed<GlProject>> {
  return readPages<GlProject>({ size: 100, maxPages: 3, id: (p) => p.path_with_namespace }, (page) =>
    providerFetch<GlProject[]>("gitlab", token, `/projects?membership=true&simple=true&per_page=100&order_by=last_activity_at&page=${page}`, { fetchImpl }),
  );
}

export function renderServices(token: string, fetchImpl?: FetchLike): Promise<Listed<RenderService>> {
  type Row = { service?: RenderService; cursor?: string };
  return readPages<Row>({ size: 100, maxPages: 10, id: (r) => r.service?.id ?? r.cursor ?? "" }, (_, last) =>
    providerFetch<Row[]>("render", token, `/services?limit=100${last?.cursor ? `&cursor=${encodeURIComponent(last.cursor)}` : ""}`, { fetchImpl }),
  ).then(({ rows, more }) => ({ rows: rows.flatMap((r) => (r.service ? [r.service] : [])), more }));
}

/** Webflow returns every site a token covers in one answer. */
export async function webflowSites(token: string, fetchImpl?: FetchLike): Promise<WfSite[]> {
  return (await providerFetch<{ sites?: WfSite[] }>("webflow", token, "/sites", { fetchImpl })).sites ?? [];
}

export async function vercelProjects(cred: Credential, fetchImpl?: FetchLike): Promise<Listed<VercelProject>> {
  type Page = { projects?: VercelProject[]; pagination?: { next?: string | number | null } };
  const rows = new Map<string, VercelProject>();
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const data = await providerFetch<Page | VercelProject[]>("vercel", cred.token, vercelPath(`/v10/projects?limit=100${cursor}`, cred.team), { fetchImpl });
    const { projects = [], pagination } = Array.isArray(data) ? { projects: data, pagination: undefined } : data;
    const before = rows.size;
    for (const p of projects) rows.set(p.id, p);
    const next = pagination?.next;
    if (!next || rows.size === before) return { rows: [...rows.values()], more: false };
    // `next` is the time to read older projects from, or a continuation token.
    cursor = /^\d+$/.test(String(next)) ? `&until=${next}` : `&from=${encodeURIComponent(String(next))}`;
  }
  return { rows: [...rows.values()], more: true };
}

/** Rows for an answer, cut to `max` with the total when there are more. */
export function shownRows<T, R>(key: string, list: Listed<T>, view: (row: T) => R, max = 50): Record<string, unknown> {
  const { rows, more } = list;
  return {
    [key]: rows.slice(0, max).map(view),
    ...(rows.length > max || more
      ? { total: more ? `at least ${rows.length}` : rows.length, note: `Only the first ${Math.min(max, rows.length)} are listed. Any other can be looked up by name.` }
      : {}),
  };
}

const NOUNS: Record<FixedProvider, [one: string, many: string]> = {
  cloudflare: ["domain", "domains"],
  netlify: ["site", "sites"],
  github: ["repository", "repositories"],
  vercel: ["project", "projects"],
  gitlab: ["project", "projects"],
  webflow: ["site", "sites"],
  render: ["service", "services"],
};

/** Why a token of each service may not see something its owner can. */
const LIMITS: Record<FixedProvider, string> = {
  cloudflare: "The token may also be limited to some of the account's domains.",
  netlify: "If its team signs in with SAML, the token must also be allowed to access that team.",
  github: "A fine-grained token covers one resource owner and only the repositories chosen for it.",
  vercel: "This connection reads one Vercel team or personal account, so a project in another team needs a token scoped to that team.",
  gitlab: "A project access token covers one project.",
  webflow: "A Webflow token covers one site.",
  render: "A Render API key can be limited to one workspace.",
};

const MAX_NAMES = 15;

async function visibleNames(provider: FixedProvider, cred: Credential, fetchImpl?: FetchLike): Promise<Listed<string>> {
  const names = <T>(list: Listed<T>, name: (row: T) => string): Listed<string> => ({ rows: list.rows.map(name), more: list.more });
  switch (provider) {
    case "cloudflare":
      return names(await cloudflareZones(cred.token, fetchImpl), (z) => z.name);
    case "netlify":
      return names(await netlifySites(cred.token, fetchImpl), (s) => (s.custom_domain ? `${s.name} (${s.custom_domain})` : s.name));
    case "github":
      return names(await githubRepos(cred.token, fetchImpl), (r) => r.full_name);
    case "gitlab":
      return names(await gitlabProjects(cred.token, fetchImpl), (p) => p.path_with_namespace);
    case "vercel":
      return names(await vercelProjects(cred, fetchImpl), (p) => p.name);
    case "render":
      return names(await renderServices(cred.token, fetchImpl), (s) => s.name);
    case "webflow":
      return { rows: (await webflowSites(cred.token, fetchImpl)).map((s) => s.displayName ?? s.shortName ?? s.id), more: false };
  }
}

/** "It can see 2 sites: a, b. ..." for a thing the token can't see. Never throws, never includes the token. */
export async function whatTokenSees(provider: FixedProvider, cred: Credential, query: string, fetchImpl?: FetchLike): Promise<string> {
  const [one, many] = NOUNS[provider];
  let sees: string;
  try {
    const { rows, more } = await visibleNames(provider, cred, fetchImpl);
    // Names close to what was asked come first, so a near miss is never cut off.
    const stem = (query.includes("/") && !query.includes("://") ? (query.split("/").pop() ?? "") : (hostOf(query).replace(/^www\./, "").split(".")[0] ?? "")).toLowerCase();
    const near = (n: string) => stem.length >= 3 && n.toLowerCase().includes(stem);
    const sorted = [...rows.filter(near), ...rows.filter((n) => !near(n))];
    const listed = sorted.slice(0, MAX_NAMES).map((n) => n.slice(0, 100)).join(", ");
    const left = rows.length - Math.min(rows.length, MAX_NAMES);
    sees =
      rows.length === 0
        ? `It can't see any ${many}.`
        : `It can see ${more ? "at least " : ""}${rows.length} ${rows.length === 1 ? one : many}: ${listed}${left > 0 ? ` and ${left} more` : ""}.`;
  } catch {
    sees = `Kavo could not list the ${many} it can see.`;
  }
  return `${sees} If the right one is missing, the token may belong to a different ${label(provider)} account: reconnect ${label(provider)} with a token from the account that owns it. ${LIMITS[provider]}`;
}

/** The error for a site, project, service, domain or repository the token can't see. */
export async function noMatch(provider: FixedProvider, cred: Credential, query: string, fetchImpl?: FetchLike): Promise<string> {
  return `No ${label(provider)} ${NOUNS[provider][0]} matching "${query}" for the connected token. ${await whatTokenSees(provider, cred, query, fetchImpl)}`;
}

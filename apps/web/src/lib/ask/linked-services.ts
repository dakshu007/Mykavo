import { ProviderError, providerFetch, type Credential } from "@/lib/ask/providers";
import { enc, isSame, listed, logTail, missing, refused } from "@/lib/ask/service-kit";
import { clipText, credentialOf, fail, notConnected, ok, type ProviderToolResult, type ToolCtx } from "@/lib/ask/tool-kit";

/**
 * Services read through a connection the customer already has:
 *   Cloudflare Pages and Workers with the Cloudflare token, GitHub Pages with
 *   the GitHub token. Each needs one more read permission on that token, and
 *   says which when it is missing.
 *
 * Cloudflare returns a Pages project's environment variables and the author's
 * email next to what Kavo needs. Neither is passed on.
 */

// ---------- Cloudflare Pages and Workers ----------

type Stage = { name?: string; status?: string };
type PagesDeploy = { id?: string; short_id?: string; environment?: string; created_on?: string; url?: string; latest_stage?: Stage; is_skipped?: boolean; deployment_trigger?: { metadata?: { branch?: string; commit_hash?: string; commit_message?: string } } };
type PagesProject = { name?: string; subdomain?: string; domains?: string[]; production_branch?: string; source?: { type?: string; config?: { owner?: string; repo_name?: string } }; canonical_deployment?: PagesDeploy | null; latest_deployment?: PagesDeploy | null };
type Script = { id?: string; modified_on?: string };

const PERMISSION = { pages: "Account > Cloudflare Pages > Read", workers: "Account > Workers Scripts > Read" };

function cloudflareClient(cred: Credential, ctx: ToolCtx) {
  return async <T>(path: string) => (await providerFetch<{ result?: T | null }>("cloudflare", cred.token, path, { fetchImpl: ctx.fetchImpl })).result ?? null;
}
type CfGet = ReturnType<typeof cloudflareClient>;

/** The accounts behind the token: the owners of its domains, and any it can list. */
async function accounts(get: CfGet): Promise<string[]> {
  const [zones, direct] = await Promise.all([
    get<{ account?: { id?: string } }[]>("/zones?per_page=50").catch(() => null),
    get<{ id?: string }[]>("/accounts?per_page=20").catch(() => null),
  ]);
  const ids = [...(direct ?? []).map((a) => a.id), ...(zones ?? []).map((z) => z.account?.id)].filter((id): id is string => !!id && /^[a-f0-9]{32}$/i.test(id));
  return [...new Set(ids)].slice(0, 5);
}

/** The same list from every account. Refused by all of them means the permission is missing. */
async function perAccount<T>(ids: string[], read: (account: string) => Promise<T[] | null>): Promise<{ account: string; row: T }[]> {
  const lists = await Promise.all(ids.map(async (account) => {
    try {
      return { rows: ((await read(account)) ?? []).map((row) => ({ account, row })), error: null };
    } catch (err) {
      if (!refused(err)) throw err;
      return { rows: [], error: err };
    }
  }));
  const error = lists.find((l) => l.error)?.error;
  if (error && lists.every((l) => l.error)) throw error;
  return lists.flatMap((l) => l.rows);
}

const stageOf = (d?: PagesDeploy | null) => (d?.is_skipped ? "skipped" : d?.latest_stage ? `${d.latest_stage.name ?? "deploy"}: ${d.latest_stage.status ?? "unknown"}` : null);
const deployView = (d: PagesDeploy) => ({
  environment: d.environment ?? null,
  stage: stageOf(d),
  branch: d.deployment_trigger?.metadata?.branch ?? null,
  sha: d.deployment_trigger?.metadata?.commit_hash?.slice(0, 7) ?? null,
  commit: clipText(d.deployment_trigger?.metadata?.commit_message?.split("\n")[0], 120),
  at: d.created_on ?? null,
  url: d.url ?? null,
});

async function pages(get: CfGet, ids: string[], name?: string): Promise<unknown> {
  const found = await perAccount(ids, (a) => get<PagesProject[]>(`/accounts/${a}/pages/projects`));
  const view = (p: PagesProject) => ({
    project: p.name ?? null,
    domains: p.domains ?? [],
    productionBranch: p.production_branch ?? null,
    repo: p.source?.config?.repo_name ? `${p.source.config.owner ?? ""}/${p.source.config.repo_name}` : null,
    live: p.canonical_deployment ? deployView(p.canonical_deployment) : null,
  });
  if (!name) return listed("projects", found.map(({ row }) => ({ ...view(row), latest: stageOf(row.latest_deployment) })));
  const hit = found.find(({ row }) => isSame(name, row.name, row.subdomain, ...(row.domains ?? [])));
  if (!hit?.row.name) throw new ProviderError("cloudflare", 404, missing("Cloudflare Pages", "project", name, found.map(({ row }) => row.name ?? "")));
  const base = `/accounts/${hit.account}/pages/projects/${enc(hit.row.name)}`;
  const [deploys, domains] = await Promise.all([
    get<PagesDeploy[]>(`${base}/deployments?per_page=10`),
    get<{ name?: string; status?: string; verification_data?: { error_message?: string }; validation_data?: { error_message?: string } }[]>(`${base}/domains`).catch(() => null),
  ]);
  const bad = (deploys ?? []).find((d) => d.latest_stage?.status === "failure");
  const log = bad?.id ? await get<{ data?: { line?: string }[] }>(`${base}/deployments/${enc(bad.id)}/history/logs`).catch(() => null) : null;
  return {
    ...view(hit.row),
    domains: domains ? domains.map((d) => ({ domain: d.name ?? null, status: d.status ?? null, problem: d.verification_data?.error_message ?? d.validation_data?.error_message ?? null })) : (hit.row.domains ?? []),
    recentDeploys: (deploys ?? []).map(deployView),
    ...(bad ? { latestFailure: { ...deployView(bad), endOfLog: log?.data?.length ? logTail(log.data.map((l) => l.line ?? "").join("\n")) : "The log could not be read." } } : {}),
  };
}

async function workers(get: CfGet, ids: string[], name?: string): Promise<unknown> {
  type Domain = { hostname?: string; service?: string };
  const [scripts, domains] = await Promise.all([
    perAccount(ids, (a) => get<Script[]>(`/accounts/${a}/workers/scripts`)),
    perAccount(ids, (a) => get<Domain[]>(`/accounts/${a}/workers/domains`)).catch(() => []),
  ]);
  const domainsOf = (s: { account: string; row: Script }) => domains.filter((d) => d.account === s.account && d.row.service === s.row.id).map((d) => d.row.hostname ?? "");
  const view = (s: { account: string; row: Script }) => ({ worker: s.row.id ?? null, domains: domainsOf(s), changedAt: s.row.modified_on ?? null });
  if (!name) return listed("workers", scripts.map(view));
  const hit = scripts.find((s) => isSame(name, s.row.id, ...domainsOf(s)));
  if (!hit?.row.id) throw new ProviderError("cloudflare", 404, missing("Cloudflare", "Worker", name, scripts.map((s) => s.row.id ?? "")));
  type Deployments = { deployments?: { created_on?: string; source?: string; annotations?: Record<string, string>; versions?: { version_id?: string; percentage?: number }[] }[] };
  const list = (await get<Deployments>(`/accounts/${hit.account}/workers/scripts/${enc(hit.row.id)}/deployments`))?.deployments ?? [];
  return {
    ...view(hit),
    recentDeploys: list.slice(0, 10).map((d) => ({ at: d.created_on ?? null, from: d.source ?? null, message: clipText(d.annotations?.["workers/message"], 160), versions: (d.versions ?? []).map((v) => ({ version: v.version_id?.slice(0, 8) ?? null, percent: v.percentage ?? null })) })),
    next: "The first deploy in the list is the live one. Cloudflare keeps a Worker's build logs in its dashboard.",
  };
}

export async function cloudflareApps(ctx: ToolCtx, kind: keyof typeof PERMISSION, name?: string): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "cloudflare");
  if (!cred) return notConnected("cloudflare");
  const get = cloudflareClient(cred, ctx);
  const product = kind === "pages" ? "Cloudflare Pages" : "Cloudflare Workers";
  const add = `Cloudflare: the connected token can't read ${product}. In Cloudflare > My Profile > API Tokens, edit the token and add ${PERMISSION[kind]}. The token stays the same, so nothing needs reconnecting.`;
  const ids = await accounts(get);
  if (ids.length === 0) return fail(add);
  try {
    return ok({ service: product, ...((await (kind === "pages" ? pages : workers)(get, ids, name)) as Record<string, unknown>) });
  } catch (err) {
    if (refused(err)) return fail(add);
    throw err;
  }
}

// ---------- GitHub Pages ----------

/** `repo` is checked by the caller: owner/name, no dots-only parts. */
export async function githubPages(ctx: ToolCtx, cred: Credential, repo: string): Promise<ProviderToolResult> {
  const get = <T>(path: string) => providerFetch<T>("github", cred.token, `/repos/${repo}/pages${path}`, { fetchImpl: ctx.fetchImpl });
  type Site = { status?: string | null; cname?: string | null; html_url?: string; build_type?: string | null; source?: { branch?: string; path?: string }; https_enforced?: boolean; protected_domain_state?: string | null; https_certificate?: { state?: string; description?: string; domains?: string[]; expires_at?: string } };
  type Build = { status?: string; error?: { message?: string | null }; commit?: string; created_at?: string };
  let site: Site;
  try {
    site = await get<Site>("");
  } catch (err) {
    if (refused(err)) return fail("GitHub: the connected token can't read GitHub Pages. Add the Pages > Read permission to the token (GitHub > Settings > Developer settings > Fine-grained tokens), or reconnect GitHub with a token that has it.");
    if (err instanceof ProviderError && err.status === 404) return fail(`GitHub Pages is not switched on for ${repo}, or the connected token can't see that repository.`);
    throw err;
  }
  const byWorkflow = site.build_type === "workflow";
  const builds = byWorkflow ? [] : await get<Build[]>("/builds?per_page=8").catch(() => []);
  const cert = site.https_certificate;
  return ok({
    service: "GitHub Pages",
    repo,
    url: site.html_url ?? null,
    customDomain: site.cname ?? null,
    status: site.status ?? null,
    publishedFrom: byWorkflow ? "GitHub Actions" : site.source ? `${site.source.branch ?? ""} ${site.source.path ?? ""}`.trim() : null,
    httpsEnforced: site.https_enforced ?? null,
    domainVerified: site.protected_domain_state ?? null,
    certificate: cert ? { state: cert.state ?? null, detail: clipText(cert.description, 300), domains: cert.domains ?? [], expires: cert.expires_at ?? null } : null,
    ...(byWorkflow
      ? { next: "This site is published by GitHub Actions: read github_actions builds for this repository to see why a deploy failed." }
      : { recentBuilds: builds.map((b) => ({ status: b.status ?? null, error: clipText(b.error?.message, 600), sha: b.commit?.slice(0, 7) ?? null, at: b.created_at ?? null })) }),
  });
}

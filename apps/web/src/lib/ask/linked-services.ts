import { signAwsPost } from "@/lib/ask/aws-sign";
import { ProviderError, providerFetch, serviceJson, type Credential } from "@/lib/ask/providers";
import { enc, isSame, isoTime, listed, logTail, missing, refused } from "@/lib/ask/service-kit";
import { clipText, credentialOf, fail, notConnected, ok, type ProviderToolResult, type ToolCtx } from "@/lib/ask/tool-kit";

/**
 * Services read through a connection the customer already has:
 *   Cloudflare Pages and Workers with the Cloudflare token, GitHub Pages with
 *   the GitHub token, CodeDeploy with the AWS key. Each needs one more read
 *   permission on that token, and says which when it is missing.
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

// ---------- AWS CodeDeploy ----------

/** CodeDeploy's times are seconds, with a fraction. */
const seconds = (t?: number) => isoTime(t ? t * 1000 : null);
const READS = "ListApplications ListDeploymentGroups ListDeployments BatchGetDeployments ListDeploymentTargets BatchGetDeploymentTargets";
const MAX_GROUPS = 6;

/** `region` is checked by the caller. Every action is a List or a BatchGet: CodeDeploy reads with POST. */
export async function codeDeploy(ctx: ToolCtx, cred: Credential, region: string, name?: string): Promise<ProviderToolResult> {
  const url = `https://codedeploy.${region}.amazonaws.com/`;
  const call = async <T>(action: string, input: Record<string, unknown>): Promise<T> => {
    const body = JSON.stringify(input);
    const extra = { "content-type": "application/x-amz-json-1.1", "x-amz-target": `CodeDeploy_20141006.${action}` };
    const headers = signAwsPost(url, body, { keys: { accessKeyId: cred.user ?? "", secretAccessKey: cred.token }, region, service: "codedeploy", extra });
    return serviceJson<T>("aws", url, { method: "POST", headers, body, secrets: [cred.token], fetchImpl: ctx.fetchImpl });
  };
  let applications: string[];
  try {
    applications = (await call<{ applications?: string[] }>("ListApplications", {})).applications ?? [];
  } catch (err) {
    // AWS answers 400, not 403, when its JSON services refuse a key.
    if (err instanceof ProviderError && (refused(err) || err.status === 400)) {
      return fail(`AWS: the connected key can't read CodeDeploy in ${region}. In AWS > IAM > Users, open the MyKavo user and add an inline policy that allows ${READS.split(" ").map((a) => `codedeploy:${a}`).join(", ")}. The key stays the same, so nothing needs reconnecting. If the policy is already there, the key may have been switched off.`);
    }
    throw err;
  }
  const service = "AWS CodeDeploy";
  if (!name) return ok({ service, region, ...listed("applications", applications), ...(applications.length === 0 ? { note: `No CodeDeploy applications in ${region}. Reconnect AWS to choose another region.` } : {}) });
  const app = applications.find((a) => isSame(name, a));
  if (!app) throw new ProviderError("aws", 404, `${missing("CodeDeploy", "application", name, applications)} Kavo looked in ${region}: reconnect AWS to choose another region.`);

  type Info = { deploymentId?: string; deploymentGroupName?: string; status?: string; description?: string; creator?: string; createTime?: number; completeTime?: number; errorInformation?: { code?: string; message?: string }; rollbackInfo?: { rollbackMessage?: string }; deploymentOverview?: Record<string, number>; revision?: { gitHubLocation?: { repository?: string; commitId?: string }; s3Location?: { bucket?: string; key?: string } } };
  const { deploymentGroups = [] } = await call<{ deploymentGroups?: string[] }>("ListDeploymentGroups", { applicationName: app });
  const lists = await Promise.all(deploymentGroups.slice(0, MAX_GROUPS).map(async (deploymentGroupName) => {
    const { deployments = [] } = await call<{ deployments?: string[] }>("ListDeployments", { applicationName: app, deploymentGroupName });
    if (deployments.length === 0) return [];
    return (await call<{ deploymentsInfo?: Info[] }>("BatchGetDeployments", { deploymentIds: deployments.slice(0, 10) })).deploymentsInfo ?? [];
  }));
  const deploys = lists.flat().sort((a, b) => (b.createTime ?? 0) - (a.createTime ?? 0));
  const view = (d: Info) => ({
    group: d.deploymentGroupName ?? null,
    status: d.status ?? null,
    error: d.errorInformation ? `${d.errorInformation.code ?? ""} ${clipText(d.errorInformation.message, 400) ?? ""}`.trim() : null,
    rollback: clipText(d.rollbackInfo?.rollbackMessage, 300),
    from: d.revision?.gitHubLocation?.repository ?? d.revision?.s3Location?.key ?? null,
    sha: d.revision?.gitHubLocation?.commitId?.slice(0, 7) ?? null,
    description: clipText(d.description, 160),
    startedBy: d.creator ?? null,
    at: seconds(d.createTime),
    finishedAt: seconds(d.completeTime),
  });
  // Only a failure nothing newer has fixed in its own group.
  const failed = deploys.find((d) => d.status === "Failed" && d === deploys.find((x) => x.deploymentGroupName === d.deploymentGroupName));

  type Event = { lifecycleEventName?: string; status?: string; diagnostics?: { errorCode?: string; scriptName?: string; message?: string; logTail?: string } };
  type Target = { targetId?: string; status?: string; lifecycleEvents?: Event[] };
  let steps: unknown;
  if (failed?.deploymentId) {
    const { targetIds = [] } = await call<{ targetIds?: string[] }>("ListDeploymentTargets", { deploymentId: failed.deploymentId }).catch(() => ({ targetIds: [] }));
    const { deploymentTargets = [] } = targetIds.length
      ? await call<{ deploymentTargets?: Record<string, Target | string | undefined>[] }>("BatchGetDeploymentTargets", { deploymentId: failed.deploymentId, targetIds: targetIds.slice(0, 25) }).catch(() => ({ deploymentTargets: [] }))
      : {};
    // A target sits under instanceTarget, ecsTarget, lambdaTarget or cloudFormationTarget.
    steps = deploymentTargets
      .flatMap((t) => Object.values(t).filter((v): v is Target => typeof v === "object"))
      .flatMap((t) => (t.lifecycleEvents ?? []).filter((e) => e.status === "Failed").map((e) => ({ target: t.targetId ?? null, step: e.lifecycleEventName ?? null, script: e.diagnostics?.scriptName || null, reason: [e.diagnostics?.errorCode, clipText(e.diagnostics?.message, 400)].filter(Boolean).join(": ") || null, endOfLog: e.diagnostics?.logTail ? logTail(e.diagnostics.logTail, 1_500) : null })))
      .slice(0, 3);
  }
  return ok({
    service,
    application: app,
    region,
    groups: deploymentGroups.slice(0, 30),
    ...(deploymentGroups.length > MAX_GROUPS ? { note: `Deploys are from the first ${MAX_GROUPS} groups only.` } : {}),
    recentDeploys: deploys.slice(0, 15).map(view),
    ...(failed ? { latestFailure: { ...view(failed), failedSteps: steps } } : {}),
  });
}

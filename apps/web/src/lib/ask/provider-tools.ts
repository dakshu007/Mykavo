import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import {
  PLATFORM_TOOLS,
  gitlabProject,
  isGitlabProject,
  latestVercelDeployments,
  readGitlabFile,
  runPlatformTool,
  summarizePlatform,
  type VercelProject,
} from "@/lib/ask/platform-tools";
import { CONNECTED_SERVICE_TOOL, runConnectedService, summarizeMore } from "@/lib/ask/more-services";
import { PROVIDERS, ProviderError, isMoreProvider, label, providerFetch, type Credential, type FetchLike, type Provider } from "@/lib/ask/providers";
import {
  cloudflareZones,
  findCloudflareZone,
  githubRepos,
  netlifySites,
  noMatch,
  readPages,
  shownRows,
  vercelProjects,
  whatTokenSees,
} from "@/lib/ask/service-lists";
import { MAX_FILE_CHARS, credentialOf, fail, hostOf, notConnected, ok, type ProviderToolResult, type ToolCtx } from "@/lib/ask/tool-kit";

/**
 * Ask Kavo (Beta) tools that read the customer's connected services:
 * Cloudflare, Netlify and GitHub here, and Vercel, GitLab, Shopify,
 * WordPress, Webflow and Render in platform-tools.ts, everything else in
 * more-services.ts. Read-only: changes are
 * only ever proposed (see proposals.ts) and run after the person approves them.
 */

import { SECRET_FILE, isSecretFile } from "@/lib/ask/url-guard";

export type { ProviderToolResult } from "@/lib/ask/tool-kit";

/** owner/name, the only repository form accepted. */
export const REPO_PATTERN = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

/** A path inside a repository: relative, no "..", no control characters. */
export function safeRepoPath(path: string): string | null {
  const p = path.trim().replace(/^\/+/, "");
  if (!p || p.length > 400) return null;
  if (p.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  if (/[\x00-\x1f]/.test(p)) return null;
  return p;
}

export const PROVIDER_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "list_connected_services",
    description:
      "List the services this user connected and what each can see: Netlify sites, Vercel projects, Render services, Cloudflare domains, GitHub and GitLab repositories, the WordPress site, the Shopify store and Webflow sites, and what the services read by connected_service hold (AWS, DigitalOcean, Railway, Fly.io, Heroku, Bunny.net, Fastly, WooCommerce, Wix, Squarespace, Ghost, HubSpot, CircleCI, Azure DevOps, Linode, Vultr, Hetzner, Kinsta, WP Engine, BigCommerce, Contentful, Sanity, Storyblok, Prismic, Google Cloud with Firebase, Azure, Jenkins, TeamCity, Octopus Deploy, Argo CD, Hostinger, GoDaddy, NS1, KeyCDN, Gcore, DNS Made Easy, Strapi, Drupal, Contentstack, Builder.io, Magento, Duda, OVHcloud, Akamai, Harness). Call it first when the user asks to diagnose or fix things across their hosting, DNS, code or site builder.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "cloudflare_zone",
    description:
      "Read a domain's Cloudflare setup: zone status and plan, key settings (SSL mode, Always Use HTTPS, minimum TLS, caching level, browser cache TTL, development mode, Rocket Loader) and its DNS records (type, name, content, proxied). Use it for SSL, redirect loop, caching, DNS and 'site not updating' problems.",
    input_schema: {
      type: "object",
      properties: { domain: { type: "string", description: "The root domain, e.g. example.com" } },
      required: ["domain"],
    },
    eager_input_streaming: true,
  },
  {
    name: "netlify_site",
    description:
      "Read a Netlify site: its domains, linked repository and branch, build command and publish folder, and the 10 most recent deploys with their state, branch, commit title, error message and preview URL. Use it for failed builds, 'my change is not live', and to find a pull request's deploy preview.",
    input_schema: {
      type: "object",
      properties: { site: { type: "string", description: "The site's name, Netlify subdomain or custom domain." } },
      required: ["site"],
    },
    eager_input_streaming: true,
  },
  {
    name: "github_repo",
    description:
      "Read a GitHub repository: default branch, main language, the 10 latest commits (message, author, date) and the files and folders at its root. Use it to find where a site's pages, head tags, robots.txt, sitemap or redirects are defined.",
    input_schema: {
      type: "object",
      properties: { repo: { type: "string", description: "owner/name" } },
      required: ["repo"],
    },
    eager_input_streaming: true,
  },
  {
    name: "github_read_file",
    description:
      "Read one file (or list one folder) in a GitHub repository, at the default branch or a given branch. Read a file before proposing any change to it, so the change matches its exact current text.",
    input_schema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "owner/name" },
        path: { type: "string", description: "Path from the repository root, e.g. src/app/layout.tsx" },
        ref: { type: "string", description: "Branch, tag or commit; default branch when omitted." },
      },
      required: ["repo", "path"],
    },
    eager_input_streaming: true,
  },
  {
    name: "github_search_code",
    description:
      "Search a GitHub repository's code for text (a tag, a component, a setting), returning matching file paths. Use it to find where something is defined before reading the file.",
    input_schema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "owner/name" },
        query: { type: "string", description: "What to find, e.g. og:title or noindex" },
      },
      required: ["repo", "query"],
    },
    eager_input_streaming: true,
  },
  ...PLATFORM_TOOLS,
  {
    name: "check_deploy_readiness",
    description:
      "Check whether a repository can ship a fix safely, before proposing one. It reads, with the connected tokens: whether the repository exists, is archived and the token can push; the default branch's latest checks (failing or still running); branch protection; whether CI exists; and which connected Netlify site or Vercel project deploys it (deploy previews on or off, production branch, auto publishing, last production deploy). Returns a verdict: 'ready', 'caution' (possible, with what is missing) or 'blocked' (with the reasons). Call it whenever the person wants a fix shipped or deployed, before propose_pull_request.",
    input_schema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "owner/name on GitHub, or the project path (group/name) on GitLab" },
        host: { type: "string", enum: ["github", "gitlab"], description: "Where the code lives; github when omitted." },
        deploy: {
          type: "boolean",
          description: "true (the default) when the person wants the fix deployed: then a repository with no connected deploy target is blocked.",
        },
      },
      required: ["repo"],
    },
    eager_input_streaming: true,
  },
  CONNECTED_SERVICE_TOOL,
];

export const PROVIDER_TOOL_NAMES = new Set(PROVIDER_TOOLS.map((t) => t.name));

type Ctx = ToolCtx;

async function token(ctx: Ctx, provider: Provider): Promise<string | null> {
  return (await credentialOf(ctx, provider))?.token ?? null;
}

/** What one of the original three services can see. */
async function summarizeCore(provider: Provider, tok: string, fetchImpl?: FetchLike): Promise<unknown> {
  if (provider === "cloudflare") {
    return shownRows("domains", await cloudflareZones(tok, fetchImpl), (z) => ({ domain: z.name, status: z.status }));
  }
  if (provider === "netlify") {
    return shownRows("sites", await netlifySites(tok, fetchImpl), (s) => ({
      name: s.name,
      url: s.url,
      customDomain: s.custom_domain,
      repo: s.build_settings?.repo_url ?? null,
    }));
  }
  return shownRows("repositories", await githubRepos(tok, fetchImpl), (r) => ({
    repo: r.full_name,
    defaultBranch: r.default_branch,
    private: r.private,
  }));
}

/** Every service, side by side; one that fails says why without hiding the others. */
async function listServices(ctx: Ctx): Promise<ProviderToolResult> {
  const alsoAvailable: string[] = [];
  const entries = await Promise.all(
    PROVIDERS.map(async (provider): Promise<[string, unknown]> => {
      try {
        const cred = await credentialOf(ctx, provider);
        if (isMoreProvider(provider)) {
          if (cred) return [provider, await summarizeMore(provider, cred, ctx.fetchImpl)];
          alsoAvailable.push(label(provider));
          return [provider, undefined];
        }
        if (!cred) return [provider, "not connected"];
        const summary =
          provider === "cloudflare" || provider === "netlify" || provider === "github"
            ? await summarizeCore(provider, cred.token, ctx.fetchImpl)
            : await summarizePlatform(provider, cred, ctx.fetchImpl);
        return [provider, summary];
      } catch (err) {
        return [provider, { error: err instanceof ProviderError ? err.message : "Could not be read right now." }];
      }
    }),
  );
  return ok({
    ...Object.fromEntries(entries.filter(([, summary]) => summary !== undefined)),
    ...(alsoAvailable.length ? { notConnectedButAvailable: alsoAvailable } : {}),
  });
}

const CF_SETTINGS = [
  "ssl",
  "always_use_https",
  "min_tls_version",
  "automatic_https_rewrites",
  "cache_level",
  "browser_cache_ttl",
  "development_mode",
  "rocket_loader",
  "always_online",
  "security_level",
];

async function cloudflareZone(ctx: Ctx, domain: string): Promise<ProviderToolResult> {
  const cf = await token(ctx, "cloudflare");
  if (!cf) return notConnected("cloudflare");
  if (!/^(?=.{3,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hostOf(domain))) return fail("That is not a domain.");
  const zone = await findCloudflareZone(cf, domain, ctx.fetchImpl);
  if (!zone) return fail(await noMatch("cloudflare", { token: cf }, domain, ctx.fetchImpl));
  const notes: string[] = [];
  // A token without one of the read permissions still answers with the rest.
  const unlessRefused = (what: string, permission: string) => (err: unknown) => {
    if (!(err instanceof ProviderError) || (err.status !== 401 && err.status !== 403)) throw err;
    notes.push(`Kavo can't read ${what}: the Cloudflare token needs the ${permission} permission for ${zone.name}.`);
    return null;
  };
  const settings = await providerFetch<{ result: { id: string; value: unknown }[] }>("cloudflare", cf, `/zones/${zone.id}/settings`, {
    fetchImpl: ctx.fetchImpl,
  }).catch(unlessRefused("the settings", "Zone Settings: Read"));
  type DnsRecord = { id: string; type: string; name: string; content?: string; proxied?: boolean; ttl: number };
  const dns = await readPages<DnsRecord>({ size: 100, maxPages: 5, id: (r) => r.id ?? `${r.type} ${r.name} ${r.content}` }, async (page) =>
    (
      await providerFetch<{ result: DnsRecord[] }>("cloudflare", cf, `/zones/${zone.id}/dns_records?per_page=100&page=${page}`, {
        fetchImpl: ctx.fetchImpl,
      })
    ).result,
  ).catch(unlessRefused("the DNS records", "DNS: Read"));
  return ok({
    domain: zone.name,
    status: zone.status,
    plan: zone.plan?.name ?? null,
    nameServers: zone.name_servers ?? [],
    settings: settings ? Object.fromEntries(settings.result.filter((s) => CF_SETTINGS.includes(s.id)).map((s) => [s.id, s.value])) : null,
    ...(notes.length > 0 ? { notes } : {}),
    dnsRecordCount: dns ? (dns.more ? `at least ${dns.rows.length}` : dns.rows.length) : null,
    dnsRecords: dns
      ? dns.rows.map((r) => ({ type: r.type, name: r.name, content: (r.content ?? "").slice(0, 200), proxied: r.proxied ?? false }))
      : null,
  });
}

export interface NfSite {
  id: string;
  name: string;
  url: string;
  ssl_url?: string;
  admin_url?: string;
  custom_domain: string | null;
  domain_aliases?: string[];
  build_settings?: {
    repo_url?: string;
    repo_path?: string;
    repo_branch?: string;
    provider?: string;
    cmd?: string;
    dir?: string;
    /** true when deploy previews for pull requests are switched off (not in Netlify's public schema, so often missing). */
    skip_prs?: boolean;
    /** true when builds are stopped for the site. */
    stop_builds?: boolean;
  };
  published_deploy?: { id?: string; published_at?: string; commit_ref?: string | null; locked?: boolean | null } | null;
}

/** One Netlify deploy, as the deploys API returns it. */
export interface NfDeploy {
  id: string;
  state?: string;
  context?: string;
  branch?: string | null;
  commit_ref?: string | null;
  review_id?: number | null;
  error_message?: string | null;
  created_at?: string;
  published_at?: string | null;
  deploy_ssl_url?: string;
  links?: { permalink?: string; alias?: string };
  title?: string | null;
}

/**
 * A Netlify site by id, name or one of its domains. Always the whole name or
 * host, never part of one: the match may be redeployed.
 */
export async function findNetlifySite(ctx: Ctx, nf: string, query: string): Promise<NfSite | null> {
  const bare = (h: string) => hostOf(h).replace(/^www\./, "");
  const q = hostOf(query);
  const host = bare(query);
  const { rows } = await netlifySites(nf, ctx.fetchImpl);
  return (
    rows.find((s) => s.id === query.trim() || s.name.toLowerCase() === q) ??
    rows.find((s) => [s.custom_domain, s.url, s.ssl_url, ...(s.domain_aliases ?? [])].some((d) => d && bare(d) === host)) ??
    null
  );
}

async function netlifySite(ctx: Ctx, query: string): Promise<ProviderToolResult> {
  const nf = await token(ctx, "netlify");
  if (!nf) return notConnected("netlify");
  const site = await findNetlifySite(ctx, nf, query);
  if (!site) return fail(await noMatch("netlify", { token: nf }, query, ctx.fetchImpl));
  const deploys = await providerFetch<NfDeploy[]>("netlify", nf, `/sites/${site.id}/deploys?per_page=10`, { fetchImpl: ctx.fetchImpl });
  return ok({
    name: site.name,
    url: site.ssl_url ?? site.url,
    customDomain: site.custom_domain,
    domainAliases: site.domain_aliases ?? [],
    repo: site.build_settings?.repo_url ?? null,
    branch: site.build_settings?.repo_branch ?? null,
    buildCommand: site.build_settings?.cmd ?? null,
    publishDir: site.build_settings?.dir ?? null,
    recentDeploys: deploys.map((d) => ({
      state: d.state,
      context: d.context ?? null,
      branch: d.branch ?? null,
      pullRequest: d.review_id ?? null,
      title: d.title?.slice(0, 120) ?? null,
      commit: d.commit_ref?.slice(0, 10) ?? null,
      error: d.error_message?.slice(0, 400) ?? null,
      at: d.created_at ?? null,
      previewUrl: d.deploy_ssl_url ?? null,
    })),
  });
}

/**
 * Runs a read of one repository. When GitHub says it isn't there, finds out
 * whether the repository itself is out of the token's sight, and says what is
 * in it; otherwise the original error stands.
 */
async function inRepo<T>(gh: string, repo: string, fetchImpl: FetchLike | undefined, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    // Code search answers 422 for a repository the token can't see.
    if (!(err instanceof ProviderError) || (err.status !== 404 && err.status !== 422)) throw err;
    const hidden = await providerFetch("github", gh, `/repos/${repo}`, { fetchImpl }).then(
      () => false,
      (e: unknown) => e instanceof ProviderError && e.status === 404,
    );
    if (!hidden) throw err;
    throw new ProviderError("github", 404, await noMatch("github", { token: gh }, repo, fetchImpl));
  }
}

async function githubRepo(ctx: Ctx, repo: string): Promise<ProviderToolResult> {
  const gh = await token(ctx, "github");
  if (!gh) return notConnected("github");
  const info = await inRepo(gh, repo, ctx.fetchImpl, () =>
    providerFetch<{ default_branch: string; language: string | null; description: string | null; private: boolean }>("github", gh, `/repos/${repo}`, {
      fetchImpl: ctx.fetchImpl,
    }),
  );
  const commits = await providerFetch<{ sha: string; commit: { message: string; author?: { name?: string; date?: string } } }[]>(
    "github",
    gh,
    `/repos/${repo}/commits?per_page=10`,
    { fetchImpl: ctx.fetchImpl },
  );
  const root = await providerFetch<{ name: string; type: string }[]>("github", gh, `/repos/${repo}/contents/`, {
    fetchImpl: ctx.fetchImpl,
  });
  return ok({
    repo,
    defaultBranch: info.default_branch,
    language: info.language,
    description: info.description,
    private: info.private,
    latestCommits: commits.map((c) => ({
      sha: c.sha.slice(0, 7),
      message: c.commit.message.split("\n")[0]?.slice(0, 120),
      author: c.commit.author?.name ?? null,
      date: c.commit.author?.date ?? null,
    })),
    root: root.map((e) => `${e.type === "dir" ? "dir " : ""}${e.name}`),
  });
}

async function githubReadFile(ctx: Ctx, repo: string, path: string, ref?: string): Promise<ProviderToolResult> {
  const gh = await token(ctx, "github");
  if (!gh) return notConnected("github");
  const safe = safeRepoPath(path);
  if (!safe) return fail("That is not a valid path in the repository.");
  if (isSecretFile(safe)) return fail(SECRET_FILE);
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const data = await inRepo(gh, repo, ctx.fetchImpl, () =>
    providerFetch<
      | { type: "file"; content?: string; encoding?: string; size: number; sha: string }
      | { name: string; type: string }[]
    >("github", gh, `/repos/${repo}/contents/${safe.split("/").map(encodeURIComponent).join("/")}${q}`, {
      fetchImpl: ctx.fetchImpl,
    }),
  );
  if (Array.isArray(data)) return ok({ path: safe, folder: data.map((e) => `${e.type === "dir" ? "dir " : ""}${e.name}`) });
  if (data.encoding !== "base64" || data.content === undefined) {
    return fail("That file is too large to read through the API.");
  }
  const text = Buffer.from(data.content, "base64").toString("utf8");
  return ok(
    {
      path: safe,
      size: data.size,
      truncated: text.length > MAX_FILE_CHARS,
      content: text.slice(0, MAX_FILE_CHARS),
    },
    MAX_FILE_CHARS + 2_000,
  );
}

async function githubSearchCode(ctx: Ctx, repo: string, query: string): Promise<ProviderToolResult> {
  const gh = await token(ctx, "github");
  if (!gh) return notConnected("github");
  const q = `${query.slice(0, 120)} repo:${repo}`;
  const res = await inRepo(gh, repo, ctx.fetchImpl, () =>
    providerFetch<{ total_count: number; items: { path: string }[] }>("github", gh, `/search/code?per_page=20&q=${encodeURIComponent(q)}`, {
      fetchImpl: ctx.fetchImpl,
    }),
  );
  return ok({ query, total: res.total_count, files: res.items.map((i) => i.path) });
}

const domainInput = z.object({ domain: z.string().trim().min(3).max(253) });
const siteInput = z.object({ site: z.string().trim().min(1).max(253) });
const repoInput = z.object({ repo: z.string().trim().regex(REPO_PATTERN) });
const fileInput = z.object({
  repo: z.string().trim().regex(REPO_PATTERN),
  path: z.string().trim().min(1).max(400),
  ref: z.string().trim().min(1).max(200).optional(),
});
const searchInput = z.object({ repo: z.string().trim().regex(REPO_PATTERN), query: z.string().trim().min(1).max(120) });
const readinessInput = z
  .object({
    repo: z.string().trim().min(3).max(400),
    host: z.enum(["github", "gitlab"]).default("github"),
    deploy: z.boolean().default(true),
  })
  .refine((p) => (p.host === "gitlab" ? isGitlabProject(p.repo) : REPO_PATTERN.test(p.repo)), {
    message: "repo must be owner/name on GitHub, or a project path like group/name on GitLab",
  });

/** Run one connected-service tool. Never throws. */
export async function runProviderTool(name: string, input: unknown, ctx: Ctx): Promise<ProviderToolResult> {
  try {
    switch (name) {
      case "list_connected_services":
        return await listServices(ctx);
      case "cloudflare_zone": {
        const p = domainInput.safeParse(input);
        return p.success ? await cloudflareZone(ctx, p.data.domain) : fail("Invalid input: a domain is required.");
      }
      case "netlify_site": {
        const p = siteInput.safeParse(input);
        return p.success ? await netlifySite(ctx, p.data.site) : fail("Invalid input: a site is required.");
      }
      case "github_repo": {
        const p = repoInput.safeParse(input);
        return p.success ? await githubRepo(ctx, p.data.repo) : fail("Invalid input: repo must be owner/name.");
      }
      case "github_read_file": {
        const p = fileInput.safeParse(input);
        return p.success
          ? await githubReadFile(ctx, p.data.repo, p.data.path, p.data.ref)
          : fail("Invalid input: repo (owner/name) and path are required.");
      }
      case "github_search_code": {
        const p = searchInput.safeParse(input);
        return p.success ? await githubSearchCode(ctx, p.data.repo, p.data.query) : fail("Invalid input: repo and query are required.");
      }
      case "check_deploy_readiness": {
        const p = readinessInput.safeParse(input);
        if (!p.success) return fail(`Invalid input: ${p.error.issues[0]?.message ?? "repo is required"}.`);
        const cred = await credentialOf(ctx, p.data.host);
        if (!cred) return notConnected(p.data.host);
        const readiness = await checkDeployReadiness(ctx, { repo: p.data.repo, host: p.data.host, forDeploy: p.data.deploy });
        return ok(readinessForModel(readiness));
      }
      case "connected_service":
        return await runConnectedService(input, ctx);
      default:
        return await runPlatformTool(name, input, ctx);
    }
  } catch (err) {
    if (err instanceof ProviderError) {
      // One WordPress site or Shopify store per connection: name it, in case the question was about another.
      const site = ["wordpress", "shopify", "woocommerce", "ghost"].includes(err.provider) ? (await credentialOf(ctx, err.provider).catch(() => null))?.site : null;
      return fail(`${label(err.provider)}: ${err.message}${site ? ` The connected ${err.provider === "shopify" ? "store" : "site"} is ${site}.` : ""}`);
    }
    return fail("The request to the connected service failed.");
  }
}

// ---------- Deploy readiness ----------
//
// Before Kavo proposes code that will be deployed, it checks the repository
// and its host the way a careful engineer would: can the token push, is the
// default branch healthy, does anything test the change (CI, a deploy
// preview), and where does a merge go live. Each part is read on its own and
// a part that can't be read says "unknown" instead of failing the rest.

/** Where a deploy is: building (or queued), ready, failed, or skipped by the host. */
export type DeployPhase = "building" | "ready" | "failed" | "skipped";

/** A Netlify deploy state as a phase. Unknown states count as still building, never as ready. */
export function netlifyPhase(state: string | null | undefined): DeployPhase {
  switch (state) {
    case "ready":
      return "ready";
    case "error":
    case "rejected":
      return "failed";
    case "skipped":
    case "canceled":
    case "cancelled":
      return "skipped";
    default:
      return "building";
  }
}

/** A Vercel readyState as a phase. */
export function vercelPhase(state: string | null | undefined): DeployPhase {
  switch ((state ?? "").toUpperCase()) {
    case "READY":
      return "ready";
    case "ERROR":
      return "failed";
    case "CANCELED":
      return "skipped";
    default:
      return "building";
  }
}

/** Two commit ids name the same commit (either may be shortened, at least 7 characters). */
export function sameSha(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b || a.length < 7 || b.length < 7) return false;
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x.startsWith(y) || y.startsWith(x);
}

/** The checks on one commit: CI runs, commit statuses (deploy previews post one) or a GitLab pipeline. */
export interface ChecksSummary {
  /** false when some checks could not be read (a token without Checks or Commit statuses access). */
  readable: boolean;
  total: number;
  passed: number;
  failed: number;
  pending: number;
  /** Names of failed checks, then of checks still running (at most 10 each). */
  failing: string[];
  running: string[];
}

export function emptyChecks(readable: boolean): ChecksSummary {
  return { readable, total: 0, passed: 0, failed: 0, pending: 0, failing: [], running: [] };
}

function tally(c: ChecksSummary, name: string, outcome: "passed" | "failed" | "pending"): void {
  c.total++;
  c[outcome]++;
  if (outcome === "failed" && c.failing.length < 10) c.failing.push(name.slice(0, 80));
  if (outcome === "pending" && c.running.length < 10) c.running.push(name.slice(0, 80));
}

const PASSED_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure", "stale"]);

/**
 * Every check on a GitHub commit: commit statuses (Netlify and Vercel post
 * theirs here) and check runs (GitHub Actions and apps). A completed run
 * without a known conclusion counts as still running, never as passed.
 */
export async function githubChecks(gh: string, repo: string, ref: string, fetchImpl?: FetchLike): Promise<ChecksSummary> {
  const out = emptyChecks(false);
  const r = encodeURIComponent(ref);
  const [statuses, runs] = await Promise.all([
    providerFetch<{ statuses?: { state?: string; context?: string }[] }>("github", gh, `/repos/${repo}/commits/${r}/status?per_page=100`, {
      fetchImpl,
    }).catch(() => null),
    providerFetch<{ check_runs?: { name?: string; status?: string; conclusion?: string | null }[] }>(
      "github",
      gh,
      `/repos/${repo}/commits/${r}/check-runs?per_page=100`,
      { fetchImpl },
    ).catch(() => null),
  ]);
  for (const st of statuses?.statuses ?? []) {
    tally(out, st.context ?? "status", st.state === "success" ? "passed" : st.state === "pending" ? "pending" : "failed");
  }
  for (const run of runs?.check_runs ?? []) {
    const outcome =
      run.status !== "completed"
        ? "pending"
        : FAILED_CONCLUSIONS.has(run.conclusion ?? "")
          ? "failed"
          : PASSED_CONCLUSIONS.has(run.conclusion ?? "")
            ? "passed"
            : "pending";
    tally(out, run.name ?? "check", outcome);
  }
  out.readable = statuses !== null && runs !== null;
  return out;
}

export interface GlPipeline {
  id: number;
  status?: string;
  sha?: string;
  web_url?: string;
}

/** A GitLab pipeline as checks, naming its failed jobs. */
export async function gitlabPipelineChecks(
  gl: string,
  projectId: number | string,
  pipeline: GlPipeline | null | undefined,
  fetchImpl?: FetchLike,
): Promise<ChecksSummary> {
  const out = emptyChecks(true);
  if (!pipeline) return out;
  const status = pipeline.status ?? "";
  if (status === "success" || status === "skipped") {
    tally(out, "pipeline", "passed");
  } else if (status === "failed" || status === "canceled") {
    let names: string[] = [];
    try {
      const jobs = await providerFetch<{ name?: string }[]>(
        "gitlab",
        gl,
        `/projects/${encodeURIComponent(String(projectId))}/pipelines/${pipeline.id}/jobs?scope%5B%5D=failed&per_page=20`,
        { fetchImpl },
      );
      names = (Array.isArray(jobs) ? jobs : []).map((j) => j.name ?? "").filter(Boolean);
    } catch {
      // the pipeline's status is enough
    }
    if (names.length === 0) tally(out, status === "canceled" ? "pipeline (canceled)" : "pipeline", "failed");
    for (const n of names) tally(out, n, "failed");
  } else {
    tally(out, status === "manual" ? "pipeline (waiting for a manual job)" : "pipeline", "pending");
  }
  return out;
}

/** A Netlify site or Vercel project that builds a repository. */
export interface DeployTarget {
  provider: "netlify" | "vercel";
  /** Netlify site id or Vercel project id. */
  id: string;
  name: string;
  /** The production address. */
  url: string | null;
  productionBranch: string | null;
  /** Deploy previews for pull requests. */
  previews: "on" | "off" | "unknown";
  /** Whether a successful production build goes live by itself. */
  autoPublish: "on" | "off" | "unknown";
  buildsStopped: boolean;
  lastProduction: { phase: DeployPhase; at: string | null; commit: string | null } | null;
}

function netlifyRepo(s: NfSite): string | null {
  const b = s.build_settings;
  if (b?.repo_path) return b.repo_path.replace(/\.git$/, "");
  const m = b?.repo_url ? /^https?:\/\/[^/]+\/(.+?)(?:\.git)?\/?$/.exec(b.repo_url) : null;
  return m?.[1] ?? null;
}

function vercelRepoPath(p: VercelProject): string | null {
  const l = p.link;
  if (!l) return null;
  if (l.org && l.repo) return `${l.org}/${l.repo}`;
  if (l.projectNamespace && l.projectName) return `${l.projectNamespace}/${l.projectName}`;
  return null;
}

async function netlifyTarget(nf: string, s: NfSite, fetchImpl?: FetchLike): Promise<DeployTarget> {
  const b = s.build_settings ?? {};
  let previews: DeployTarget["previews"] = b.skip_prs === true ? "off" : b.skip_prs === false ? "on" : "unknown";
  let lastProduction: DeployTarget["lastProduction"] = null;
  try {
    const deploys = await providerFetch<NfDeploy[]>("netlify", nf, `/sites/${encodeURIComponent(s.id)}/deploys?per_page=20`, { fetchImpl });
    const list = Array.isArray(deploys) ? deploys : [];
    // The setting isn't always exposed; a recent deploy preview shows it is on.
    if (previews === "unknown" && list.some((d) => d.context === "deploy-preview")) previews = "on";
    const prod = list.find((d) => d.context === "production");
    if (prod) lastProduction = { phase: netlifyPhase(prod.state), at: prod.created_at ?? null, commit: prod.commit_ref?.slice(0, 7) ?? null };
  } catch {
    // the site settings are still useful
  }
  if (b.stop_builds === true) previews = "off";
  const locked = s.published_deploy?.locked;
  return {
    provider: "netlify",
    id: s.id,
    name: s.name,
    url: s.custom_domain ? `https://${s.custom_domain}` : (s.ssl_url ?? s.url ?? null),
    productionBranch: b.repo_branch ?? null,
    previews,
    autoPublish: locked === true ? "off" : locked === false ? "on" : "unknown",
    buildsStopped: b.stop_builds === true,
    lastProduction,
  };
}

async function vercelTarget(cred: Credential, p: VercelProject, fetchImpl?: FetchLike): Promise<DeployTarget> {
  const disabled = p.gitProviderOptions?.createDeployments === "disabled";
  let lastProduction: DeployTarget["lastProduction"] = null;
  try {
    const [d] = await latestVercelDeployments(cred, p.id, { limit: 1, target: "production" }, fetchImpl);
    if (d) {
      const created = d.created ?? d.createdAt;
      const sha = d.meta?.githubCommitSha ?? d.meta?.gitlabCommitSha ?? d.meta?.bitbucketCommitSha ?? null;
      lastProduction = { phase: vercelPhase(d.state ?? d.readyState), at: created ? new Date(created).toISOString() : null, commit: sha?.slice(0, 7) ?? null };
    }
  } catch {
    // the project settings are still useful
  }
  const alias = p.targets?.production?.alias?.[0];
  return {
    provider: "vercel",
    id: p.id,
    name: p.name,
    url: alias ? `https://${alias}` : null,
    productionBranch: p.link?.productionBranch ?? null,
    // Vercel builds a preview for every pull request unless Git deployments are off.
    previews: disabled ? "off" : "on",
    autoPublish: "unknown",
    buildsStopped: disabled,
    lastProduction,
  };
}

function reason(err: unknown): string {
  return err instanceof ProviderError ? err.message : "it could not be read right now";
}

/** The connected Netlify sites and Vercel projects that build this repository. */
export async function findDeployTargets(
  ctx: Ctx,
  repo: string,
  host: "github" | "gitlab",
): Promise<{ targets: DeployTarget[]; notes: string[] }> {
  const want = repo.toLowerCase();
  const notes: string[] = [];
  const [netlify, vercel] = await Promise.all([
    (async (): Promise<DeployTarget[]> => {
      try {
        const nf = await token(ctx, "netlify");
        if (!nf) return [];
        const { rows: sites } = await netlifySites(nf, ctx.fetchImpl);
        const linked = sites.filter(
          (s) => netlifyRepo(s)?.toLowerCase() === want && (!s.build_settings?.provider || s.build_settings.provider === host),
        );
        return await Promise.all(linked.slice(0, 3).map((s) => netlifyTarget(nf, s, ctx.fetchImpl)));
      } catch (err) {
        notes.push(`Netlify could not be read: ${reason(err)}`);
        return [];
      }
    })(),
    (async (): Promise<DeployTarget[]> => {
      try {
        const cred = await credentialOf(ctx, "vercel");
        if (!cred) return [];
        const { rows: projects } = await vercelProjects(cred, ctx.fetchImpl);
        const linked = projects.filter((p) => vercelRepoPath(p)?.toLowerCase() === want && (!p.link?.type || p.link.type === host));
        return await Promise.all(linked.slice(0, 3).map((p) => vercelTarget(cred, p, ctx.fetchImpl)));
      } catch (err) {
        notes.push(`Vercel could not be read: ${reason(err)}`);
        return [];
      }
    })(),
  ]);
  return { targets: [...netlify, ...vercel], notes };
}

export type ReadinessVerdict = "ready" | "caution" | "blocked";

export interface DeployReadiness {
  verdict: ReadinessVerdict;
  repo: string;
  host: "github" | "gitlab";
  defaultBranch: string | null;
  /** null when the token's push access could not be read. */
  canPush: boolean | null;
  archived: boolean | null;
  branchHealth: { state: "passing" | "failing" | "pending" | "none" | "unknown"; checks: ChecksSummary };
  protection: "protected" | "unprotected" | "unknown";
  ci: "present" | "absent" | "unknown";
  /** Where a merge into the default branch goes live, when Kavo can see it. */
  target: DeployTarget | null;
  otherTargets: string[];
  /** Why it can't ship (blocked), what is missing (caution), and good to know. */
  blockers: string[];
  cautions: string[];
  notes: string[];
  checkedAt: string;
}

interface RepoFacts {
  reachable: boolean;
  error: string | null;
  /** For a repository the token can't see: what it can. */
  sees?: string;
  defaultBranch: string | null;
  canPush: boolean | null;
  archived: boolean | null;
  checks: ChecksSummary;
  protection: DeployReadiness["protection"];
  ci: DeployReadiness["ci"];
}

const UNREACHABLE = (error: string): RepoFacts => ({
  reachable: false,
  error,
  defaultBranch: null,
  canPush: null,
  archived: null,
  checks: emptyChecks(false),
  protection: "unknown",
  ci: "unknown",
});

async function githubFacts(gh: string, repo: string, fetchImpl?: FetchLike): Promise<RepoFacts> {
  let info: { default_branch?: string; archived?: boolean; permissions?: { push?: boolean; maintain?: boolean; admin?: boolean } };
  try {
    info = await providerFetch("github", gh, `/repos/${repo}`, { fetchImpl });
  } catch (err) {
    const sees =
      err instanceof ProviderError && err.status === 404 ? { sees: await whatTokenSees("github", { token: gh }, repo, fetchImpl) } : {};
    return { ...UNREACHABLE(reason(err)), ...sees };
  }
  const branch = info.default_branch ?? null;
  const perms = info.permissions;
  const canPush = perms ? Boolean(perms.push || perms.maintain || perms.admin) : null;
  if (!branch) {
    return { ...UNREACHABLE(""), reachable: true, error: null, canPush, archived: info.archived ?? null };
  }
  const [checks, protection, ci] = await Promise.all([
    githubChecks(gh, repo, branch, fetchImpl),
    providerFetch<{ protected?: boolean }>("github", gh, `/repos/${repo}/branches/${encodeURIComponent(branch)}`, { fetchImpl })
      .then((b): RepoFacts["protection"] => (b?.protected === true ? "protected" : b?.protected === false ? "unprotected" : "unknown"))
      .catch((): RepoFacts["protection"] => "unknown"),
    providerFetch<unknown>("github", gh, `/repos/${repo}/contents/.github/workflows`, { fetchImpl })
      .then((d): RepoFacts["ci"] => (Array.isArray(d) && d.length > 0 ? "present" : "absent"))
      .catch((err: unknown): RepoFacts["ci"] => (err instanceof ProviderError && err.status === 404 ? "absent" : "unknown")),
  ]);
  return {
    reachable: true,
    error: null,
    defaultBranch: branch,
    canPush,
    archived: info.archived ?? null,
    checks,
    protection,
    // Statuses or check runs on the default branch are CI too (CircleCI, Buildkite, a host's build).
    ci: ci !== "present" && checks.total > 0 ? "present" : ci,
  };
}

async function gitlabFacts(gl: string, repo: string, fetchImpl?: FetchLike): Promise<RepoFacts> {
  let project: Awaited<ReturnType<typeof gitlabProject>> & { ci_config_path?: string | null };
  try {
    project = await gitlabProject(gl, repo, fetchImpl);
  } catch (err) {
    const sees =
      err instanceof ProviderError && err.status === 404 ? { sees: await whatTokenSees("gitlab", { token: gl }, repo, fetchImpl) } : {};
    return { ...UNREACHABLE(reason(err)), ...sees };
  }
  const branch = project.default_branch ?? null;
  const levels = [project.permissions?.project_access?.access_level, project.permissions?.group_access?.access_level].filter(
    (l): l is number => typeof l === "number",
  );
  // 30 is Developer: enough to push a branch and open a merge request.
  const canPush = levels.length > 0 ? Math.max(...levels) >= 30 : null;
  if (!branch) {
    return { ...UNREACHABLE(""), reachable: true, error: null, canPush, archived: project.archived ?? null };
  }
  const id = project.id;
  const [checks, protection, ci] = await Promise.all([
    providerFetch<GlPipeline[]>("gitlab", gl, `/projects/${id}/pipelines?ref=${encodeURIComponent(branch)}&per_page=1`, { fetchImpl })
      .then((list) => gitlabPipelineChecks(gl, id, Array.isArray(list) ? list[0] : null, fetchImpl))
      .catch(() => emptyChecks(false)),
    providerFetch<{ protected?: boolean }>("gitlab", gl, `/projects/${id}/repository/branches/${encodeURIComponent(branch)}`, { fetchImpl })
      .then((b): RepoFacts["protection"] => (b?.protected === true ? "protected" : b?.protected === false ? "unprotected" : "unknown"))
      .catch((): RepoFacts["protection"] => "unknown"),
    project.ci_config_path
      ? Promise.resolve<RepoFacts["ci"]>("present")
      : readGitlabFile(gl, id, ".gitlab-ci.yml", branch, fetchImpl)
          .then((f): RepoFacts["ci"] => (f ? "present" : "absent"))
          .catch((): RepoFacts["ci"] => "unknown"),
  ]);
  return {
    reachable: true,
    error: null,
    defaultBranch: branch,
    canPush,
    archived: project.archived ?? null,
    checks,
    protection,
    ci: ci !== "present" && checks.total > 0 ? "present" : ci,
  };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The verdict from what was read. Pure, so every rule is tested. */
export function judgeReadiness(
  facts: RepoFacts,
  found: { targets: DeployTarget[]; notes: string[] },
  input: { repo: string; host: "github" | "gitlab"; forDeploy: boolean },
): Pick<DeployReadiness, "verdict" | "blockers" | "cautions" | "notes" | "target" | "otherTargets" | "branchHealth"> {
  const { repo, host, forDeploy } = input;
  const hostLabel = label(host);
  const blockers: string[] = [];
  const cautions: string[] = [];
  const notes: string[] = [...found.notes];
  const branch = facts.defaultBranch ?? "the default branch";
  const c = facts.checks;
  const health: DeployReadiness["branchHealth"]["state"] =
    c.failed > 0 ? "failing" : c.pending > 0 ? "pending" : !c.readable ? "unknown" : c.total > 0 ? "passing" : "none";

  // The target that deploys the default branch comes first.
  const sorted = [...found.targets].sort(
    (a, b) => Number(b.productionBranch === facts.defaultBranch) - Number(a.productionBranch === facts.defaultBranch),
  );
  const target = sorted[0] ?? null;
  const otherTargets = sorted.slice(1).map((t) => `${t.name} on ${label(t.provider)}`);

  if (!facts.reachable) {
    blockers.push(`Kavo can't open ${repo} with the connected ${hostLabel} token (${facts.error ?? "not found"}).${facts.sees ? ` ${facts.sees}` : ""}`);
  } else {
    if (facts.archived) blockers.push(`${repo} is archived, so it can't take new changes.`);
    if (facts.canPush === false) {
      blockers.push(
        host === "github"
          ? `The connected GitHub token can't push to ${repo}, so Kavo can't open a pull request. Give it Contents and Pull requests read and write access.`
          : `The connected GitLab token can't push to ${repo} (it needs the Developer role or higher and the api scope).`,
      );
    }
    if (!facts.defaultBranch) blockers.push(`${repo} has no default branch yet.`);
    if (health === "failing") {
      blockers.push(
        `${branch} is failing right now: ${plural(c.failed, "check")} failed (${c.failing.join(", ")}). Fix that first, otherwise nobody can tell whether a new change breaks anything.`,
      );
    }
  }

  const where = target ? `${target.name} on ${label(target.provider)}` : "";
  if (!target) {
    const msg = `Kavo can't find a connected Netlify site or Vercel project that deploys ${repo}, so it can't show a preview, watch the deploy or roll it back.`;
    if (forDeploy) blockers.push(`${msg} Connect the host under Connections, or deploy it yourself after merging.`);
    else cautions.push(msg);
  } else {
    if (target.buildsStopped) {
      const msg = `Builds are switched off for ${where}, so a merge would not deploy anything.`;
      if (forDeploy) blockers.push(msg);
      else cautions.push(msg);
    }
    if (target.productionBranch && facts.defaultBranch && target.productionBranch !== facts.defaultBranch) {
      const msg = `${where} deploys from ${target.productionBranch}, not ${facts.defaultBranch}, so merging into ${facts.defaultBranch} will not go live.`;
      if (forDeploy) blockers.push(msg);
      else cautions.push(msg);
    }
    if (!target.buildsStopped && target.previews === "off") {
      cautions.push(`Deploy previews are off for ${where}, so you won't see the change running before it goes live.`);
    } else if (target.previews === "unknown") {
      cautions.push(`Kavo can't tell whether ${label(target.provider)} builds deploy previews for pull requests on ${target.name}.`);
    }
    if (target.autoPublish === "off") {
      cautions.push(`Auto publishing is off for ${where}: a merge builds, but goes live only when you publish it there.`);
    }
    if (target.lastProduction?.phase === "failed") {
      notes.push(`The last production deploy of ${where} failed.`);
    }
  }

  if (facts.reachable && facts.canPush === null) cautions.push(`Kavo can't confirm the ${hostLabel} token can push to ${repo}.`);
  if (facts.reachable && facts.defaultBranch && !c.readable) {
    cautions.push(
      host === "github"
        ? `Kavo can't read every check on ${branch} with this GitHub token, so it can't tell whether ${branch} is green. Before merging, it will rely on GitHub's own verdict that every check passed.`
        : `Kavo can't read the pipelines on ${branch}.`,
    );
  }
  const previewsOn = target?.previews === "on" && !target.buildsStopped;
  if (facts.ci === "absent" && c.total === 0) {
    if (previewsOn) notes.push(`${repo} has no CI, so the deploy preview is the only test before merging.`);
    else cautions.push(`Nothing tests a change before it merges: ${repo} has no CI and no deploy previews.`);
  }
  if (health === "pending") notes.push(`Checks on ${branch} are still running (${c.running.join(", ")}).`);
  if (health === "passing") notes.push(`${branch} is green: ${plural(c.passed, "check")} passed.`);
  if (facts.protection === "protected") notes.push(`${branch} is protected.`);
  if (otherTargets.length > 0) notes.push(`Also built by: ${otherTargets.join(", ")}.`);

  const verdict: ReadinessVerdict = blockers.length > 0 ? "blocked" : cautions.length > 0 ? "caution" : "ready";
  return { verdict, blockers, cautions, notes, target, otherTargets, branchHealth: { state: health, checks: c } };
}

/** Check whether a repository can ship a change safely. Never throws. */
export async function checkDeployReadiness(
  ctx: Ctx,
  input: { repo: string; host: "github" | "gitlab"; forDeploy: boolean },
): Promise<DeployReadiness> {
  const cred = await credentialOf(ctx, input.host).catch(() => null);
  const [facts, found] = await Promise.all([
    !cred
      ? Promise.resolve(UNREACHABLE(`${label(input.host)} is not connected`))
      : input.host === "gitlab"
        ? gitlabFacts(cred.token, input.repo, ctx.fetchImpl).catch(() => UNREACHABLE("it could not be read right now"))
        : githubFacts(cred.token, input.repo, ctx.fetchImpl).catch(() => UNREACHABLE("it could not be read right now")),
    findDeployTargets(ctx, input.repo, input.host).catch(() => ({ targets: [], notes: [] })),
  ]);
  const judged = judgeReadiness(facts, found, input);
  return {
    ...judged,
    repo: input.repo,
    host: input.host,
    defaultBranch: facts.defaultBranch,
    canPush: facts.canPush,
    archived: facts.archived,
    protection: facts.protection,
    ci: facts.ci,
    checkedAt: new Date().toISOString(),
  };
}

const VERDICT_LINE: Record<ReadinessVerdict, string> = {
  ready: "Ready: the fix can go through a pull request with a deploy preview and checks, and merge only when they pass.",
  caution: "Possible, with care: say plainly what is missing before proposing.",
  blocked: "Blocked: do not propose a deploy. Explain the reasons and how to fix them.",
};

/** What the model sees: the verdict, reasons and facts, nothing secret. */
export function readinessForModel(r: DeployReadiness): unknown {
  const t = r.target;
  return {
    verdict: r.verdict,
    summary: VERDICT_LINE[r.verdict],
    blockers: r.blockers,
    cautions: r.cautions,
    notes: r.notes,
    repo: r.repo,
    host: r.host,
    defaultBranch: r.defaultBranch,
    canPush: r.canPush,
    archived: r.archived,
    defaultBranchChecks: {
      state: r.branchHealth.state,
      passed: r.branchHealth.checks.passed,
      failed: r.branchHealth.checks.failed,
      running: r.branchHealth.checks.pending,
      failing: r.branchHealth.checks.failing,
    },
    branchProtection: r.protection,
    ci: r.ci,
    deployTarget: t
      ? {
          host: label(t.provider),
          name: t.name,
          productionUrl: t.url,
          productionBranch: t.productionBranch,
          deployPreviews: t.previews,
          autoPublish: t.autoPublish,
          lastProductionDeploy: t.lastProduction,
        }
      : null,
    whatHappens:
      r.verdict === "blocked"
        ? null
        : [
            "Kavo opens a pull request on a new branch after the person approves; the default branch is never pushed to directly.",
            t?.previews === "on" ? `${label(t.provider)} builds a deploy preview and the checks run.` : "Checks run on the pull request.",
            "The card's Merge and deploy button stays off until the pull request is mergeable, every check passed and the preview is ready.",
            t ? `After the merge, Kavo watches the production deploy on ${label(t.provider)} and offers a one-click rollback.` : "After the merge, Kavo can't watch the deploy, so check the live site.",
          ],
  };
}


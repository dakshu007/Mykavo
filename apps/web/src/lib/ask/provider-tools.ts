import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { PLATFORM_TOOLS, runPlatformTool, summarizePlatform } from "@/lib/ask/platform-tools";
import { PROVIDERS, ProviderError, label, providerFetch, type FetchLike, type Provider } from "@/lib/ask/providers";
import { MAX_FILE_CHARS, credentialOf, fail, notConnected, ok, type ProviderToolResult, type ToolCtx } from "@/lib/ask/tool-kit";

/**
 * Ask Kavo (Beta) tools that read the customer's connected services:
 * Cloudflare, Netlify and GitHub here, and Vercel, GitLab, Shopify,
 * WordPress, Webflow and Render in platform-tools.ts. Read-only: changes are
 * only ever proposed (see proposals.ts) and run after the person approves them.
 */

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
      "List the services this user connected and what each can see: Netlify sites, Vercel projects, Render services, Cloudflare domains, GitHub and GitLab repositories, the WordPress site, the Shopify store and Webflow sites. Call it first when the user asks to diagnose or fix things across their hosting, DNS, code or site builder.",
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
];

export const PROVIDER_TOOL_NAMES = new Set(PROVIDER_TOOLS.map((t) => t.name));

type Ctx = ToolCtx;

async function token(ctx: Ctx, provider: Provider): Promise<string | null> {
  return (await credentialOf(ctx, provider))?.token ?? null;
}

interface CfZone {
  id: string;
  name: string;
  status: string;
  plan?: { name?: string };
  name_servers?: string[];
}

/** What one of the original three services can see. */
async function summarizeCore(provider: Provider, tok: string, fetchImpl?: FetchLike): Promise<unknown> {
  if (provider === "cloudflare") {
    const zones = await providerFetch<{ result: CfZone[] }>("cloudflare", tok, "/zones?per_page=50", { fetchImpl });
    return { domains: zones.result.map((z) => ({ domain: z.name, status: z.status })) };
  }
  if (provider === "netlify") {
    const sites = await providerFetch<
      { name: string; url: string; custom_domain: string | null; build_settings?: { repo_url?: string } }[]
    >("netlify", tok, "/sites?filter=all&per_page=50", { fetchImpl });
    return {
      sites: sites.map((s) => ({ name: s.name, url: s.url, customDomain: s.custom_domain, repo: s.build_settings?.repo_url ?? null })),
    };
  }
  const repos = await providerFetch<{ full_name: string; default_branch: string; private: boolean }[]>(
    "github",
    tok,
    "/user/repos?per_page=50&sort=updated",
    { fetchImpl },
  );
  return { repositories: repos.map((r) => ({ repo: r.full_name, defaultBranch: r.default_branch, private: r.private })) };
}

/** Every service, side by side; one that fails says why without hiding the others. */
async function listServices(ctx: Ctx): Promise<ProviderToolResult> {
  const entries = await Promise.all(
    PROVIDERS.map(async (provider): Promise<[string, unknown]> => {
      try {
        const cred = await credentialOf(ctx, provider);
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
  return ok(Object.fromEntries(entries));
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
  const root = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]{3,253}$/.test(root)) return fail("That is not a domain.");
  const zones = await providerFetch<{ result: CfZone[] }>("cloudflare", cf, `/zones?name=${encodeURIComponent(root)}`, {
    fetchImpl: ctx.fetchImpl,
  });
  const zone = zones.result[0];
  if (!zone) return fail(`The connected Cloudflare token can't see ${root}.`);
  const settings = await providerFetch<{ result: { id: string; value: unknown }[] }>(
    "cloudflare",
    cf,
    `/zones/${zone.id}/settings`,
    { fetchImpl: ctx.fetchImpl },
  );
  const dns = await providerFetch<{ result: { type: string; name: string; content: string; proxied?: boolean; ttl: number }[] }>(
    "cloudflare",
    cf,
    `/zones/${zone.id}/dns_records?per_page=100`,
    { fetchImpl: ctx.fetchImpl },
  );
  return ok({
    domain: zone.name,
    status: zone.status,
    plan: zone.plan?.name ?? null,
    nameServers: zone.name_servers ?? [],
    settings: Object.fromEntries(settings.result.filter((s) => CF_SETTINGS.includes(s.id)).map((s) => [s.id, s.value])),
    dnsRecords: dns.result.map((r) => ({ type: r.type, name: r.name, content: r.content.slice(0, 200), proxied: r.proxied ?? false })),
  });
}

interface NfSite {
  id: string;
  name: string;
  url: string;
  ssl_url?: string;
  custom_domain: string | null;
  domain_aliases?: string[];
  build_settings?: { repo_url?: string; repo_branch?: string; cmd?: string; dir?: string };
  published_deploy?: { id?: string; published_at?: string; commit_ref?: string };
}

export async function findNetlifySite(ctx: Ctx, nf: string, query: string): Promise<NfSite | null> {
  const q = query.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const sites = await providerFetch<NfSite[]>("netlify", nf, "/sites?filter=all&per_page=100", { fetchImpl: ctx.fetchImpl });
  return (
    sites.find(
      (s) =>
        s.name.toLowerCase() === q ||
        s.custom_domain?.toLowerCase() === q ||
        s.url.toLowerCase().includes(q) ||
        (s.domain_aliases ?? []).some((d) => d.toLowerCase() === q),
    ) ?? null
  );
}

async function netlifySite(ctx: Ctx, query: string): Promise<ProviderToolResult> {
  const nf = await token(ctx, "netlify");
  if (!nf) return notConnected("netlify");
  const site = await findNetlifySite(ctx, nf, query);
  if (!site) return fail(`No Netlify site matching "${query}" for this token.`);
  const deploys = await providerFetch<
    {
      state: string;
      context?: string;
      branch?: string;
      title?: string | null;
      commit_ref?: string | null;
      error_message?: string | null;
      created_at: string;
      deploy_ssl_url?: string;
      review_id?: number | null;
    }[]
  >("netlify", nf, `/sites/${site.id}/deploys?per_page=10`, { fetchImpl: ctx.fetchImpl });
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
      at: d.created_at,
      previewUrl: d.deploy_ssl_url ?? null,
    })),
  });
}

async function githubRepo(ctx: Ctx, repo: string): Promise<ProviderToolResult> {
  const gh = await token(ctx, "github");
  if (!gh) return notConnected("github");
  const info = await providerFetch<{ default_branch: string; language: string | null; description: string | null; private: boolean }>(
    "github",
    gh,
    `/repos/${repo}`,
    { fetchImpl: ctx.fetchImpl },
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
  const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const data = await providerFetch<
    | { type: "file"; content?: string; encoding?: string; size: number; sha: string }
    | { name: string; type: string }[]
  >("github", gh, `/repos/${repo}/contents/${safe.split("/").map(encodeURIComponent).join("/")}${q}`, {
    fetchImpl: ctx.fetchImpl,
  });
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
  const res = await providerFetch<{ total_count: number; items: { path: string }[] }>(
    "github",
    gh,
    `/search/code?per_page=20&q=${encodeURIComponent(q)}`,
    { fetchImpl: ctx.fetchImpl },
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
      default:
        return await runPlatformTool(name, input, ctx);
    }
  } catch (err) {
    if (err instanceof ProviderError) return fail(`${label(err.provider)}: ${err.message}`);
    return fail("The request to the connected service failed.");
  }
}

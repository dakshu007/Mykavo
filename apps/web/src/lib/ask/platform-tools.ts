import type Anthropic from "@anthropic-ai/sdk";
import { SECRET_FILE, isSecretFile } from "@/lib/ask/url-guard";
import { z } from "zod";
import {
  ProviderError,
  providerFetch,
  siteFetch,
  vercelPath,
  type Credential,
  type FetchLike,
  type Provider,
} from "@/lib/ask/providers";
import {
  MAX_FILE_CHARS,
  clipText,
  credentialOf,
  fail,
  hostOf,
  notConnected,
  ok,
  type ProviderToolResult,
  type ToolCtx,
} from "@/lib/ask/tool-kit";
import { gitlabProjects, noMatch, readPages, renderServices, shownRows, vercelProjects, webflowSites } from "@/lib/ask/service-lists";

/**
 * Ask Kavo (Beta) read tools for Vercel, GitLab, Shopify, WordPress, Webflow
 * and Render. One tool per service with a `what` choice keeps the tool list
 * short. Read-only: changes are only proposed (proposals.ts).
 */

// ---------- Shared validation ----------

/** group/name or group/subgroup/name on gitlab.com. */
export const GITLAB_PROJECT_PATTERN = /^[A-Za-z0-9_.-]{1,100}(\/[A-Za-z0-9_.-]{1,100}){1,9}$/;

export function isGitlabProject(path: string): boolean {
  return GITLAB_PROJECT_PATTERN.test(path) && !path.split("/").some((s) => /^\.+$/.test(s));
}

/** Theme files Kavo may read: a known theme folder, a relative path, no "..". */
export const SHOPIFY_ASSET_PATTERN = /^(layout|templates|sections|snippets|config|locales|blocks|assets)\/[A-Za-z0-9_.\-/]{1,200}$/;

export function isShopifyAssetKey(key: string): boolean {
  return SHOPIFY_ASSET_PATTERN.test(key) && !key.split("/").some((s) => s === ".." || s === "." || s === "");
}

// ---------- Vercel ----------

export interface VercelProject {
  id: string;
  name: string;
  framework?: string | null;
  link?: { type?: string; org?: string; repo?: string; projectNamespace?: string; projectName?: string; productionBranch?: string };
  /** createDeployments "disabled" turns off Git deployments (previews included). */
  gitProviderOptions?: { createDeployments?: string };
  targets?: { production?: { alias?: string[]; url?: string } };
  alias?: { domain?: string }[];
}

export interface VercelDeployment {
  uid: string;
  url?: string;
  state?: string;
  readyState?: string;
  target?: string | null;
  created?: number;
  createdAt?: number;
  inspectorUrl?: string | null;
  errorMessage?: string | null;
  meta?: Record<string, string | undefined>;
}

export function vercelRepo(p: VercelProject): string | null {
  const l = p.link;
  if (!l) return null;
  if (l.org && l.repo) return `${l.type ?? "git"}:${l.org}/${l.repo}`;
  if (l.projectNamespace && l.projectName) return `${l.type ?? "git"}:${l.projectNamespace}/${l.projectName}`;
  return null;
}

/** A Vercel project by name, id or one of its domains. */
export async function findVercelProject(cred: Credential, query: string, fetchImpl?: FetchLike): Promise<VercelProject | null> {
  // Project ids are case-sensitive; names and domains are not.
  const id = query.trim();
  const q = /^prj_[A-Za-z0-9]+$/.test(id) ? id : hostOf(query);
  if (!q) return null;
  if (/^[A-Za-z0-9._-]{1,100}$/.test(q)) {
    try {
      return await providerFetch<VercelProject>("vercel", cred.token, vercelPath(`/v9/projects/${encodeURIComponent(q)}`, cred.team), { fetchImpl });
    } catch (err) {
      // A token limited to one project is refused any other name, a domain included; its list still answers.
      if (!(err instanceof ProviderError) || ![401, 403, 404].includes(err.status)) throw err;
    }
  }
  const { rows: projects } = await vercelProjects(cred, fetchImpl);
  const bare = q.replace(/^www\./, "");
  return (
    projects.find(
      (p) =>
        p.name.toLowerCase() === q ||
        p.id === id ||
        (p.targets?.production?.alias ?? []).some((a) => a.toLowerCase().replace(/^www\./, "") === bare) ||
        (p.alias ?? []).some((a) => a.domain?.toLowerCase().replace(/^www\./, "") === bare),
    ) ?? null
  );
}

function deploymentView(d: VercelDeployment) {
  const m = d.meta ?? {};
  const message = m.githubCommitMessage ?? m.gitlabCommitMessage ?? m.bitbucketCommitMessage ?? null;
  const created = d.created ?? d.createdAt;
  return {
    id: d.uid,
    state: d.state ?? d.readyState ?? null,
    target: d.target ?? "preview",
    url: d.url ? `https://${d.url}` : null,
    createdAt: created ? new Date(created).toISOString() : null,
    branch: m.githubCommitRef ?? m.gitlabCommitRef ?? m.bitbucketCommitRef ?? null,
    commit: message ? clipText(message.split("\n")[0] ?? "", 120) : null,
    sha: (m.githubCommitSha ?? m.gitlabCommitSha ?? m.bitbucketCommitSha ?? "").slice(0, 7) || null,
    error: clipText(d.errorMessage, 300),
    inspectorUrl: d.inspectorUrl ?? null,
  };
}

export async function latestVercelDeployments(
  cred: Credential,
  projectId: string,
  opts: { limit?: number; target?: "production"; state?: string } = {},
  fetchImpl?: FetchLike,
): Promise<VercelDeployment[]> {
  const params = new URLSearchParams({ projectId, limit: String(opts.limit ?? 10) });
  if (opts.target) params.set("target", opts.target);
  if (opts.state) params.set("state", opts.state);
  const data = await providerFetch<{ deployments?: VercelDeployment[] }>("vercel", cred.token, vercelPath(`/v7/deployments?${params.toString()}`, cred.team), {
    fetchImpl,
  });
  return data.deployments ?? [];
}

const vercelInput = z.object({
  what: z.enum(["projects", "deployments", "domains", "build_error"]),
  project: z.string().trim().min(1).max(253).optional(),
  deployment: z.string().trim().regex(/^[A-Za-z0-9_.-]{3,200}$/).optional(),
});

async function vercelTool(ctx: ToolCtx, input: z.infer<typeof vercelInput>): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "vercel");
  if (!cred) return notConnected("vercel");
  if (input.what === "projects") {
    const projects = await vercelProjects(cred, ctx.fetchImpl);
    return ok(
      shownRows(
        "projects",
        projects,
        (p) => ({
          name: p.name,
          framework: p.framework ?? null,
          repo: vercelRepo(p),
          productionDomains: (p.targets?.production?.alias ?? []).slice(0, 5),
        }),
        100,
      ),
    );
  }
  if (input.what === "build_error" && input.deployment) {
    return vercelBuildError(ctx, cred, input.deployment);
  }
  if (!input.project) return fail("Give the project name or one of its domains.");
  const project = await findVercelProject(cred, input.project, ctx.fetchImpl);
  if (!project) return fail(await noMatch("vercel", cred, input.project, ctx.fetchImpl));
  if (input.what === "domains") {
    const data = await providerFetch<{
      domains?: { name: string; verified?: boolean; redirect?: string | null; redirectStatusCode?: number | null; gitBranch?: string | null }[];
    }>("vercel", cred.token, vercelPath(`/v9/projects/${encodeURIComponent(project.id)}/domains`, cred.team), { fetchImpl: ctx.fetchImpl });
    return ok({
      project: project.name,
      domains: (data.domains ?? []).map((d) => ({
        domain: d.name,
        verified: d.verified ?? null,
        redirectsTo: d.redirect ?? null,
        redirectStatus: d.redirectStatusCode ?? null,
        branch: d.gitBranch ?? null,
      })),
    });
  }
  if (input.what === "build_error") {
    const failed = await latestVercelDeployments(cred, project.id, { limit: 1, state: "ERROR" }, ctx.fetchImpl);
    if (!failed[0]) return ok({ project: project.name, note: "No failed deployments found for this project." });
    return vercelBuildError(ctx, cred, failed[0].uid);
  }
  const deployments = await latestVercelDeployments(cred, project.id, { limit: 10 }, ctx.fetchImpl);
  return ok({
    project: project.name,
    framework: project.framework ?? null,
    repo: vercelRepo(project),
    productionBranch: project.link?.productionBranch ?? null,
    recentDeployments: deployments.map(deploymentView),
  });
}

async function vercelBuildError(ctx: ToolCtx, cred: Credential, id: string): Promise<ProviderToolResult> {
  const d = await providerFetch<VercelDeployment & { id?: string; errorCode?: string | null; errorStep?: string | null }>(
    "vercel",
    cred.token,
    vercelPath(`/v13/deployments/${encodeURIComponent(id)}`, cred.team),
    { fetchImpl: ctx.fetchImpl },
  );
  let lines: string[] = [];
  try {
    const events = await providerFetch<{ type?: string; text?: string; payload?: { text?: string } }[]>(
      "vercel",
      cred.token,
      vercelPath(`/v3/deployments/${encodeURIComponent(d.id ?? d.uid ?? id)}/events?direction=backward&limit=200`, cred.team),
      { fetchImpl: ctx.fetchImpl },
    );
    const all = (Array.isArray(events) ? events : [])
      .map((e) => ({ type: e.type ?? "", text: (e.payload?.text ?? e.text ?? "").trim() }))
      .filter((e) => e.text);
    const important = all.filter((e) => e.type === "stderr" || /error|failed|cannot|not found|exit code/i.test(e.text));
    lines = (important.length > 0 ? important : all).slice(0, 25).reverse().map((e) => e.text.slice(0, 300));
  } catch {
    // build logs are a bonus; the error message is enough to start
  }
  return ok({
    deployment: d.id ?? d.uid ?? id,
    state: d.readyState ?? d.state ?? null,
    url: d.url ? `https://${d.url}` : null,
    errorCode: d.errorCode ?? null,
    errorStep: d.errorStep ?? null,
    errorMessage: clipText(d.errorMessage, 600),
    buildLogTail: lines,
  });
}

// ---------- GitLab ----------

export interface GlProject {
  id: number;
  path_with_namespace: string;
  default_branch?: string | null;
  visibility?: string;
  web_url?: string;
  description?: string | null;
  archived?: boolean;
  /** The token's role: 30 (Developer) and up can push a branch. */
  permissions?: { project_access?: { access_level?: number } | null; group_access?: { access_level?: number } | null };
}

export async function gitlabProject(token: string, path: string, fetchImpl?: FetchLike): Promise<GlProject> {
  return providerFetch<GlProject>("gitlab", token, `/projects/${encodeURIComponent(path)}`, { fetchImpl });
}

export interface GlFile {
  content: string;
  encoding: string;
  size: number;
  last_commit_id: string;
}

/** A file at a ref, or null when it doesn't exist. */
export async function readGitlabFile(token: string, projectId: number | string, path: string, ref: string, fetchImpl?: FetchLike): Promise<GlFile | null> {
  try {
    return await providerFetch<GlFile>(
      "gitlab",
      token,
      `/projects/${encodeURIComponent(String(projectId))}/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`,
      { fetchImpl },
    );
  } catch (err) {
    if (err instanceof ProviderError && err.status === 404) return null;
    throw err;
  }
}

export function decodeGitlabFile(file: GlFile): string | null {
  if (file.encoding !== "base64") return file.encoding === "text" ? file.content : null;
  return Buffer.from(file.content, "base64").toString("utf8");
}

const glRepoInput = z.object({ repo: z.string().trim().refine(isGitlabProject) });
const glFileInput = z.object({
  repo: z.string().trim().refine(isGitlabProject),
  path: z.string().trim().min(1).max(400),
  ref: z.string().trim().min(1).max(200).optional(),
});
const glSearchInput = z.object({ repo: z.string().trim().refine(isGitlabProject), query: z.string().trim().min(1).max(120) });

/** The project, or the error to show when the token can't see it. */
async function visibleProject(cred: Credential, repo: string, fetchImpl?: FetchLike): Promise<GlProject | string> {
  try {
    return await gitlabProject(cred.token, repo, fetchImpl);
  } catch (err) {
    if (err instanceof ProviderError && err.status === 404) return noMatch("gitlab", cred, repo, fetchImpl);
    throw err;
  }
}

async function gitlabRepo(ctx: ToolCtx, repo: string): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "gitlab");
  if (!cred) return notConnected("gitlab");
  const p = await visibleProject(cred, repo, ctx.fetchImpl);
  if (typeof p === "string") return fail(p);
  const commits = await providerFetch<{ short_id: string; title: string; author_name?: string; created_at?: string }[]>(
    "gitlab",
    cred.token,
    `/projects/${p.id}/repository/commits?per_page=10`,
    { fetchImpl: ctx.fetchImpl },
  );
  const tree = await providerFetch<{ name: string; type: string }[]>("gitlab", cred.token, `/projects/${p.id}/repository/tree?per_page=100`, {
    fetchImpl: ctx.fetchImpl,
  });
  return ok({
    repo: p.path_with_namespace,
    defaultBranch: p.default_branch ?? null,
    visibility: p.visibility ?? null,
    description: clipText(p.description, 300),
    webUrl: p.web_url ?? null,
    latestCommits: commits.map((c) => ({ sha: c.short_id, message: clipText(c.title, 120), author: c.author_name ?? null, date: c.created_at ?? null })),
    root: tree.map((e) => `${e.type === "tree" ? "dir " : ""}${e.name}`),
  });
}

/** A path inside a repository: relative, no "..", no control characters. */
function safePath(path: string): string | null {
  const p = path.trim().replace(/^\/+/, "");
  if (!p || p.length > 400) return null;
  if (p.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  if (/[\x00-\x1f]/.test(p)) return null;
  return p;
}

async function gitlabReadFile(ctx: ToolCtx, repo: string, path: string, ref?: string): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "gitlab");
  if (!cred) return notConnected("gitlab");
  const safe = safePath(path);
  if (!safe) return fail("That is not a valid path in the repository.");
  if (isSecretFile(safe)) return fail(SECRET_FILE);
  const p = await visibleProject(cred, repo, ctx.fetchImpl);
  if (typeof p === "string") return fail(p);
  const at = ref ?? p.default_branch ?? "main";
  const file = await readGitlabFile(cred.token, p.id, safe, at, ctx.fetchImpl);
  if (!file) {
    const tree = await providerFetch<{ name: string; type: string }[]>(
      "gitlab",
      cred.token,
      `/projects/${p.id}/repository/tree?per_page=100&path=${encodeURIComponent(safe)}&ref=${encodeURIComponent(at)}`,
      { fetchImpl: ctx.fetchImpl },
    ).catch((err: unknown) => {
      if (err instanceof ProviderError && err.status === 404) return [];
      throw err;
    });
    if (tree.length === 0) return fail(`${safe} was not found on ${at}.`);
    return ok({ path: safe, folder: tree.map((e) => `${e.type === "tree" ? "dir " : ""}${e.name}`) });
  }
  const text = decodeGitlabFile(file);
  if (text === null) return fail("That file can't be read as text.");
  return ok(
    { path: safe, ref: at, size: file.size, truncated: text.length > MAX_FILE_CHARS, content: text.slice(0, MAX_FILE_CHARS) },
    MAX_FILE_CHARS + 2_000,
  );
}

async function gitlabSearchCode(ctx: ToolCtx, repo: string, query: string): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "gitlab");
  if (!cred) return notConnected("gitlab");
  const p = await visibleProject(cred, repo, ctx.fetchImpl);
  if (typeof p === "string") return fail(p);
  const res = await providerFetch<{ path: string; startline?: number }[]>(
    "gitlab",
    cred.token,
    `/projects/${p.id}/search?scope=blobs&per_page=20&search=${encodeURIComponent(query.slice(0, 120))}`,
    { fetchImpl: ctx.fetchImpl },
  );
  return ok({ query, files: [...new Set(res.map((r) => r.path))] });
}

// ---------- Shopify ----------

const shopifyInput = z.object({
  what: z.enum(["shop", "themes", "asset", "pages", "redirects"]),
  key: z.string().trim().max(250).optional(),
  theme_id: z.number().int().positive().optional(),
});

async function shopifyTool(ctx: ToolCtx, input: z.infer<typeof shopifyInput>): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "shopify");
  if (!cred) return notConnected("shopify");
  const f = ctx.fetchImpl;
  switch (input.what) {
    case "shop": {
      const { shop } = await siteFetch<{
        shop: {
          name?: string;
          domain?: string;
          myshopify_domain?: string;
          plan_name?: string;
          primary_locale?: string;
          currency?: string;
          password_enabled?: boolean;
          timezone?: string;
        };
      }>("shopify", cred, "/shop.json", { fetchImpl: f });
      return ok({
        name: shop.name ?? null,
        primaryDomain: shop.domain ?? null,
        myshopifyDomain: shop.myshopify_domain ?? null,
        plan: shop.plan_name ?? null,
        locale: shop.primary_locale ?? null,
        currency: shop.currency ?? null,
        storefrontPasswordOn: shop.password_enabled ?? null,
        timezone: shop.timezone ?? null,
      });
    }
    case "themes": {
      const { themes } = await siteFetch<{ themes: { id: number; name: string; role: string; updated_at?: string }[] }>("shopify", cred, "/themes.json", {
        fetchImpl: f,
      });
      return ok({ themes: themes.map((t) => ({ id: t.id, name: t.name, live: t.role === "main", role: t.role, updatedAt: t.updated_at ?? null })) });
    }
    case "asset": {
      const key = input.key ?? "";
      if (!isShopifyAssetKey(key)) {
        return fail("Give a theme file key such as layout/theme.liquid, templates/product.json or templates/robots.txt.liquid.");
      }
      let themeId = input.theme_id;
      if (!themeId) {
        const { themes } = await siteFetch<{ themes: { id: number; role: string }[] }>("shopify", cred, "/themes.json", { fetchImpl: f });
        themeId = themes.find((t) => t.role === "main")?.id;
        if (!themeId) return fail("This store has no live theme.");
      }
      try {
        const { asset } = await siteFetch<{ asset: { key: string; value?: string; updated_at?: string; size?: number } }>(
          "shopify",
          cred,
          `/themes/${themeId}/assets.json`,
          { query: { "asset[key]": key }, fetchImpl: f },
        );
        if (asset.value === undefined) return fail(`${key} is not a text file.`);
        return ok(
          {
            themeId,
            key: asset.key,
            updatedAt: asset.updated_at ?? null,
            truncated: asset.value.length > MAX_FILE_CHARS,
            content: asset.value.slice(0, MAX_FILE_CHARS),
          },
          MAX_FILE_CHARS + 2_000,
        );
      } catch (err) {
        if (err instanceof ProviderError && err.status === 404) {
          return fail(`${key} does not exist in this theme.${key === "templates/robots.txt.liquid" ? " The store uses Shopify's default robots.txt." : ""}`);
        }
        throw err;
      }
    }
    case "pages": {
      type Page = { id: number; title: string; handle: string; published_at: string | null; updated_at?: string; template_suffix?: string | null };
      const pages = await readPages<Page>({ size: 250, maxPages: 4, id: (p) => p.id }, async (_, last) =>
        (
          await siteFetch<{ pages: Page[] }>("shopify", cred, "/pages.json", {
            query: { limit: "250", since_id: String(last?.id ?? 0), fields: "id,title,handle,published_at,updated_at,template_suffix" },
            fetchImpl: f,
          })
        ).pages,
      );
      return ok({
        total: pages.more ? `at least ${pages.rows.length}` : pages.rows.length,
        pages: pages.rows.map((p) => ({
          title: p.title,
          path: `/pages/${p.handle}`,
          published: p.published_at !== null,
          template: p.template_suffix || null,
          updatedAt: p.updated_at ?? null,
        })),
      });
    }
    case "redirects": {
      type Redirect = { id: number; path: string; target: string };
      const redirects = await readPages<Redirect>({ size: 250, maxPages: 4, id: (r) => r.id }, async (_, last) =>
        (
          await siteFetch<{ redirects: Redirect[] }>("shopify", cred, "/redirects.json", {
            query: { limit: "250", since_id: String(last?.id ?? 0) },
            fetchImpl: f,
          })
        ).redirects,
      );
      return ok({
        total: redirects.more ? `at least ${redirects.rows.length}` : redirects.rows.length,
        redirects: redirects.rows.map((r) => ({ from: r.path, to: r.target })),
      });
    }
  }
}

// ---------- WordPress ----------

const SEO_NAMESPACES: Record<string, string> = {
  "yoast/v1": "Yoast SEO",
  "rankmath/v1": "Rank Math",
  "aioseo/v1": "All in One SEO",
  "seopress/v1": "SEOPress",
  "the-seo-framework/v1": "The SEO Framework",
};

const wordpressInput = z.object({ what: z.enum(["info", "pages", "posts", "plugins", "settings"]) });

function adminOnly(err: unknown, what: string): ProviderToolResult | null {
  if (err instanceof ProviderError && (err.status === 401 || err.status === 403)) {
    return fail(`WordPress only shows ${what} to an Administrator. The connected account can't see them; reconnect with an Administrator's Application Password, or check them in WP Admin.`);
  }
  return null;
}

async function wordpressTool(ctx: ToolCtx, what: z.infer<typeof wordpressInput>["what"]): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "wordpress");
  if (!cred) return notConnected("wordpress");
  const f = ctx.fetchImpl;
  switch (what) {
    case "info": {
      const root = await siteFetch<{ name?: string; description?: string; url?: string; home?: string; timezone_string?: string; namespaces?: string[] }>(
        "wordpress",
        cred,
        "/",
        { fetchImpl: f },
      );
      const ns = root.namespaces ?? [];
      return ok({
        name: root.name ?? null,
        tagline: root.description ?? null,
        siteUrl: root.url ?? null,
        homeUrl: root.home ?? null,
        timezone: root.timezone_string ?? null,
        seoPlugins: ns.filter((n) => n in SEO_NAMESPACES).map((n) => SEO_NAMESPACES[n]),
        woocommerce: ns.some((n) => n.startsWith("wc/")),
        apiNamespaces: ns.slice(0, 40),
      });
    }
    case "pages":
    case "posts": {
      const route = what === "pages" ? "/wp/v2/pages" : "/wp/v2/posts";
      const base = { per_page: "20", orderby: "modified", order: "desc", _fields: "id,title,status,link,modified,slug" };
      let items: { id: number; title?: { rendered?: string }; status: string; link: string; modified: string; slug: string }[];
      try {
        items = await siteFetch("wordpress", cred, route, { query: { ...base, status: "publish,future,draft,pending,private" }, fetchImpl: f });
      } catch (err) {
        if (!(err instanceof ProviderError) || ![400, 401, 403].includes(err.status)) throw err;
        // Accounts that can't see drafts still see what is published.
        items = await siteFetch("wordpress", cred, route, { query: base, fetchImpl: f });
      }
      return ok({
        [what]: items.map((p) => ({
          title: clipText((p.title?.rendered ?? "").replace(/<[^>]*>/g, ""), 150),
          status: p.status,
          link: p.link,
          slug: p.slug,
          modified: p.modified,
        })),
      });
    }
    case "plugins": {
      try {
        const plugins = await siteFetch<{ plugin: string; name: string; status: string; version: string }[]>("wordpress", cred, "/wp/v2/plugins", {
          query: { _fields: "plugin,name,status,version" },
          fetchImpl: f,
        });
        return ok({ plugins: plugins.map((p) => ({ name: p.name, status: p.status, version: p.version })) });
      } catch (err) {
        const denied = adminOnly(err, "plugins");
        if (denied) return denied;
        throw err;
      }
    }
    case "settings": {
      try {
        const s = await siteFetch<Record<string, unknown>>("wordpress", cred, "/wp/v2/settings", { fetchImpl: f });
        const pick = ["title", "description", "url", "show_on_front", "page_on_front", "page_for_posts", "posts_per_page", "default_comment_status", "timezone", "language"];
        return ok({
          settings: Object.fromEntries(pick.filter((k) => k in s).map((k) => [k, s[k]])),
          searchEngineVisibility:
            "blog_public" in s
              ? s.blog_public === 0 || s.blog_public === "0" || s.blog_public === false
                ? "Discourage search engines is ON (the site asks not to be indexed)"
                : "Visible to search engines"
              : "Not exposed by the REST API. Check Settings > Reading in WP Admin, or audit the home page for a noindex robots tag.",
        });
      } catch (err) {
        const denied = adminOnly(err, "settings");
        if (denied) return denied;
        throw err;
      }
    }
  }
}

// ---------- Webflow ----------

interface WfDomain {
  id: string;
  url: string;
  lastPublished?: string | null;
}

export interface WfSite {
  id: string;
  displayName?: string;
  shortName?: string;
  lastPublished?: string | null;
  lastUpdated?: string | null;
  previewUrl?: string | null;
  customDomains?: WfDomain[];
}

/** A Webflow site by id, name or domain; the only site when the token covers one and nothing is given. */
export async function findWebflowSite(token: string, query: string | undefined, fetchImpl?: FetchLike): Promise<WfSite | null> {
  const sites = await webflowSites(token, fetchImpl);
  if (!query) return sites.length === 1 ? (sites[0] ?? null) : null;
  const q = hostOf(query).replace(/^www\./, "");
  return (
    sites.find(
      (s) =>
        s.id === query.trim() ||
        s.shortName?.toLowerCase() === q ||
        s.displayName?.toLowerCase() === query.trim().toLowerCase() ||
        `${s.shortName ?? ""}.webflow.io` === q ||
        (s.customDomains ?? []).some((d) => hostOf(d.url).replace(/^www\./, "") === q),
    ) ?? null
  );
}

export async function webflowDomains(token: string, siteId: string, fetchImpl?: FetchLike): Promise<WfDomain[]> {
  return (
    (await providerFetch<{ customDomains?: WfDomain[] }>("webflow", token, `/sites/${encodeURIComponent(siteId)}/custom_domains`, { fetchImpl }))
      .customDomains ?? []
  );
}

const webflowInput = z.object({
  what: z.enum(["sites", "site", "pages"]),
  site: z.string().trim().min(1).max(253).optional(),
});

async function webflowTool(ctx: ToolCtx, input: z.infer<typeof webflowInput>): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "webflow");
  if (!cred) return notConnected("webflow");
  if (input.what === "sites") {
    const sites = await webflowSites(cred.token, ctx.fetchImpl);
    return ok({
      sites: sites.map((s) => ({
        id: s.id,
        name: s.displayName ?? s.shortName ?? null,
        webflowDomain: s.shortName ? `${s.shortName}.webflow.io` : null,
        customDomains: (s.customDomains ?? []).map((d) => d.url),
        lastPublished: s.lastPublished ?? null,
        lastUpdated: s.lastUpdated ?? null,
      })),
    });
  }
  const site = await findWebflowSite(cred.token, input.site, ctx.fetchImpl);
  if (!site) return fail(input.site ? await noMatch("webflow", cred, input.site, ctx.fetchImpl) : "Say which Webflow site (name or domain).");
  if (input.what === "site") {
    const domains = await webflowDomains(cred.token, site.id, ctx.fetchImpl);
    const unpublished = Boolean(site.lastUpdated && site.lastPublished && site.lastUpdated > site.lastPublished);
    return ok({
      id: site.id,
      name: site.displayName ?? null,
      webflowDomain: site.shortName ? `${site.shortName}.webflow.io` : null,
      lastPublished: site.lastPublished ?? null,
      lastUpdated: site.lastUpdated ?? null,
      hasUnpublishedChanges: unpublished,
      customDomains: domains.map((d) => ({ domain: d.url, lastPublished: d.lastPublished ?? null })),
    });
  }
  interface WfPage {
    id: string;
    title?: string;
    slug?: string;
    publishedPath?: string;
    draft?: boolean;
    archived?: boolean;
    collectionId?: string | null;
    lastUpdated?: string;
    seo?: { title?: string | null; description?: string | null };
    openGraph?: { title?: string | null; description?: string | null };
  }
  const pages = await readPages<WfPage>({ size: 100, maxPages: 5, id: (p) => p.id }, async (page) =>
    (
      await providerFetch<{ pages?: WfPage[] }>(
        "webflow",
        cred.token,
        `/sites/${encodeURIComponent(site.id)}/pages?limit=100&offset=${(page - 1) * 100}`,
        { fetchImpl: ctx.fetchImpl },
      )
    ).pages,
  );
  return ok({
    site: site.displayName ?? site.id,
    total: pages.more ? `at least ${pages.rows.length}` : pages.rows.length,
    pages: pages.rows.map((p) => ({
      title: p.title ?? null,
      path: p.publishedPath ?? (p.slug ? `/${p.slug}` : "/"),
      draft: p.draft ?? false,
      archived: p.archived ?? false,
      cmsTemplate: Boolean(p.collectionId),
      seoTitle: clipText(p.seo?.title, 200),
      seoDescription: clipText(p.seo?.description, 300),
      ogTitle: clipText(p.openGraph?.title, 200),
      lastUpdated: p.lastUpdated ?? null,
    })),
  });
}

// ---------- Render ----------

export interface RenderService {
  id: string;
  name: string;
  slug?: string;
  type?: string;
  repo?: string | null;
  branch?: string | null;
  suspended?: string;
  updatedAt?: string;
  dashboardUrl?: string;
  serviceDetails?: { url?: string | null };
}

/** A Render service by id, name, slug or URL. */
export async function findRenderService(token: string, query: string, fetchImpl?: FetchLike): Promise<RenderService | null> {
  const q = hostOf(query);
  const { rows: services } = await renderServices(token, fetchImpl);
  return (
    services.find(
      (s) =>
        s.id === query.trim() ||
        s.name.toLowerCase() === query.trim().toLowerCase() ||
        s.slug?.toLowerCase() === q ||
        (s.serviceDetails?.url ? hostOf(s.serviceDetails.url) === q : false),
    ) ?? null
  );
}

const renderInput = z.object({
  what: z.enum(["services", "deploys"]),
  service: z.string().trim().min(1).max(253).optional(),
});

async function renderTool(ctx: ToolCtx, input: z.infer<typeof renderInput>): Promise<ProviderToolResult> {
  const cred = await credentialOf(ctx, "render");
  if (!cred) return notConnected("render");
  if (input.what === "services") {
    const services = await renderServices(cred.token, ctx.fetchImpl);
    return ok(
      shownRows(
        "services",
        services,
        (s) => ({
          id: s.id,
          name: s.name,
          type: s.type ?? null,
          url: s.serviceDetails?.url ?? null,
          repo: s.repo ?? null,
          branch: s.branch ?? null,
          suspended: s.suspended === "suspended",
        }),
        100,
      ),
    );
  }
  if (!input.service) return fail("Give the service name, id or URL.");
  const service = await findRenderService(cred.token, input.service, ctx.fetchImpl);
  if (!service) return fail(await noMatch("render", cred, input.service, ctx.fetchImpl));
  const rows = await providerFetch<
    { deploy?: { id: string; status?: string; trigger?: string; createdAt?: string; finishedAt?: string | null; commit?: { id?: string; message?: string } } }[]
  >("render", cred.token, `/services/${encodeURIComponent(service.id)}/deploys?limit=10`, { fetchImpl: ctx.fetchImpl });
  return ok({
    service: service.name,
    url: service.serviceDetails?.url ?? null,
    repo: service.repo ?? null,
    branch: service.branch ?? null,
    recentDeploys: rows.flatMap((r) =>
      r.deploy
        ? [
            {
              status: r.deploy.status ?? null,
              trigger: r.deploy.trigger ?? null,
              commit: r.deploy.commit?.message ? clipText(r.deploy.commit.message.split("\n")[0] ?? "", 120) : null,
              sha: r.deploy.commit?.id?.slice(0, 7) ?? null,
              createdAt: r.deploy.createdAt ?? null,
              finishedAt: r.deploy.finishedAt ?? null,
            },
          ]
        : [],
    ),
  });
}

// ---------- list_connected_services ----------

/** What one connected service can see, for list_connected_services. */
export async function summarizePlatform(provider: Provider, cred: Credential, fetchImpl?: FetchLike): Promise<unknown> {
  switch (provider) {
    case "vercel": {
      const projects = await vercelProjects(cred, fetchImpl);
      return shownRows("projects", projects, (p) => ({ name: p.name, domains: (p.targets?.production?.alias ?? []).slice(0, 3) }));
    }
    case "gitlab": {
      const projects = await gitlabProjects(cred.token, fetchImpl);
      return shownRows("projects", projects, (p) => ({ repo: p.path_with_namespace, defaultBranch: p.default_branch ?? null }));
    }
    case "shopify": {
      const { shop } = await siteFetch<{ shop: { name?: string; domain?: string; myshopify_domain?: string } }>("shopify", cred, "/shop.json", { fetchImpl });
      return { store: shop.name ?? null, domain: shop.domain ?? null, myshopifyDomain: shop.myshopify_domain ?? cred.site ?? null };
    }
    case "wordpress":
      return { site: cred.site ?? null, user: cred.user ?? null };
    case "webflow": {
      const sites = await webflowSites(cred.token, fetchImpl);
      return { sites: sites.map((s) => ({ name: s.displayName ?? s.shortName ?? s.id, domains: (s.customDomains ?? []).map((d) => d.url) })) };
    }
    case "render": {
      const services = await renderServices(cred.token, fetchImpl);
      return shownRows("services", services, (s) => ({ name: s.name, type: s.type ?? null, url: s.serviceDetails?.url ?? null }));
    }
    default:
      return null;
  }
}

// ---------- Tool definitions and dispatch ----------

export const PLATFORM_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "vercel_project",
    description:
      "Read Vercel. what='projects': every project with its framework, linked repository and production domains. what='deployments' (needs project): the 10 latest deployments with state (READY, ERROR, BUILDING, CANCELED), target (production or preview), URL, branch and commit message. what='domains' (needs project): the project's domains, whether each is verified and where it redirects. what='build_error' (needs project or deployment id): why the latest failed deployment failed, with the end of its build log. Use it for failed builds, 'my change is not live', preview URLs and domain problems on Vercel.",
    input_schema: {
      type: "object",
      properties: {
        what: { type: "string", enum: ["projects", "deployments", "domains", "build_error"] },
        project: { type: "string", description: "Project name or one of its domains." },
        deployment: { type: "string", description: "A deployment id (dpl_...), for build_error." },
      },
      required: ["what"],
    },
    eager_input_streaming: true,
  },
  {
    name: "gitlab_repo",
    description:
      "Read a gitlab.com project: default branch, the 10 latest commits and the files and folders at its root. Use it to find where a site's pages, head tags, robots.txt, sitemap or redirects are defined.",
    input_schema: {
      type: "object",
      properties: { repo: { type: "string", description: "Project path, e.g. group/name or group/subgroup/name" } },
      required: ["repo"],
    },
    eager_input_streaming: true,
  },
  {
    name: "gitlab_read_file",
    description:
      "Read one file (or list one folder) in a gitlab.com project, at the default branch or a given branch. Read a file before proposing any change to it, so the change matches its exact current text.",
    input_schema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Project path, e.g. group/name" },
        path: { type: "string", description: "Path from the repository root" },
        ref: { type: "string", description: "Branch, tag or commit; default branch when omitted." },
      },
      required: ["repo", "path"],
    },
    eager_input_streaming: true,
  },
  {
    name: "gitlab_search_code",
    description: "Search a gitlab.com project's code for text (a tag, a component, a setting), returning matching file paths.",
    input_schema: {
      type: "object",
      properties: {
        repo: { type: "string", description: "Project path, e.g. group/name" },
        query: { type: "string", description: "What to find, e.g. og:title or noindex" },
      },
      required: ["repo", "query"],
    },
    eager_input_streaming: true,
  },
  {
    name: "shopify_store",
    description:
      "Read the connected Shopify store. what='shop': name, primary domain, plan, and whether the storefront password is on (a password-protected store can't be indexed). what='themes': themes and which one is live. what='asset' (needs key): one theme file of the live theme (or theme_id), e.g. layout/theme.liquid for head tags, templates/product.json, sections/header.liquid, or templates/robots.txt.liquid for a custom robots.txt. what='pages': online store pages with their path and whether they are published. what='redirects': URL redirects (from, to). Use it for Shopify SEO, tracking tag, robots and redirect questions.",
    input_schema: {
      type: "object",
      properties: {
        what: { type: "string", enum: ["shop", "themes", "asset", "pages", "redirects"] },
        key: { type: "string", description: "Theme file key for what='asset', e.g. layout/theme.liquid" },
        theme_id: { type: "number", description: "Theme id; the live theme when omitted." },
      },
      required: ["what"],
    },
    eager_input_streaming: true,
  },
  {
    name: "wordpress_site",
    description:
      "Read the connected WordPress site. what='info': site name, URLs, which SEO plugin is active (Yoast, Rank Math, ...) and whether WooCommerce runs. what='pages' or 'posts': the 20 most recently changed, with status (publish, draft, private, ...) and link. what='plugins': installed plugins with active or inactive and version (Administrator only). what='settings': home page setup and, when exposed, search engine visibility (Administrator only). Use it to explain WordPress problems and say exactly which screen to change.",
    input_schema: {
      type: "object",
      properties: { what: { type: "string", enum: ["info", "pages", "posts", "plugins", "settings"] } },
      required: ["what"],
    },
    eager_input_streaming: true,
  },
  {
    name: "webflow_site",
    description:
      "Read Webflow. what='sites': the sites this token covers, their domains and when each was last published. what='site': one site's custom domains, last published time and whether it has unpublished changes. what='pages': the site's pages with path, SEO title and description, Open Graph title, draft and archived flags. Use it for Webflow SEO tags, 'my change is not live' and domain questions.",
    input_schema: {
      type: "object",
      properties: {
        what: { type: "string", enum: ["sites", "site", "pages"] },
        site: { type: "string", description: "Site name or domain; can be left out when the token covers one site." },
      },
      required: ["what"],
    },
    eager_input_streaming: true,
  },
  {
    name: "render_service",
    description:
      "Read Render. what='services': every service with its type, URL, repository and branch. what='deploys' (needs service): the 10 latest deploys with status (live, build_failed, update_failed, canceled, ...), trigger and commit message. Use it for failed deploys and 'my change is not live' on Render.",
    input_schema: {
      type: "object",
      properties: {
        what: { type: "string", enum: ["services", "deploys"] },
        service: { type: "string", description: "Service name, id or URL." },
      },
      required: ["what"],
    },
    eager_input_streaming: true,
  },
];

export const PLATFORM_TOOL_NAMES = new Set(PLATFORM_TOOLS.map((t) => t.name));

/** Run one of the tools above. Throws ProviderError for the caller to turn into a result. */
export async function runPlatformTool(name: string, input: unknown, ctx: ToolCtx): Promise<ProviderToolResult> {
  switch (name) {
    case "vercel_project": {
      const p = vercelInput.safeParse(input);
      return p.success ? vercelTool(ctx, p.data) : fail("Invalid input: what is required; project is a name or domain.");
    }
    case "gitlab_repo": {
      const p = glRepoInput.safeParse(input);
      return p.success ? gitlabRepo(ctx, p.data.repo) : fail("Invalid input: repo must be a project path like group/name.");
    }
    case "gitlab_read_file": {
      const p = glFileInput.safeParse(input);
      return p.success ? gitlabReadFile(ctx, p.data.repo, p.data.path, p.data.ref) : fail("Invalid input: repo (group/name) and path are required.");
    }
    case "gitlab_search_code": {
      const p = glSearchInput.safeParse(input);
      return p.success ? gitlabSearchCode(ctx, p.data.repo, p.data.query) : fail("Invalid input: repo and query are required.");
    }
    case "shopify_store": {
      const p = shopifyInput.safeParse(input);
      return p.success ? shopifyTool(ctx, p.data) : fail("Invalid input: what is required.");
    }
    case "wordpress_site": {
      const p = wordpressInput.safeParse(input);
      return p.success ? wordpressTool(ctx, p.data.what) : fail("Invalid input: what is required.");
    }
    case "webflow_site": {
      const p = webflowInput.safeParse(input);
      return p.success ? webflowTool(ctx, p.data) : fail("Invalid input: what is required.");
    }
    case "render_service": {
      const p = renderInput.safeParse(input);
      return p.success ? renderTool(ctx, p.data) : fail("Invalid input: what is required.");
    }
    default:
      return fail(`Unknown tool ${name}.`);
  }
}

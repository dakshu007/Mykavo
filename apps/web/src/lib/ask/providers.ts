import { createHash } from "node:crypto";
import { MORE_FIELDS, MORE_HELP } from "@/lib/ask/more-help";
import { SiteTransportError, assertHttpsUrl, pinnedSiteFetch } from "@/lib/ask/site-transport";

/**
 * Thin clients for the services Ask Kavo (Beta) can connect, called with the
 * customer's own credentials:
 *   Hosting: Netlify, Vercel, Render. DNS and CDN: Cloudflare.
 *   Code: GitHub, GitLab (gitlab.com). Site builders: WordPress, Shopify, Webflow.
 *   Read-only, in more-services.ts: AWS, DigitalOcean, Railway, Fly.io,
 *   Heroku, Bunny.net, Fastly, WooCommerce, Wix, Squarespace, Ghost, HubSpot.
 *   Read-only, in extra-services.ts: CircleCI, Azure DevOps, Linode, Vultr,
 *   Hetzner, Kinsta, WP Engine, BigCommerce, Contentful, Sanity, Storyblok,
 *   Prismic.
 *   Read-only, in cloud-services.ts: Google Cloud with Firebase, Azure,
 *   Jenkins, TeamCity, Octopus Deploy, Argo CD.
 *   Read-only, in dns-services.ts: Hostinger, GoDaddy, NS1, KeyCDN, Gcore,
 *   DNS Made Easy.
 *   Read-only, in site-services.ts: Strapi, Drupal, Contentstack, Builder.io,
 *   Magento, Duda. In network-services.ts: OVHcloud, Akamai, Harness.
 * Fixed API hosts for every service except the ones that live on the
 * customer's own host (WordPress, WooCommerce, Ghost, Shopify, Jenkins,
 * TeamCity, Octopus Deploy, Argo CD, Strapi, Drupal, Magento), so those calls
 * go through the SSRF-pinned transport (site-transport.ts). Every call
 * has a timeout, and errors never include a token, password or secret.
 */

/** Services Kavo only reads, all through the one connected_service tool (more-services.ts). */
export const MORE_PROVIDERS = [
  "aws",
  "digitalocean",
  "railway",
  "fly",
  "heroku",
  "bunny",
  "fastly",
  "woocommerce",
  "wix",
  "squarespace",
  "ghost",
  "hubspot",
  "circleci",
  "azuredevops",
  "linode",
  "vultr",
  "hetzner",
  "kinsta",
  "wpengine",
  "bigcommerce",
  "contentful",
  "sanity",
  "storyblok",
  "prismic",
  "googlecloud",
  "azure",
  "jenkins",
  "teamcity",
  "octopus",
  "argocd",
  "hostinger",
  "godaddy",
  "ns1",
  "keycdn",
  "gcore",
  "dnsmadeeasy",
  "strapi",
  "drupal",
  "contentstack",
  "builder",
  "magento",
  "duda",
  "ovh",
  "akamai",
  "harness",
] as const;
export type MoreProvider = (typeof MORE_PROVIDERS)[number];

export function isMoreProvider(v: unknown): v is MoreProvider {
  return typeof v === "string" && (MORE_PROVIDERS as readonly string[]).includes(v);
}

export type Provider =
  | "cloudflare"
  | "netlify"
  | "github"
  | "vercel"
  | "gitlab"
  | "shopify"
  | "wordpress"
  | "webflow"
  | "render"
  | MoreProvider;

export const PROVIDERS: Provider[] = [
  "netlify",
  "vercel",
  "render",
  "cloudflare",
  "github",
  "gitlab",
  "wordpress",
  "shopify",
  "webflow",
  ...MORE_PROVIDERS,
];

export function isProvider(v: unknown): v is Provider {
  return typeof v === "string" && (PROVIDERS as string[]).includes(v);
}

/** Services reached on a fixed API host. */
export type FixedProvider = Exclude<Provider, "shopify" | "wordpress" | MoreProvider>;
/** Services reached on the customer's own host. */
export type SiteProvider = Extract<Provider, "shopify" | "wordpress">;

const BASES: Record<FixedProvider, string> = {
  cloudflare: "https://api.cloudflare.com/client/v4",
  netlify: "https://api.netlify.com/api/v1",
  github: "https://api.github.com",
  vercel: "https://api.vercel.com",
  gitlab: "https://gitlab.com/api/v4",
  webflow: "https://api.webflow.com/v2",
  render: "https://api.render.com/v1",
};

/** The Shopify Admin API version every call is pinned to (quarterly releases, supported for a year). */
export const SHOPIFY_API_VERSION = "2026-10";
export const SHOPIFY_STORE_PATTERN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/**
 * What is stored (encrypted) for one connection. `token` is the secret
 * (access token, API key, Application Password, or a Shopify client secret).
 * `site` is a WordPress site or Shopify store address, `user` a WordPress
 * username or Shopify client ID, `team` the Vercel team the token works in.
 * What the others put in `site` and `user` is said in more-help.ts.
 */
export interface Credential {
  token: string;
  site?: string;
  user?: string;
  team?: string;
}

/** The string encrypted into IntegrationCredential.tokenEnc. */
export function encodeCredential(c: Credential): string {
  const out: Credential = { token: c.token };
  if (c.site) out.site = c.site;
  if (c.user) out.user = c.user;
  if (c.team) out.team = c.team;
  return JSON.stringify(out);
}

/**
 * Reads a decrypted tokenEnc. Rows saved before credentials became JSON hold
 * the bare token, so anything that is not a JSON object with a string token
 * is that token.
 */
export function decodeCredential(plain: string): Credential {
  try {
    const parsed: unknown = JSON.parse(plain);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const o = parsed as Record<string, unknown>;
      if (typeof o.token === "string") {
        return {
          token: o.token,
          ...(typeof o.site === "string" && o.site ? { site: o.site } : {}),
          ...(typeof o.user === "string" && o.user ? { user: o.user } : {}),
          ...(typeof o.team === "string" && o.team ? { team: o.team } : {}),
        };
      }
    }
  } catch {
    // a bare token
  }
  return { token: plain };
}

export function asCredential(value: string | Credential): Credential {
  return typeof value === "string" ? { token: value } : value;
}

export class ProviderError extends Error {
  constructor(
    public readonly provider: Provider,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** The fetch used for provider calls; tests replace it. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const LABELS: Record<Provider, string> = {
  cloudflare: "Cloudflare",
  netlify: "Netlify",
  github: "GitHub",
  vercel: "Vercel",
  gitlab: "GitLab",
  shopify: "Shopify",
  wordpress: "WordPress",
  webflow: "Webflow",
  render: "Render",
  aws: "AWS",
  digitalocean: "DigitalOcean",
  railway: "Railway",
  fly: "Fly.io",
  heroku: "Heroku",
  bunny: "Bunny.net",
  fastly: "Fastly",
  woocommerce: "WooCommerce",
  wix: "Wix",
  squarespace: "Squarespace",
  ghost: "Ghost",
  hubspot: "HubSpot",
  circleci: "CircleCI",
  azuredevops: "Azure DevOps",
  linode: "Linode (Akamai)",
  vultr: "Vultr",
  hetzner: "Hetzner",
  kinsta: "Kinsta",
  wpengine: "WP Engine",
  bigcommerce: "BigCommerce",
  contentful: "Contentful",
  sanity: "Sanity",
  storyblok: "Storyblok",
  prismic: "Prismic",
  googlecloud: "Google Cloud",
  azure: "Azure",
  jenkins: "Jenkins",
  teamcity: "TeamCity",
  octopus: "Octopus Deploy",
  argocd: "Argo CD",
  hostinger: "Hostinger",
  godaddy: "GoDaddy",
  ns1: "NS1",
  keycdn: "KeyCDN",
  gcore: "Gcore",
  dnsmadeeasy: "DNS Made Easy",
  strapi: "Strapi",
  drupal: "Drupal",
  contentstack: "Contentstack",
  builder: "Builder.io",
  magento: "Magento",
  duda: "Duda",
  ovh: "OVHcloud",
  akamai: "Akamai",
  harness: "Harness",
};

export function label(provider: Provider): string {
  return LABELS[provider];
}

/** Removes any secret that a service echoed back, so it can never reach a message. */
function scrub(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("[hidden]");
  return out;
}

/** The most useful line from an API error body, whatever shape the service uses. */
export function errorDetail(body: unknown): string {
  if (!body || typeof body !== "object") return typeof body === "string" ? body : "";
  const o = body as Record<string, unknown>;
  const first = (v: unknown): string => {
    if (typeof v === "string") return v;
    if (Array.isArray(v)) return v.map(first).find(Boolean) ?? "";
    if (v && typeof v === "object") {
      const inner = v as Record<string, unknown>;
      if (typeof inner.message === "string") return inner.message;
      return Object.entries(inner)
        .map(([k, val]) => {
          const t = first(val);
          return t ? `${k} ${t}` : "";
        })
        .find(Boolean) ?? "";
    }
    return "";
  };
  return first(o.message) || first(o.errors) || first(o.error_description) || first(o.error) || first(o.msg) || "";
}

/** The message in an XML error body (AWS), or "". */
function xmlErrorDetail(text: string): string {
  return /<Message>([^<]{1,500})<\/Message>/.exec(text)?.[1] ?? "";
}

/** The body of a good answer as text; a redirect or an error becomes a ProviderError. */
async function readText(provider: Provider, res: Response, secrets: string[]): Promise<string> {
  if (res.status >= 300 && res.status < 400) {
    let where = "";
    try {
      const loc = new URL(res.headers.get("location") ?? "", "https://x.invalid");
      if (loc.hostname !== "x.invalid") where = ` (${loc.hostname}${loc.pathname === "/" ? "" : loc.pathname.slice(0, 60)})`;
    } catch {
      // no usable Location
    }
    throw new ProviderError(
      provider,
      res.status,
      `The address redirects somewhere else${where}. Reconnect using the final address, starting with https.`,
    );
  }
  if (!res.ok) {
    let detail = "";
    try {
      const text = await res.text();
      try {
        detail = errorDetail(JSON.parse(text));
      } catch {
        detail = xmlErrorDetail(text);
      }
    } catch {
      // no body
    }
    // GitHub answers 403, not only 429, over a rate limit.
    const limited =
      res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(detail)));
    const reason = limited
      ? "Too many requests right now. Try again in a minute."
      : res.status === 401 || res.status === 403
        ? "The token was refused or lacks a permission this needs."
        : res.status === 404
          ? "Not found, or the token cannot see it."
          : `Request failed (HTTP ${res.status}).`;
    const clean = scrub(detail, secrets).replace(/\s+/g, " ").trim().slice(0, 200);
    throw new ProviderError(provider, res.status, clean ? `${reason} ${clean}` : reason);
  }
  return res.status === 204 ? "" : await res.text();
}

async function readResponse<T>(provider: Provider, res: Response, secrets: string[]): Promise<T> {
  const text = await readText(provider, res, secrets);
  if (!text.trim()) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError(
      provider,
      res.status,
      provider === "wordpress"
        ? "The site did not answer like the WordPress REST API. Check the address and that the REST API is not blocked."
        : `${label(provider)} sent a response Kavo could not read.`,
    );
  }
}

export async function providerFetch<T>(
  provider: FixedProvider,
  token: string,
  path: string,
  init: { method?: string; body?: unknown; fetchImpl?: FetchLike } = {},
): Promise<T> {
  const doFetch: FetchLike = init.fetchImpl ?? ((u, i) => fetch(u, i));
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: provider === "github" ? "application/vnd.github+json" : "application/json",
    "user-agent": "MyKavo-AskKavo",
  };
  if (provider === "github") headers["x-github-api-version"] = "2022-11-28";
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let res: Response;
  try {
    res = await doFetch(`${BASES[provider]}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ProviderError(provider, 0, `${label(provider)} could not be reached.`);
  }
  return readResponse<T>(provider, res, [token]);
}

export interface ServiceRequest {
  method?: string;
  headers: Record<string, string>;
  body?: string;
  /** Every secret in this request, so none can come back in an error. */
  secrets: string[];
  /** true when the host is the customer's own: the call is pinned to a checked public address. */
  hosted?: boolean;
  fetchImpl?: FetchLike;
}

/** One call to a service in more-services.ts, returned as text. The caller builds the URL and headers. */
export async function serviceText(provider: Provider, url: string, req: ServiceRequest): Promise<string> {
  const init = { method: req.method ?? "GET", headers: { "user-agent": "MyKavo-AskKavo", accept: "application/json", ...req.headers }, body: req.body };
  if (req.hosted) return readText(provider, await siteTransport(provider, url, init, req.fetchImpl), req.secrets);
  const doFetch: FetchLike = req.fetchImpl ?? ((u, i) => fetch(u, i));
  let res: Response;
  try {
    // A key must never follow a redirect to another host.
    res = await doFetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ProviderError(provider, 0, `${label(provider)} could not be reached.`);
  }
  return readText(provider, res, req.secrets);
}

export async function serviceJson<T>(provider: Provider, url: string, req: ServiceRequest): Promise<T> {
  const text = await serviceText(provider, url, req);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError(
      provider,
      200,
      req.hosted
        ? `The site did not answer like ${label(provider)}. Check the address, and that a security plugin or firewall is not blocking the API.`
        : `${label(provider)} sent a response Kavo could not read.`,
    );
  }
}

/** Adds Vercel's team scope to a path when the token works in a team. */
export function vercelPath(path: string, team?: string): string {
  if (!team) return path;
  return `${path}${path.includes("?") ? "&" : "?"}teamId=${encodeURIComponent(team)}`;
}

// ---------- Customer-hosted services: WordPress and Shopify ----------

const IPV4_LITERAL = /^\d{1,3}(\.\d{1,3}){3}$/;
const HOSTNAME = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)+$/;

/**
 * A WordPress site address as Kavo stores it: https only, a real hostname
 * (no IP addresses, no ports, no credentials), the install's folder kept and
 * anything after it dropped. Throws ProviderError with a friendly message.
 * Whether the host resolves to a public address is checked on every call.
 */
export function normalizeWordPressSite(raw: string, provider: Provider = "wordpress"): string {
  const fail = (m: string) => new ProviderError(provider, 400, m);
  const input = raw.trim();
  if (!input) throw fail("Enter the site's address, e.g. https://example.com.");
  if (/^http:\/\//i.test(input)) throw fail(`The site must use https.${provider === "wordpress" ? " Application Passwords only work over https." : ""}`);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    throw fail("That is not a valid site address.");
  }
  if (url.protocol !== "https:") throw fail("The site must use https.");
  if (url.username || url.password) throw fail("Leave the username and password out of the address.");
  if (url.port && url.port !== "443") throw fail("Sites on a custom port can't be connected.");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (IPV4_LITERAL.test(host) || host.startsWith("[")) throw fail("Use the site's domain name, not an IP address.");
  if (!HOSTNAME.test(host)) throw fail("That is not a valid site address.");
  const path = url.pathname
    .replace(provider === "ghost" ? /\/ghost(\/.*)?$/i : /\/(wp-json|wp-admin|wp-login\.php)(\/.*)?$/i, "")
    .replace(/\/+$/, "");
  if (/[^A-Za-z0-9._~%/-]/.test(path) || path.length > 200) throw fail("That is not a valid site address.");
  return `https://${host}${path}`;
}

/** A Shopify store as `name.myshopify.com`, from that, a bare store name or an admin URL. Throws ProviderError. */
export function normalizeShopifyStore(raw: string): string {
  let s = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
  if (/^[a-z0-9][a-z0-9-]*$/.test(s)) s = `${s}.myshopify.com`;
  if (!SHOPIFY_STORE_PATTERN.test(s) || s.length > 120) {
    throw new ProviderError(
      "shopify",
      400,
      "Enter the store's myshopify.com address, e.g. your-store.myshopify.com. You'll find it under Settings > Domains.",
    );
  }
  return s;
}

/** The URL of a WordPress REST route. ?rest_route= works with and without pretty permalinks. */
export function wordpressUrl(site: string, route: string, query: Record<string, string> = {}): string {
  const params = new URLSearchParams(query).toString();
  return `${site}/?rest_route=${encodeURI(route)}${params ? `&${params}` : ""}`;
}

async function siteTransport(provider: Provider, url: string, init: RequestInit & { body?: string }, fetchImpl?: FetchLike): Promise<Response> {
  try {
    // Tests inject fetch; the address rules still apply to them.
    assertHttpsUrl(url);
    if (fetchImpl) return await fetchImpl(url, { ...init, redirect: "manual" });
    return await pinnedSiteFetch(url, {
      method: init.method,
      headers: init.headers as Record<string, string>,
      body: init.body,
    });
  } catch (err) {
    if (err instanceof SiteTransportError) throw new ProviderError(provider, 0, err.message);
    throw new ProviderError(provider, 0, provider === "shopify" ? "Shopify could not be reached." : "The site could not be reached.");
  }
}

/** Short-lived Admin API tokens from Shopify's client credentials grant, per store and app. */
const shopifyTokens = new Map<string, { token: string; expiresAt: number }>();

/** The refusals Shopify documents for the client credentials grant, and what fixes each. */
const SHOPIFY_OAUTH_ERRORS: [code: string, message: string][] = [
  [
    "shop_not_permitted",
    "This app can't be used on this store. A client ID and secret only work when the app and the store belong to the same Shopify organization, so create the app from the Dev Dashboard of the organization that owns the store.",
  ],
  ["application_cannot_be_found", "Shopify can't find an app with this client ID. Copy the Client ID again from the app's Settings in the Dev Dashboard."],
  [
    "app_not_installed",
    "The app is not installed on this store yet. Install it from the Dev Dashboard, check the store address is exactly its myshopify.com address, then try again.",
  ],
];

/**
 * The token for Shopify Admin API calls. A legacy custom app's Admin API
 * access token is used as it is. For an app made in the Dev Dashboard (client
 * ID + secret), the secret is exchanged for a 24 hour token, cached until
 * shortly before it expires.
 */
async function shopifyAccessToken(cred: Credential, fetchImpl?: FetchLike, fresh = false): Promise<string> {
  if (!cred.user) return cred.token;
  const site = normalizeShopifyStore(cred.site ?? "");
  const key = `${site}|${cred.user}|${createHash("sha256").update(cred.token).digest("hex")}`;
  const hit = shopifyTokens.get(key);
  if (!fresh && hit && hit.expiresAt - 5 * 60_000 > Date.now()) return hit.token;
  const res = await siteTransport(
    "shopify",
    `https://${site}/admin/oauth/access_token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", "user-agent": "MyKavo-AskKavo" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: cred.user, client_secret: cred.token }).toString(),
    },
    fetchImpl,
  );
  if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
    const body = await res.text().catch(() => "");
    const known = SHOPIFY_OAUTH_ERRORS.find(([code]) => body.includes(code));
    throw new ProviderError(
      "shopify",
      res.status,
      known?.[1] ??
        "Shopify refused the client ID and secret. Check the app is installed on this store and that both belong to the same Shopify organization.",
    );
  }
  const data = await readResponse<{ access_token?: string; expires_in?: number }>("shopify", res, [cred.token]);
  if (!data?.access_token) throw new ProviderError("shopify", 502, "Shopify did not return an access token.");
  shopifyTokens.set(key, { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3_600) * 1000 });
  return data.access_token;
}

/**
 * A call to a customer-hosted service. WordPress: `path` is a REST route
 * such as /wp/v2/pages, with Basic auth (username + Application Password).
 * Shopify: `path` is under /admin/api/<version>, e.g. /shop.json.
 */
export async function siteFetch<T>(
  provider: SiteProvider,
  cred: Credential,
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string>; fetchImpl?: FetchLike } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", "user-agent": "MyKavo-AskKavo" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  let url: string;
  const secrets = [cred.token];
  if (provider === "wordpress") {
    const site = normalizeWordPressSite(cred.site ?? "");
    if (!cred.user) throw new ProviderError("wordpress", 400, "The WordPress username is missing. Reconnect WordPress.");
    url = wordpressUrl(site, path, init.query);
    headers.authorization = `Basic ${Buffer.from(`${cred.user}:${cred.token}`, "utf8").toString("base64")}`;
  } else {
    const site = normalizeShopifyStore(cred.site ?? "");
    const q = init.query ? `?${new URLSearchParams(init.query).toString()}` : "";
    url = `https://${site}/admin/api/${SHOPIFY_API_VERSION}${path}${q}`;
    const access = await shopifyAccessToken(cred, init.fetchImpl);
    secrets.push(access);
    headers["x-shopify-access-token"] = access;
  }
  const send = () =>
    siteTransport(
      provider,
      url,
      { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) },
      init.fetchImpl,
    );
  let res = await send();
  if (provider === "shopify" && cred.user && (res.status === 401 || res.status === 403)) {
    // The cached token may predate a scope change or a reinstall: ask for a new one, once.
    const access = await shopifyAccessToken(cred, init.fetchImpl, true);
    secrets.push(access);
    headers["x-shopify-access-token"] = access;
    res = await send();
  }
  return readResponse<T>(provider, res, secrets);
}

// ---------- Checking a credential ----------

export interface VerifiedCredential {
  accountLabel: string;
  /** What to store: the input, normalized (site address, Vercel team). */
  credential: Credential;
}

/**
 * Checks a credential works and returns who it belongs to, for the
 * connections list, plus the normalized credential to store. Throws
 * ProviderError when the service refuses it or a field is invalid.
 */
export async function verifyCredential(provider: Provider, input: Credential, fetchImpl?: FetchLike): Promise<VerifiedCredential> {
  const token = input.token;
  switch (provider) {
    case "cloudflare": {
      const readZones = () =>
        providerFetch<{ result: { name: string }[]; result_info?: { total_count?: number } }>(provider, token, "/zones?per_page=5", { fetchImpl });
      const verify = await providerFetch<{ success: boolean; result?: { status?: string } }>(provider, token, "/user/tokens/verify", {
        fetchImpl,
      }).catch((err: unknown) => {
        if (err instanceof ProviderError && [400, 401, 403].includes(err.status)) return err;
        throw err;
      });
      if (!(verify instanceof ProviderError) && (!verify.success || verify.result?.status !== "active")) {
        throw new ProviderError(provider, 401, "This Cloudflare token is not active.");
      }
      // That check only knows user tokens. A token owned by the account is checked by reading its
      // domains, which a dead token is refused too.
      const zones = await readZones().catch((err: unknown) => {
        throw verify instanceof ProviderError ? verify : err;
      });
      const total = zones.result_info?.total_count ?? zones.result.length;
      const first = zones.result[0];
      return {
        accountLabel: `${total} ${total === 1 ? "domain" : "domains"}${first ? ` (${first.name}${total > 1 ? ", ..." : ""})` : ""}`,
        credential: { token },
      };
    }
    case "netlify": {
      const user = await providerFetch<{ email?: string; full_name?: string }>(provider, token, "/user", { fetchImpl });
      return { accountLabel: user.email ?? user.full_name ?? "Netlify account", credential: { token } };
    }
    case "github": {
      const user = await providerFetch<{ login?: string }>(provider, token, "/user", { fetchImpl });
      return { accountLabel: user.login ? `@${user.login}` : "GitHub account", credential: { token } };
    }
    case "vercel": {
      let me: { user?: { username?: string; email?: string; defaultTeamId?: string | null } };
      try {
        me = await providerFetch(provider, token, "/v2/user", { fetchImpl });
      } catch (err) {
        if (!(err instanceof ProviderError) || (err.status !== 401 && err.status !== 403)) throw err;
        // A token limited to one project can't read the account; it works when it can list its project.
        const data = await providerFetch<{ projects?: { name?: string }[] } | { name?: string }[]>(provider, token, "/v10/projects?limit=5", {
          fetchImpl,
        }).catch(() => {
          throw err;
        });
        const projects = (Array.isArray(data) ? data : data.projects) ?? [];
        if (projects.length === 0) throw err;
        const name = projects[0]?.name;
        return { accountLabel: `Vercel project${name ? ` ${name}` : ""}${projects.length > 1 ? ", ..." : ""}`, credential: { token } };
      }
      let teams: { id: string; slug?: string; name?: string }[] = [];
      try {
        teams = (await providerFetch<{ teams?: { id: string; slug?: string; name?: string }[] }>(provider, token, "/v2/teams?limit=100", { fetchImpl }))
          .teams ?? [];
      } catch {
        teams = [];
      }
      // A token scoped to one team sees just that team; otherwise use the account's default team.
      const team =
        teams.length === 1 ? teams[0] : teams.find((t) => t.id === me.user?.defaultTeamId) ?? undefined;
      const who = me.user?.username ? `@${me.user.username}` : me.user?.email ?? "Vercel account";
      return {
        accountLabel: team ? `${who} (${team.name ?? team.slug ?? "team"})` : who,
        credential: { token, ...(team ? { team: team.id } : {}) },
      };
    }
    case "gitlab": {
      const user = await providerFetch<{ username?: string }>(provider, token, "/user", { fetchImpl });
      return { accountLabel: user.username ? `@${user.username}` : "GitLab account", credential: { token } };
    }
    case "webflow": {
      const data = await providerFetch<{ sites?: { displayName?: string; shortName?: string }[] }>(provider, token, "/sites", { fetchImpl });
      const sites = data.sites ?? [];
      const first = sites[0]?.displayName ?? sites[0]?.shortName;
      return {
        accountLabel: `${sites.length} ${sites.length === 1 ? "site" : "sites"}${first ? ` (${first}${sites.length > 1 ? ", ..." : ""})` : ""}`,
        credential: { token },
      };
    }
    case "render": {
      const owners = await providerFetch<{ owner?: { name?: string; email?: string } }[]>(provider, token, "/owners?limit=20", { fetchImpl });
      const first = owners[0]?.owner;
      return {
        accountLabel: first?.name ?? first?.email ?? "Render account",
        credential: { token },
      };
    }
    case "shopify": {
      const site = normalizeShopifyStore(input.site ?? "");
      const clientId = input.user?.trim() || undefined;
      const credential: Credential = { token, site, ...(clientId ? { user: clientId } : {}) };
      const data = await siteFetch<{ shop?: { name?: string; myshopify_domain?: string } }>("shopify", credential, "/shop.json", { fetchImpl });
      return { accountLabel: `${data.shop?.name ?? "Shopify store"} (${data.shop?.myshopify_domain ?? site})`, credential };
    }
    case "wordpress": {
      const site = normalizeWordPressSite(input.site ?? "");
      const user = input.user?.trim();
      if (!user) throw new ProviderError("wordpress", 400, "Enter the WordPress username the Application Password belongs to.");
      const credential: Credential = { token: token.trim(), site, user };
      let me: { name?: string; slug?: string; roles?: string[] };
      try {
        me = await siteFetch("wordpress", credential, "/wp/v2/users/me", { query: { context: "edit" }, fetchImpl });
      } catch (err) {
        if (err instanceof ProviderError && (err.status === 401 || err.status === 403)) {
          throw new ProviderError(
            "wordpress",
            err.status,
            "WordPress refused the username or Application Password. Check both, and that a security plugin is not blocking the REST API. Some hosts also remove the Authorization header; ask yours to pass it through.",
          );
        }
        throw err;
      }
      const role = me.roles?.[0];
      return {
        accountLabel: `${me.name ?? me.slug ?? user}${role ? `, ${role}` : ""} on ${new URL(site).hostname}`,
        credential,
      };
    }
    default: {
      // Loaded on use: that module builds on this one.
      const { verifyMore } = await import("@/lib/ask/more-services");
      return verifyMore(provider, input, fetchImpl);
    }
  }
}

/** Checks a credential works and returns who it belongs to. Throws ProviderError. */
export async function identify(provider: Provider, credential: string | Credential, fetchImpl?: FetchLike): Promise<string> {
  return (await verifyCredential(provider, asCredential(credential), fetchImpl)).accountLabel;
}

// ---------- Connect screen: where to get each credential ----------

/** Where to create each credential, and exactly which permissions to give it. */
export const TOKEN_HELP: Record<Provider, { url: string; linkLabel?: string; steps: string[] }> = {
  cloudflare: {
    url: "https://dash.cloudflare.com/profile/api-tokens",
    steps: [
      "Create token, name it MyKavo, then start from scratch with a Zone policy.",
      "Scope: all domains, or only the ones you want Kavo to see. Use the Cloudflare account that owns them.",
      "Permissions: Zone > Read, Zone Settings > Read, DNS > Read, and Cache Purge > Purge (lets Kavo clear the cache when you approve it).",
      "For Cloudflare Pages and Workers, also add Account > Cloudflare Pages > Read and Account > Workers Scripts > Read.",
      "Continue to summary, Create token, and copy it: Cloudflare shows it once.",
    ],
  },
  netlify: {
    url: "https://app.netlify.com/user/applications#personal-access-tokens",
    steps: [
      "Sign in to the Netlify account that owns the sites: the token sees only the teams that account belongs to.",
      "New access token, give it a name such as MyKavo, and set an expiry.",
      "If your team signs in with SAML, also tick Allow access to my SAML-based Netlify team.",
      "Copy the token straight away: Netlify shows it once.",
    ],
  },
  github: {
    url: "https://github.com/settings/personal-access-tokens/new",
    steps: [
      "Fine-grained token. Resource owner: the account or organization that owns the repositories (an organization may have to approve the token first).",
      "Repository access: only the repositories Kavo should fix.",
      "Permissions: Contents > Read and write, Pull requests > Read and write, Commit statuses > Read (lets Kavo wait for checks and deploy previews before merging), Metadata > Read. Add Workflows > Read and write only if Kavo should also change GitHub Actions files.",
      "Add Actions > Read to let Kavo see your GitHub Actions runs and why one failed, and Pages > Read if you publish with GitHub Pages.",
    ],
  },
  vercel: {
    url: "https://vercel.com/account/tokens",
    steps: [
      "Create a token, name it MyKavo, and set an expiration.",
      "Scope: the team that owns your projects, then All Projects, or one project to limit Kavo to it.",
      "Kavo works in one team per connection. It only reads, and redeploys only when you approve it.",
    ],
  },
  render: {
    url: "https://dashboard.render.com/u/settings#api-keys",
    steps: [
      "Account Settings > API Keys > Create API key, name it MyKavo, and choose the workspace that owns your services.",
      "Permissions: Services > Read and Deploys > Read. Choose Run for Deploys to let Kavo redeploy when you approve it.",
      "Copy the key straight away: Render shows it once.",
    ],
  },
  gitlab: {
    url: "https://gitlab.com/-/user_settings/personal_access_tokens",
    steps: [
      "Generate token > Legacy token, name it MyKavo, and set an expiry date.",
      "Scopes: read_api lets Kavo read your projects and their CI/CD pipelines. To let Kavo open merge requests you approve, choose api instead.",
      "To limit Kavo to one project, use a project access token instead (the project's Settings > Access tokens, role Developer, same scopes). On gitlab.com that needs a Premium or Ultimate plan.",
      "Only gitlab.com is supported for now.",
    ],
  },
  wordpress: {
    url: "https://make.wordpress.org/core/2020/11/05/application-passwords-integration-guide/",
    linkLabel: "About Application Passwords",
    steps: [
      "In your WordPress admin, open Users > Profile and scroll to Application Passwords.",
      "Type MyKavo as the name, click Add Application Password, and copy it: WordPress shows it once.",
      "An Editor account lets Kavo read pages and posts. Plugins and settings are only visible to an Administrator.",
      "Your site must use https.",
    ],
  },
  shopify: {
    url: "https://dev.shopify.com/dashboard/",
    linkLabel: "Open the Shopify Dev Dashboard",
    steps: [
      "Use the Shopify organization that owns the store: an app from another organization is refused. Apps > Create app > Start from Dev Dashboard, and name it MyKavo.",
      "In its version, add the Admin API scopes read_themes, read_content (pages) and read_online_store_navigation (redirects), then Release.",
      "Install the app on your store. If you change the scopes later, approve them in the store too.",
      "From the app's Settings, copy the Client ID and Client secret, and enter your store's myshopify.com address.",
      "Using an older custom app made in the Shopify admin? Paste its Admin API access token (starts with shpat_) and leave Client ID empty.",
    ],
  },
  webflow: {
    url: "https://webflow.com/dashboard",
    linkLabel: "Open Webflow",
    steps: [
      "Open the site's Site settings > Apps & integrations > API access, then Generate API token.",
      "Permissions: Sites > Read and write (write only lets Kavo publish when you approve it; choose Read only otherwise), Pages > Read.",
      "A site token covers one site. Copy it straight away: Webflow shows it once.",
    ],
  },
  ...MORE_HELP,
};

export interface ConnectField {
  name: "site" | "user" | "team" | "token";
  label: string;
  placeholder: string;
  secret: boolean;
  required: boolean;
}

const tokenField = (labelText: string, placeholder = "Paste access token"): ConnectField => ({
  name: "token",
  label: labelText,
  placeholder,
  secret: true,
  required: true,
});

/** The fields each connect form shows, in order. */
export const CONNECT_FIELDS: Record<Provider, ConnectField[]> = {
  cloudflare: [tokenField("API token")],
  netlify: [tokenField("Personal access token")],
  github: [tokenField("Fine-grained token", "github_pat_...")],
  vercel: [tokenField("Vercel token")],
  render: [tokenField("API key", "rnd_...")],
  gitlab: [tokenField("Personal or project access token", "glpat-...")],
  webflow: [tokenField("Site API token")],
  wordpress: [
    { name: "site", label: "Site address", placeholder: "https://example.com", secret: false, required: true },
    { name: "user", label: "WordPress username", placeholder: "Your login name", secret: false, required: true },
    tokenField("Application Password", "xxxx xxxx xxxx xxxx xxxx xxxx"),
  ],
  shopify: [
    { name: "site", label: "Store address", placeholder: "your-store.myshopify.com", secret: false, required: true },
    { name: "user", label: "Client ID (Dev Dashboard apps)", placeholder: "Leave empty for an shpat_ token", secret: false, required: false },
    tokenField("Client secret or Admin API access token", "Paste the secret or shpat_ token"),
  ],
  ...MORE_FIELDS,
};

/** How the connect screen groups services. */
export const PROVIDER_GROUPS: { title: string; providers: Provider[] }[] = [
  { title: "Hosting", providers: ["netlify", "vercel", "render", "aws", "digitalocean", "railway", "fly", "heroku", "kinsta", "wpengine", "linode", "vultr", "hetzner", "googlecloud", "azure", "hostinger", "ovh"] },
  { title: "DNS and CDN", providers: ["cloudflare", "bunny", "fastly", "godaddy", "ns1", "dnsmadeeasy", "keycdn", "gcore", "akamai"] },
  { title: "Code and builds", providers: ["github", "gitlab", "circleci", "azuredevops", "jenkins", "teamcity", "octopus", "argocd", "harness"] },
  { title: "Site builders and stores", providers: ["wordpress", "shopify", "webflow", "woocommerce", "wix", "squarespace", "ghost", "hubspot", "bigcommerce", "contentful", "sanity", "storyblok", "prismic", "contentstack", "builder", "strapi", "drupal", "magento", "duda"] },
];

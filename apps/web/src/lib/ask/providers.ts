/**
 * Thin clients for the services Ask Kavo (Beta) can connect: Cloudflare,
 * Netlify and GitHub, called with the customer's own access token. Fixed
 * API hosts only (no user-supplied URLs), a timeout on every call, and
 * errors that never include the token.
 */

export type Provider = "cloudflare" | "netlify" | "github";

export const PROVIDERS: Provider[] = ["cloudflare", "netlify", "github"];

export function isProvider(v: unknown): v is Provider {
  return v === "cloudflare" || v === "netlify" || v === "github";
}

const BASES: Record<Provider, string> = {
  cloudflare: "https://api.cloudflare.com/client/v4",
  netlify: "https://api.netlify.com/api/v1",
  github: "https://api.github.com",
};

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

export async function providerFetch<T>(
  provider: Provider,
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
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { message?: string; errors?: { message?: string }[] };
      detail = body.message ?? body.errors?.[0]?.message ?? "";
    } catch {
      // no JSON body
    }
    const reason =
      res.status === 401 || res.status === 403
        ? "The token was refused or lacks a permission this needs."
        : res.status === 404
          ? "Not found, or the token cannot see it."
          : `Request failed (HTTP ${res.status}).`;
    throw new ProviderError(provider, res.status, detail ? `${reason} ${detail.slice(0, 200)}` : reason);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function label(provider: Provider): string {
  return provider === "cloudflare" ? "Cloudflare" : provider === "netlify" ? "Netlify" : "GitHub";
}

/**
 * Checks a token works and returns who it belongs to, for the connections
 * list. Throws ProviderError when the service refuses it.
 */
export async function identify(provider: Provider, token: string, fetchImpl?: FetchLike): Promise<string> {
  if (provider === "cloudflare") {
    const verify = await providerFetch<{ success: boolean; result?: { status?: string } }>(
      provider,
      token,
      "/user/tokens/verify",
      { fetchImpl },
    );
    if (!verify.success || verify.result?.status !== "active") {
      throw new ProviderError(provider, 401, "This Cloudflare token is not active.");
    }
    const zones = await providerFetch<{ result: { name: string }[]; result_info?: { total_count?: number } }>(
      provider,
      token,
      "/zones?per_page=5",
      { fetchImpl },
    );
    const total = zones.result_info?.total_count ?? zones.result.length;
    return `${total} ${total === 1 ? "domain" : "domains"}${zones.result[0] ? ` (${zones.result[0].name}${total > 1 ? ", ..." : ""})` : ""}`;
  }
  if (provider === "netlify") {
    const user = await providerFetch<{ email?: string; full_name?: string }>(provider, token, "/user", { fetchImpl });
    return user.email ?? user.full_name ?? "Netlify account";
  }
  const user = await providerFetch<{ login?: string }>(provider, token, "/user", { fetchImpl });
  return user.login ? `@${user.login}` : "GitHub account";
}

/** Where to create each token, and exactly which permissions to give it. */
export const TOKEN_HELP: Record<Provider, { url: string; steps: string[] }> = {
  cloudflare: {
    url: "https://dash.cloudflare.com/profile/api-tokens",
    steps: [
      "Create Token, then Create Custom Token.",
      "Permissions: Zone > Zone > Read, Zone > Zone Settings > Read, Zone > DNS > Read, Zone > Cache Purge > Purge.",
      "Zone Resources: Include > All zones (or only the sites you want Kavo to see).",
    ],
  },
  netlify: {
    url: "https://app.netlify.com/user/applications#personal-access-tokens",
    steps: ["New access token, give it a name such as MyKavo, and set an expiry.", "Copy the token straight away: Netlify shows it once."],
  },
  github: {
    url: "https://github.com/settings/personal-access-tokens/new",
    steps: [
      "Fine-grained token. Repository access: only the repositories Kavo should fix.",
      "Permissions: Contents > Read and write, Pull requests > Read and write, Metadata > Read.",
    ],
  },
};

/**
 * The Connections screen's client-side helpers: what Kavo can do with each
 * service (one line it can read, one it can do once you approve), searching
 * the list, and the "3 of 9 connected" summary. Kept here, not in
 * providers.ts, because that module is server-only.
 */

export interface ProviderAbility {
  /** What Kavo reads with this connection. */
  reads: string;
  /** What Kavo can do, only after you approve it; null when it only reads. */
  acts: string | null;
}

/** Mirrors the tools in provider-tools.ts and platform-tools.ts. */
export const PROVIDER_ABILITIES: Record<string, ProviderAbility> = {
  netlify: { reads: "Sites, domains, build settings and recent deploys with their errors.", acts: "Redeploy a site." },
  vercel: { reads: "Projects, deployments, domains and why a build failed.", acts: "Redeploy a project." },
  render: { reads: "Services, branches and recent deploys with their status.", acts: "Redeploy a service." },
  cloudflare: { reads: "Zone settings (SSL, caching, HTTPS) and DNS records.", acts: "Purge the cache." },
  github: { reads: "Repositories, recent commits, files and code search.", acts: "Open a pull request with the fix, and merge it." },
  gitlab: { reads: "Projects, recent commits, files and code search.", acts: "Open a merge request with the fix, and merge it." },
  wordpress: { reads: "Pages, posts, the SEO plugin, plugins and search visibility.", acts: null },
  shopify: { reads: "Store settings, the live theme's files, pages and redirects.", acts: null },
  webflow: { reads: "Sites, pages with SEO titles and unpublished changes.", acts: "Publish the site." },
};

export function abilityOf(provider: string): ProviderAbility | null {
  return PROVIDER_ABILITIES[provider] ?? null;
}

/** "3 of 9 connected", or "None connected yet". */
export function connectedSummary(rows: readonly { connection: unknown }[]): string {
  const done = rows.filter((r) => r.connection).length;
  if (rows.length === 0) return "";
  if (done === 0) return "None connected yet";
  return `${done} of ${rows.length} connected`;
}

export type ConnectionFilter = "all" | "connected" | "available";

/** Rows matching the search text (name, group, or what Kavo can do) and the filter. */
export function filterConnections<T extends { provider: string; name: string; connection: unknown }>(
  rows: readonly T[],
  query: string,
  filter: ConnectionFilter,
  groupOf: (provider: string) => string = () => "",
): T[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (filter === "connected" && !r.connection) return false;
    if (filter === "available" && r.connection) return false;
    if (!q) return true;
    const ability = abilityOf(r.provider);
    const hay = [r.name, r.provider, groupOf(r.provider), ability?.reads ?? "", ability?.acts ?? ""].join(" ").toLowerCase();
    return q.split(/\s+/).every((word) => hay.includes(word));
  });
}

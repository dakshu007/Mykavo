/**
 * The Connections screen's client-side helpers: what Kavo can do with each
 * service (one line it can read, one it can do once you approve), searching
 * the list, and the "3 connected" summary. Kept here, not in
 * providers.ts, because that module is server-only.
 */

export interface ProviderAbility {
  /** What Kavo reads with this connection. */
  reads: string;
  /** What Kavo can do, only after you approve it; null when it only reads. */
  acts: string | null;
}

/** Mirrors the tools in provider-tools.ts, platform-tools.ts, more-services.ts and the files it lists. */
export const PROVIDER_ABILITIES: Record<string, ProviderAbility> = {
  netlify: { reads: "Sites, domains, build settings and recent deploys with their errors.", acts: "Redeploy a site." },
  vercel: { reads: "Projects, deployments, domains and why a build failed.", acts: "Redeploy a project." },
  render: { reads: "Services, branches and recent deploys with their status.", acts: "Redeploy a service." },
  cloudflare: { reads: "Zone settings (SSL, caching, HTTPS), DNS records, and Cloudflare Pages and Workers with why a deploy failed.", acts: "Purge the cache." },
  github: { reads: "Repositories, recent commits, files, code search, GitHub Actions runs (CI/CD) with why one failed, and GitHub Pages.", acts: "Open a pull request with the fix, and merge it." },
  gitlab: { reads: "Projects, recent commits, files, code search, and CI/CD pipelines with why one failed.", acts: "Open a merge request with the fix, and merge it." },
  wordpress: { reads: "Pages, posts, the SEO plugin, plugins and search visibility.", acts: null },
  shopify: { reads: "Store settings, the live theme's files, pages and redirects.", acts: null },
  "search-console": { reads: "Clicks, searches, positions and the pages Google shows, for each website you connect.", acts: null },
  webflow: { reads: "Sites, pages with SEO titles and unpublished changes.", acts: "Publish the site." },
  aws: { reads: "CloudFront CDN, Route 53 DNS, and Amplify and CodeDeploy deploys with why one failed.", acts: null },
  digitalocean: { reads: "App Platform deploys and why one failed, DNS records and Droplets.", acts: null },
  railway: { reads: "Projects, services, recent deploys and the build log of a failed one.", acts: null },
  fly: { reads: "Apps, machines, regions and failing health checks.", acts: null },
  heroku: { reads: "Apps, releases, builds, dynos, domains and certificates.", acts: null },
  bunny: { reads: "CDN pull zones, hostnames, certificates and DNS records.", acts: null },
  fastly: { reads: "CDN services, domains, origins and cache time.", acts: null },
  woocommerce: { reads: "Product prices, stock and visibility, and the cart and checkout pages. Never orders or customers.", acts: null },
  wix: { reads: "Site details, blog posts and products with their SEO titles.", acts: null },
  squarespace: { reads: "Site details, store pages and products with prices and SEO titles.", acts: null },
  ghost: { reads: "Published posts and pages, SEO titles and code added to the site.", acts: null },
  hubspot: { reads: "Website, landing and blog pages with SEO titles, and domains. Never contacts.", acts: null },
  circleci: { reads: "CI/CD runs, with the job and tests that failed.", acts: null },
  azuredevops: { reads: "Azure Pipelines builds (CI/CD), with the step that failed and its error.", acts: null },
  linode: { reads: "Servers and whether they run, and DNS records.", acts: null },
  vultr: { reads: "Servers and whether they run, and DNS records.", acts: null },
  hetzner: { reads: "Cloud servers and whether they run, and DNS records.", acts: null },
  kinsta: { reads: "WordPress sites, domains, WordPress and PHP versions, and DNS records.", acts: null },
  wpengine: { reads: "WordPress sites, domains, redirects, certificates and versions.", acts: null },
  bigcommerce: { reads: "Product prices, stock, visibility and SEO titles. Never orders or customers.", acts: null },
  contentful: { reads: "Published content, to find a wrong price or title at its source.", acts: null },
  sanity: { reads: "Published content, to find a wrong price or title at its source.", acts: null },
  storyblok: { reads: "Published pages and their content, to find a wrong price or title at its source.", acts: null },
  prismic: { reads: "Published content, to find a wrong price or title at its source.", acts: null },
  googlecloud: { reads: "Cloud Run, Firebase Hosting, Cloud Build with why a build failed, and Cloud DNS records.", acts: null },
  azure: { reads: "App Service and static web apps with their deploys, Azure DNS and Front Door (CDN).", acts: null },
  jenkins: { reads: "Jobs and builds (CI/CD), with the end of a failed build's log.", acts: null },
  teamcity: { reads: "Builds (CI/CD), with the problems and tests that failed.", acts: null },
  octopus: { reads: "Which release is in each environment, and the step that failed (CI/CD).", acts: null },
  argocd: { reads: "Application health and sync, recent deploys and errors (GitOps, CI/CD).", acts: null },
  hostinger: { reads: "Websites and whether one is suspended, domains, DNS records and servers.", acts: null },
  godaddy: { reads: "Domains with expiry and name servers, and DNS records.", acts: null },
  ns1: { reads: "DNS zones and records.", acts: null },
  keycdn: { reads: "CDN zones, domains, origins and cache time.", acts: null },
  gcore: { reads: "CDN domains, origins and HTTPS, and DNS records.", acts: null },
  dnsmadeeasy: { reads: "Domains and DNS records.", acts: null },
  strapi: { reads: "Published entries, to find a wrong price or title at its source.", acts: null },
  drupal: { reads: "Published pages and posts, to find a wrong price or title at its source.", acts: null },
  contentstack: { reads: "Published entries, to find a wrong price or title at its source.", acts: null },
  builder: { reads: "Published pages and their text, to find a wrong price or title at its source.", acts: null },
  magento: { reads: "Product prices, stock, visibility and SEO titles, and CMS pages. Never orders or customers.", acts: null },
  duda: { reads: "Sites, whether they are published, and each page's SEO title and description.", acts: null },
  ovh: { reads: "Domains, DNS records, web hosting and servers.", acts: null },
  akamai: { reads: "Which domains are on the CDN and where they point, and Edge DNS records.", acts: null },
  harness: { reads: "Pipelines (CI/CD), with the step that failed and its error.", acts: null },
};

export function abilityOf(provider: string): ProviderAbility | null {
  return PROVIDER_ABILITIES[provider] ?? null;
}

/** "3 connected", or "None connected yet". Never out of how many: nobody needs them all. */
export function connectedSummary(rows: readonly { connection: unknown }[]): string {
  const done = rows.filter((r) => r.connection).length;
  if (rows.length === 0) return "";
  if (done === 0) return "None connected yet";
  return `${done} connected`;
}

/** Rows matching the search text (name, group, or what Kavo can do). */
export function filterConnections<T extends { provider: string; name: string; connection: unknown }>(
  rows: readonly T[],
  query: string,
  groupOf: (provider: string) => string = () => "",
): T[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (!q) return true;
    const ability = abilityOf(r.provider);
    const hay = [r.name, r.provider, groupOf(r.provider), ability?.reads ?? "", ability?.acts ?? ""].join(" ").toLowerCase();
    return q.split(/\s+/).every((word) => hay.includes(word));
  });
}

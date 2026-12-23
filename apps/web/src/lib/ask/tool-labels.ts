/** Short, human labels for what Kavo is doing. No server imports: the chat UI uses it too. */

// Every label starts with Checking, Reading, Searching, Looking up, Auditing,
// Following, Adding or Starting: the chat turns those into check chips.
const VERCEL_LABELS: Record<string, string> = {
  projects: "Looking up your Vercel projects",
  deployments: "Reading Vercel deployments",
  domains: "Checking Vercel domains",
  build_error: "Reading the Vercel build log",
};
const SHOPIFY_LABELS: Record<string, string> = {
  shop: "Checking your Shopify store",
  themes: "Looking up your Shopify themes",
  asset: "Reading your Shopify theme code",
  pages: "Reading your Shopify pages",
  redirects: "Reading your Shopify redirects",
};
const WORDPRESS_LABELS: Record<string, string> = {
  info: "Checking your WordPress site",
  pages: "Reading your WordPress pages",
  posts: "Reading your WordPress posts",
  plugins: "Checking your WordPress plugins",
  settings: "Checking your WordPress settings",
};
const WEBFLOW_LABELS: Record<string, string> = {
  sites: "Looking up your Webflow sites",
  site: "Checking your Webflow publishing",
  pages: "Reading your Webflow pages",
};

const SERVICE_LABELS: Record<string, string> = {
  aws: "Reading AWS",
  digitalocean: "Reading DigitalOcean",
  railway: "Reading Railway deploys",
  fly: "Reading Fly.io apps",
  heroku: "Reading Heroku releases",
  bunny: "Reading Bunny.net",
  fastly: "Reading Fastly",
  woocommerce: "Reading your WooCommerce store",
  wix: "Reading your Wix site",
  squarespace: "Reading your Squarespace site",
  ghost: "Reading your Ghost site",
  hubspot: "Reading your HubSpot pages",
  circleci: "Reading CircleCI runs",
  azuredevops: "Reading Azure DevOps builds",
  linode: "Reading Linode",
  vultr: "Reading Vultr",
  hetzner: "Reading Hetzner",
  kinsta: "Reading Kinsta",
  wpengine: "Reading WP Engine",
  bigcommerce: "Reading your BigCommerce store",
  contentful: "Reading your Contentful content",
  sanity: "Reading your Sanity content",
  storyblok: "Reading your Storyblok content",
  prismic: "Reading your Prismic content",
  googlecloud: "Reading Google Cloud",
  azure: "Reading Azure",
  jenkins: "Reading Jenkins builds",
  teamcity: "Reading TeamCity builds",
  octopus: "Reading Octopus Deploy",
  argocd: "Reading Argo CD",
  hostinger: "Reading Hostinger",
  godaddy: "Reading GoDaddy",
  ns1: "Reading NS1",
  keycdn: "Reading KeyCDN",
  gcore: "Reading Gcore",
  dnsmadeeasy: "Reading DNS Made Easy",
  strapi: "Reading your Strapi content",
  drupal: "Reading your Drupal content",
  contentstack: "Reading your Contentstack content",
  builder: "Reading your Builder.io pages",
  magento: "Reading your Magento store",
  duda: "Reading your Duda sites",
  ovh: "Reading OVHcloud",
  akamai: "Reading Akamai",
  harness: "Reading Harness pipelines",
  aws_codedeploy: "Reading AWS CodeDeploy",
  cloudflare_pages: "Reading Cloudflare Pages",
  cloudflare_workers: "Reading Cloudflare Workers",
  github_pages: "Reading GitHub Pages",
  github_actions: "Reading GitHub Actions runs",
  gitlab_ci: "Reading GitLab pipelines",
};

/** What the chat shows while a tool runs, e.g. "Auditing example.com/pricing". */
export function toolActivityLabel(name: string, input: unknown): string {
  const url = typeof (input as { url?: unknown })?.url === "string" ? (input as { url: string }).url : "";
  const short = url.replace(/^https?:\/\//, "").replace(/\/$/, "").slice(0, 60);
  const what = typeof (input as { what?: unknown })?.what === "string" ? (input as { what: string }).what : "";
  switch (name) {
    case "audit_page":
      return short ? `Auditing ${short}` : "Auditing the page";
    case "check_robots_txt":
      return short ? `Reading robots.txt for ${short.split("/")[0]}` : "Reading robots.txt";
    case "check_sitemap":
      return short ? `Reading the sitemap of ${short.split("/")[0]}` : "Reading the sitemap";
    case "check_page_links":
      return short ? `Checking the links on ${short}` : "Checking the links on the page";
    case "check_redirects":
      return short ? `Following redirects from ${short}` : "Following redirects";
    case "list_my_websites":
      return "Looking up your monitored websites";
    case "get_recent_changes":
      return "Reading the changes MyKavo detected";
    case "get_change":
      return "Reading the change MyKavo detected";
    case "get_search_traffic":
      return "Reading Search Console traffic";
    case "get_site_audit":
      return "Reading the site audit";
    case "check_customer_view":
      return "Checking the page the way a customer sees it";
    case "add_website":
      return short ? `Adding ${short.split("/")[0]} to MyKavo` : "Adding the website to MyKavo";
    case "check_progress":
      return (input as { what?: unknown } | null)?.what === "site_audit" ? "Checking on the site audit" : "Checking on the first scan";
    case "start_site_audit":
      return "Starting a new site audit";
    case "get_keywords":
      return typeof (input as { page?: unknown } | null)?.page === "string"
        ? "Reading what this page ranks for"
        : "Reading your Google searches";
    case "list_connected_services":
      return "Checking your connected services";
    case "cloudflare_zone":
      return "Reading Cloudflare settings";
    case "netlify_site":
      return "Reading Netlify deploys";
    case "github_repo":
      return "Reading the GitHub repository";
    case "github_read_file":
      return "Reading code on GitHub";
    case "github_search_code":
      return "Searching the code";
    case "vercel_project":
      return VERCEL_LABELS[what] ?? "Reading Vercel deployments";
    case "gitlab_repo":
      return "Reading the GitLab project";
    case "gitlab_read_file":
      return "Reading code on GitLab";
    case "gitlab_search_code":
      return "Searching the code on GitLab";
    case "shopify_store":
      return SHOPIFY_LABELS[what] ?? "Reading your Shopify store";
    case "wordpress_site":
      return WORDPRESS_LABELS[what] ?? "Reading your WordPress site";
    case "webflow_site":
      return WEBFLOW_LABELS[what] ?? "Reading your Webflow site";
    case "render_service":
      return what === "services" ? "Looking up your Render services" : "Reading Render deploys";
    case "connected_service": {
      const service = typeof (input as { service?: unknown } | null)?.service === "string" ? (input as { service: string }).service : "";
      return SERVICE_LABELS[service] ?? "Reading a connected service";
    }
    case "check_deploy_readiness":
      return "Checking if the repo can deploy safely";
    case "propose_pull_request":
      return (input as { host?: unknown } | null)?.host === "gitlab"
        ? "Preparing a merge request for your approval"
        : "Preparing a pull request for your approval";
    case "propose_blog_post":
      return "Preparing a blog post for your approval";
    case "propose_hosting_action":
      return "Preparing an action for your approval";
    default:
      return "Working";
  }
}


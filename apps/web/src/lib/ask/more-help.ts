import type { ConnectField, MoreProvider } from "@/lib/ask/providers";

/**
 * The connect screen for the read-only services (more-services.ts and extra-services.ts): where to
 * create each key, the least it needs, and the fields to fill in. Every step
 * asks for read access only. Never ask for access to orders, customers or
 * contacts: Kavo looks after websites, not people's data.
 */

const key = (label: string, placeholder = "Paste the key"): ConnectField => ({ name: "token", label, placeholder, secret: true, required: true });

const text = (name: "site" | "user", label: string, placeholder: string, required = true): ConnectField => ({
  name,
  label,
  placeholder,
  secret: false,
  required,
});

export const MORE_HELP: Record<MoreProvider, { url: string; linkLabel?: string; steps: string[] }> = {
  aws: {
    url: "https://console.aws.amazon.com/iam/home#/users",
    linkLabel: "Open AWS users (IAM)",
    steps: [
      "Create a user named MyKavo without console access. Don't use your root account or an admin's key.",
      "Attach these read-only policies: CloudFrontReadOnlyAccess and AmazonRoute53ReadOnlyAccess.",
      "For Amplify, add an inline policy that allows amplify:ListApps, amplify:ListBranches, amplify:ListJobs and amplify:GetJob.",
      "Open the user's Security credentials > Create access key > Third-party service, then copy both parts.",
      "Region: the one your Amplify apps run in, such as us-east-1. CloudFront and Route 53 work from any region.",
    ],
  },
  digitalocean: {
    url: "https://cloud.digitalocean.com/account/api/tokens",
    steps: [
      "Sign in to the team that owns your apps, then Generate New Token and name it MyKavo.",
      "Set an expiration and choose Read Only.",
      "Copy the token straight away: DigitalOcean shows it once.",
    ],
  },
  railway: {
    url: "https://railway.com/account/tokens",
    steps: [
      "Create a token, name it MyKavo, and choose the workspace that owns your projects.",
      "Railway has no read-only tokens. Kavo only ever reads with it, and you can delete it at any time.",
      "A project token (made inside a project's settings) does not work here.",
    ],
  },
  fly: {
    url: "https://fly.io/dashboard",
    linkLabel: "Open the Fly.io dashboard",
    steps: [
      "In a terminal, run: fly tokens create readonly --org your-org --expiry 8760h (that is one year).",
      "Copy the whole token it prints, starting with FlyV1.",
      "Organization: its short name (slug), from fly orgs list. Leave it empty for your personal organization.",
    ],
  },
  heroku: {
    url: "https://devcenter.heroku.com/articles/authentication",
    linkLabel: "About Heroku tokens",
    steps: [
      "In a terminal, run: heroku authorizations:create --scope read --description MyKavo",
      "Copy the Token line it prints. The read scope leaves out your config variables.",
      "To remove it later, use Account settings > Applications > Authorizations.",
    ],
  },
  bunny: {
    url: "https://dash.bunny.net/account/scoped-api-keys",
    steps: [
      "Create API Key, and name it MyKavo. A scoped key keeps your main key private.",
      "Permissions: PullZone.Read and DnsZone.Read. Leave the IP addresses open and set an expiry date.",
      "Copy the key. It starts with bnyscpd_.",
    ],
  },
  fastly: {
    url: "https://manage.fastly.com/account/personal/tokens",
    steps: [
      "Create Token, name it MyKavo, and pick Automation or User token.",
      "Scope: Read-only access (global:read). Give it all services, or only the ones Kavo should see.",
      "Set an expiration, then copy the token: Fastly shows it once.",
    ],
  },
  woocommerce: {
    url: "https://woocommerce.com/document/woocommerce-rest-api/",
    linkLabel: "About WooCommerce API keys",
    steps: [
      "In your WordPress admin, open WooCommerce > Settings > Advanced > REST API, then Add key.",
      "Description MyKavo, a user who is an Administrator or Shop manager, and Permissions: Read.",
      "Generate, then copy the Consumer key and Consumer secret: WooCommerce shows them once.",
      "Kavo reads products and store setup. It never asks for orders or customers.",
    ],
  },
  wix: {
    url: "https://manage.wix.com/account/api-keys",
    steps: [
      "Only the account owner or co-owner can do this. Generate API Key and name it MyKavo.",
      "Permissions: Site Properties, Wix Blog and Wix Stores, read access only where Wix offers it.",
      "Site ID: open the site's dashboard. It is the long code after /dashboard/ in the address bar.",
    ],
  },
  squarespace: {
    url: "https://account.squarespace.com/",
    linkLabel: "Open Squarespace",
    steps: [
      "Open the site's Settings > Advanced > Developer API Keys, then Generate Key.",
      "Squarespace only offers API keys on its higher commerce plans. If you don't see the page, your plan does not include it.",
      "Name it MyKavo and tick Products: Read Only. Leave everything else off.",
      "Copy the key: Squarespace shows it once.",
    ],
  },
  ghost: {
    url: "https://docs.ghost.org/content-api",
    linkLabel: "About Ghost API keys",
    steps: [
      "In Ghost Admin, open Settings > Integrations > Add custom integration, and name it MyKavo.",
      "Copy the Content API key. It only reads what is already public. Do not paste the Admin API key.",
      "Site address: use the API URL shown on the same screen.",
    ],
  },
  hubspot: {
    url: "https://app.hubspot.com/",
    linkLabel: "Open HubSpot",
    steps: [
      "Open Development > Keys > Service Keys and create one named MyKavo. You need to be a super admin.",
      "Scopes: content and cms.domains.read only. Leave contacts and deals off.",
      "Copy the key.",
    ],
  },
  circleci: {
    url: "https://app.circleci.com/settings/user/tokens",
    steps: [
      "Create New Token, name it MyKavo, and copy it straight away. It starts with CCIPAT_.",
      "CircleCI has no read-only personal tokens. Kavo only ever reads with it, and you can delete it at any time.",
      "A project token (made in a project's settings) does not work here.",
    ],
  },
  azuredevops: {
    url: "https://dev.azure.com/",
    linkLabel: "Open Azure DevOps",
    steps: [
      "Open User settings (top right) > Personal access tokens > New Token, and name it MyKavo.",
      "Organization: only the one Kavo should read. Set an expiry date.",
      "Scopes: Custom defined, then Build: Read, and Project and Team: Read. Leave the rest off.",
      "Copy the token: Azure DevOps shows it once.",
    ],
  },
  linode: {
    url: "https://cloud.linode.com/profile/tokens",
    steps: [
      "Create a Personal Access Token, name it MyKavo and set an expiry date.",
      "Set everything to No Access, then Linodes and Domains to Read Only.",
      "Copy the token: Linode shows it once.",
    ],
  },
  vultr: {
    url: "https://my.vultr.com/settings/#settingsapi",
    linkLabel: "Open Vultr API settings",
    steps: [
      "Enable the API, then copy the API key.",
      "In Access Control, choose Allow All IPv4 and Allow All IPv6: Kavo has no fixed address.",
      "This key is not limited to reading. Kavo only ever reads with it, and you can replace it at any time.",
    ],
  },
  hetzner: {
    url: "https://console.hetzner.com/projects",
    linkLabel: "Open Hetzner projects",
    steps: [
      "Open the project, then Security > API tokens > Generate API token.",
      "Name it MyKavo and choose Read.",
      "Copy the token: Hetzner shows it once. Each project has its own.",
    ],
  },
  kinsta: {
    url: "https://my.kinsta.com/",
    linkLabel: "Open MyKinsta",
    steps: [
      "Open your username > Company settings > API Keys > Create API Key.",
      "Name it MyKavo and choose when it expires.",
      "A key can do what your user can do. Kavo only ever reads with it, and you can revoke it at any time.",
      "Copy the key: Kinsta shows it once.",
    ],
  },
  wpengine: {
    url: "https://my.wpengine.com/api_access",
    linkLabel: "Open WP Engine API access",
    steps: [
      "Turn on API access for the account, then Generate Credentials.",
      "Copy both the API user ID and the API password: WP Engine shows the password once.",
      "They can do what your user can do. Kavo only ever reads with them, and you can delete them at any time.",
    ],
  },
  bigcommerce: {
    url: "https://login.bigcommerce.com/deep-links/settings/api-accounts",
    linkLabel: "Open BigCommerce API accounts",
    steps: [
      "In Settings > Store-level API accounts, Create API Account. Token type: V2/V3 API token. Name it MyKavo.",
      "Scopes: Information & Settings: read-only, and Products: read-only. Leave Orders and Customers on None.",
      "Save, then copy the access token: BigCommerce shows it once.",
      "Store hash: the code after /stores/ in the API path on the same screen.",
    ],
  },
  contentful: {
    url: "https://app.contentful.com/",
    linkLabel: "Open Contentful",
    steps: [
      "Open the space's Settings > API keys > Add API key, and name it MyKavo.",
      "Copy the Space ID and the Content Delivery API access token. That token only reads what is already published.",
      "Kavo reads the master environment.",
    ],
  },
  sanity: {
    url: "https://www.sanity.io/manage",
    linkLabel: "Open Sanity projects",
    steps: [
      "Open the project. The project ID is at the top of its page.",
      "Open API > Tokens > Add API token, name it MyKavo and choose Viewer (read only).",
      "Copy the token: Sanity shows it once.",
      "Dataset: usually production. Kavo reads published documents, never drafts.",
    ],
  },
  storyblok: {
    url: "https://app.storyblok.com/",
    linkLabel: "Open Storyblok",
    steps: [
      "Open the space's Settings > Access Tokens.",
      "Copy a token with the access level Public, or create one. It only reads what is already published.",
    ],
  },
  prismic: {
    url: "https://prismic.io/dashboard",
    linkLabel: "Open Prismic",
    steps: [
      "Open the repository's Settings > API & Security.",
      "Under Generate an Access Token, add an application named MyKavo and copy its permanent access token.",
      "Repository name: the first part of its address, before .prismic.io.",
    ],
  },
};

export const MORE_FIELDS: Record<MoreProvider, ConnectField[]> = {
  aws: [
    text("user", "Access key ID", "AKIA..."),
    key("Secret access key", "Paste the secret"),
    text("site", "Region", "us-east-1", false),
  ],
  digitalocean: [key("Personal access token", "dop_v1_...")],
  railway: [key("Account or workspace token", "Paste the token")],
  fly: [key("Read-only token", "FlyV1 ..."), text("user", "Organization", "personal", false)],
  heroku: [key("Authorization token", "HRKU-...")],
  bunny: [key("Scoped API key", "bnyscpd_...")],
  fastly: [key("API token")],
  woocommerce: [
    text("site", "Store address", "https://shop.example.com"),
    text("user", "Consumer key", "ck_..."),
    key("Consumer secret", "cs_..."),
  ],
  wix: [text("user", "Site ID", "00000000-0000-0000-0000-000000000000"), key("API key", "IST....")],
  squarespace: [key("API key")],
  ghost: [text("site", "Site address (API URL)", "https://example.ghost.io"), key("Content API key", "26 letters and numbers")],
  hubspot: [key("Service key", "Paste the key")],
  circleci: [key("Personal API token", "CCIPAT_...")],
  azuredevops: [text("user", "Organization", "acme, from dev.azure.com/acme"), key("Personal access token")],
  linode: [key("Personal access token")],
  vultr: [key("API key")],
  hetzner: [key("API token (Read)")],
  kinsta: [key("API key")],
  wpengine: [text("user", "API user ID", "00000000-0000-0000-0000-000000000000"), key("API password", "Paste the password")],
  bigcommerce: [text("user", "Store hash", "abc123xyz"), key("Access token")],
  contentful: [text("user", "Space ID", "abc123def456"), key("Content Delivery API access token")],
  sanity: [text("user", "Project ID", "abc12xyz"), text("site", "Dataset", "production", false), key("API token (Viewer)", "sk...")],
  storyblok: [key("Public access token")],
  prismic: [text("user", "Repository name", "your-site"), key("Permanent access token")],
};

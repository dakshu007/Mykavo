/**
 * What's new on MyKavo - the public patch notes at /whats-new-on-mykavo.
 *
 * Newest release first. Write for customers, not for the repository: what
 * they can now do, what got better, what was fixed. Internal work (CI,
 * runbooks, refactors) does not belong here. Hyphens, never em dashes.
 */

export type ChangeKind = "new" | "improved" | "fixed";

export interface ChangelogItem {
  kind: ChangeKind;
  text: string;
  /** Optional link to the page or doc that covers it. */
  href?: string;
}

export interface ChangelogRelease {
  /** ISO date, used for sorting, <time> and structured data. */
  date: string;
  title: string;
  summary: string;
  items: ChangelogItem[];
}

export const CHANGELOG_PATH = "/whats-new-on-mykavo";

export const CHANGELOG: ChangelogRelease[] = [
  {
    date: "2026-12-26",
    title: "Ask Kavo about a picture",
    summary: "Add a screenshot to your question and Kavo reads it, on every plan.",
    items: [
      {
        kind: "new",
        text: "Press the picture button in Ask Kavo, paste a screenshot or drop one on the page, then ask. Good for error messages, Search Console screens and pages that look wrong. Up to 3 pictures in one question.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Your pictures are kept in your own browser. MyKavo does not save them on its servers.",
        href: "/privacy",
      },
    ],
  },
  {
    date: "2026-12-24",
    title: "Two products, clearly named",
    summary: "MyKavo is now Website Monitoring and the Site Engineer. Everything else is a feature inside one of them.",
    items: [
      {
        kind: "improved",
        text: "Site audits, fixes and the AI Blog Writer are now part of the Site Engineer. Nothing was removed, and every plan includes the same amounts as before.",
        href: "/pricing",
      },
    ],
  },
  {
    date: "2026-12-23",
    title: "Check what your customers see",
    summary: "Ask Kavo opens a page like a visitor and checks that the right price, offer and button are really there.",
    items: [
      {
        kind: "new",
        text: "Ask: \"Open my pricing page and check that Pro shows $29 and the button goes to signup.\" Kavo opens the page in a clean browser, shows each check as Pass, Fail or Could not check, and adds a screenshot. On Pro and Agency, 5 AI credits per check, and nothing when it could not check.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Press Keep watching this under a result, and every scheduled scan checks it again and alerts you when it changes.",
        href: "/ask-kavo",
      },
      {
        kind: "improved",
        text: "On the Ask Kavo home screen, press This was me on a change you made yourself. It is marked as yours, does not alert you again, and you can undo it.",
        href: "/ask-kavo",
      },
      {
        kind: "improved",
        text: "Each website on that screen now shows its latest SEO score. Press the score to open the SEO Engineer for that website.",
        href: "/ask-kavo",
      },
    ],
  },
  {
    date: "2026-12-22",
    title: "A new look for Ask Kavo, and three simple plans",
    summary:
      "Answers are easier to read, your fix list stays beside the chat, and Kavo comes in three sizes. Ask Kavo also audits a whole website now, and pricing is down to Free, Pro and Agency.",
    items: [
      {
        kind: "improved",
        text: "Fewer, clearer alerts. MyKavo looks twice before it reports a problem, puts the same change on several pages into one alert, closes alerts when the problem is gone, and learns what is normal for each website. If it turns something down, the change says why, and one button turns its alerts back on.",
        href: "/docs/monitoring/reducing-false-positives",
      },
      {
        kind: "new",
        text: "Twelve more services in Ask Kavo's Connections: AWS, DigitalOcean, Railway, Fly.io, Heroku, Bunny.net, Fastly, WooCommerce, Wix, Squarespace, Ghost and HubSpot. Kavo only reads them, and says why a deploy failed, where a domain points or which price a product shows.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "And twelve more: CircleCI, Azure DevOps, Kinsta, WP Engine, Linode, Vultr, Hetzner, BigCommerce, Contentful, Sanity, Storyblok and Prismic. Ask Kavo which build broke, whether a server is running, or where in your CMS a wrong price is written.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Then twelve for bigger teams: Google Cloud with Firebase, Azure, Jenkins, TeamCity, Octopus Deploy, Argo CD, Hostinger, GoDaddy, NS1, KeyCDN, Gcore and DNS Made Easy. Your Cloudflare connection now covers Pages and Workers, and your GitHub one covers GitHub Pages.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Nine more to connect: Strapi, Drupal, Contentstack, Builder.io, Magento, Duda, OVHcloud, Akamai and Harness. Your AWS connection now covers CodeDeploy too.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Ask Kavo why a GitHub Actions run or a GitLab pipeline failed. It names the step and shows the error.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Google Search Console in Ask Kavo: connect it from Connections, then type /console for your clicks, top searches and pages, what went up or down, and what to do next.",
        href: "/ask-kavo",
      },
      {
        kind: "improved",
        text: "Pick which of your websites a question is about, right under the Ask Kavo box. Connections is simpler too: what you use is on top.",
      },
      {
        kind: "new",
        text: "Your plan stays beside the chat: the next step on top, one click to do it with Kavo, and a live check when you are done. Minimise it whenever you need the room.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Kavo Swift, Kavo Pro and Kavo Max: pick quick answers or the deepest thinking for each question.",
        href: "/ask-kavo",
      },
      {
        kind: "new",
        text: "Drag Kavo to choose how answers are written: Simple, Balanced or Technical. And change any answer afterwards: shorter, simpler, as steps or as an email to your client.",
      },
      {
        kind: "new",
        text: "Kavo reads your live sitemap page by page, and opens every link on a page to find the broken ones.",
      },
      {
        kind: "improved",
        text: "Findings in an answer say how serious they are at a glance, each with a button to fix it. Reading aloud uses the clearest voice on your device, with speed and voice controls. The sidebar can be dragged wider or narrower.",
      },
      {
        kind: "fixed",
        text: "Long answers no longer stop with \"The connection dropped\". Kavo picks up where it left off.",
      },
      {
        kind: "fixed",
        text: "Search Console data in MyKavo is refreshing daily again.",
      },
      {
        kind: "new",
        text: "SEO Engineer in Ask Kavo: run a full site audit, get every issue ranked by how serious it is, how many pages it affects and the Google clicks at stake, hand any of them to Kavo, then check again to see what is gone. Included on every plan.",
        href: "/ask-kavo#seo-engineer",
      },
      {
        kind: "improved",
        text: "Site audits show how many pages have been read while they run.",
      },
      {
        kind: "improved",
        text: "Three plans instead of four: Free, Pro and Agency. Each one includes Website Monitoring, the SEO Engineer, the Site Engineer and the AI Blog Writer.",
        href: "/pricing",
      },
    ],
  },
  {
    date: "2026-10-20",
    title: "AI Website Insights: every change, explained",
    summary: "MyKavo AI now explains your alerts in plain English, with fix steps for your platform, and writes a weekly note for every website.",
    items: [
      {
        kind: "new",
        text: "Explain this change: every alert gets a plain-English card with what changed, why it matters, step-by-step fixes for WordPress, Shopify, Webflow and more, and an urgency call. One click on any alert, and the answer is kept for the whole team. Included on every plan: 10 a month on Free, 100 on Pro, 500 on Agency.",
        href: "/ai-website-insights",
      },
      {
        kind: "new",
        text: "Your site this week: a short AI status note on each website's last 7 days, at the top of the Overview, rewritten after every scan and every review.",
        href: "/ai-website-insights",
      },
      {
        kind: "improved",
        text: "On large monitors (1440p and up at 100% zoom) the dashboard now scales up and uses the extra width instead of sitting small in the middle.",
      },
    ],
  },
  {
    date: "2026-10-12",
    title: "A new help center with an instant assistant",
    summary: "Ask the MyKavo Assistant on the support page and get an answer in seconds, any time of day.",
    items: [
      {
        kind: "new",
        text: "The support page now has the MyKavo Assistant, 175 answers across 12 topics, and a one-tap way to email a real person whenever the assistant can't solve it.",
        href: "/support",
      },
    ],
  },
  {
    date: "2026-10-11",
    title: "WordPress update history on every plan",
    summary: "Every plugin, theme and WordPress update on a connected site is now listed on mykavo.app, Free plan included.",
    items: [
      {
        kind: "new",
        text: "The website page shows WordPress updates as they happen: what was updated, from which version to which, and whether it was automatic. On Pro and Agency each update links to the check that ran right after it.",
        href: "/wordpress-plugin",
      },
    ],
  },
  {
    date: "2026-09-25",
    title: "MyKavo on WordPress.org, and a page for the Android app",
    summary: "Install MyKavo for WordPress straight from your dashboard, with updates like any other plugin.",
    items: [
      {
        kind: "improved",
        text: "Email alerts are now on by default, so the changes MyKavo finds reach you without any setup. Recipients, severity and an off switch are in Notifications.",
      },
      {
        kind: "new",
        text: "MyKavo for WordPress is approved and listed in the WordPress.org plugin directory. In WordPress go to Plugins > Add New and search for MyKavo.",
        href: "/wordpress-plugin",
      },
      {
        kind: "new",
        text: "A home for the Android app: a tour of all five tabs, what you can do from your phone, and how to get early access.",
        href: "/android-app",
      },
      {
        kind: "new",
        text: "Deploy checks docs for GitHub Actions, Netlify and Vercel: start a check the moment a release goes out.",
        href: "/docs/platform/deploy-checks",
      },
    ],
  },
  {
    date: "2026-09-24",
    title: "The WordPress plugin, a Supabase integration and brand assets",
    summary:
      "MyKavo now lives inside WordPress, can be triggered from Supabase, and the Shopify app is on its way.",
    items: [
      {
        kind: "new",
        text: "MyKavo for WordPress 1.0.0: status, changes and before-and-after screenshots inside wp-admin, with nothing added to the pages visitors load.",
        href: "/wordpress-plugin",
      },
      {
        kind: "new",
        text: "Safe Updates: a check after every plugin, theme, WordPress and translation update - automatic ones included - that names the update behind each change.",
        href: "/docs/platform/wordpress-plugin",
      },
      {
        kind: "new",
        text: "WooCommerce store guard, \"Monitor with MyKavo\" on pages and posts, warnings on the Plugins screen, Site Health and WP-CLI commands.",
      },
      {
        kind: "new",
        text: "Supabase integration: start a MyKavo check from a Database Webhook or a pg_net trigger when content is published.",
        href: "/docs/platform/supabase",
      },
      {
        kind: "new",
        text: "Brand assets page with the MyKavo logo, logomark and app icon to download.",
        href: "/brand",
      },
      {
        kind: "improved",
        text: "MyKavo for Shopify is built and coming soon to the Shopify App Store, with a check after every theme publish and edit.",
        href: "/shopify-app",
      },
      {
        kind: "improved",
        text: "Blog posts end with related reading and a clearer look at what MyKavo catches.",
        href: "/blog",
      },
      {
        kind: "new",
        text: "The full documentation and these release notes as one file for AI assistants, at /llms-full.txt.",
      },
      {
        kind: "new",
        text: "A Site Audit page listing all 89 checks the crawler runs, by category.",
        href: "/site-audit",
      },
    ],
  },
  {
    date: "2026-09-23",
    title: "The Agency plan and Add to Slack",
    summary: "A plan for agencies, and Slack alerts in two clicks.",
    items: [
      {
        kind: "new",
        text: "Agency plan: 30 websites, white-label client reports, post-deploy checks and up to 15 team members.",
        href: "/pricing",
      },
      {
        kind: "new",
        text: "Add to Slack: connect alerts to a Slack channel in two clicks, with no webhook URL to copy.",
      },
      { kind: "improved", text: "Smooth scrolling across the whole site, and prices shown in US dollars everywhere." },
      { kind: "fixed", text: "Pages that stopped scrolling halfway down now scroll to the end." },
    ],
  },
  {
    date: "2026-09-22",
    title: "Fewer false alarms, and the Android app",
    summary: "Clearer visual diffs, a simpler first run and the Android app by request.",
    items: [
      {
        kind: "improved",
        text: "Visual diff images now highlight only what actually changed. Adding one menu item no longer paints the whole page red.",
      },
      { kind: "improved", text: "Ads from common ad networks are masked automatically, so rotating ad slots no longer trigger visual changes." },
      { kind: "new", text: "The MyKavo Android app is available by request, with access approved in batches.", href: "/android-app" },
      { kind: "improved", text: "A simpler first run: one guided path from adding a website to an approved baseline." },
      { kind: "improved", text: "Sign up with Google in one click, and a welcome email that explains how to switch alerts on." },
    ],
  },
  {
    date: "2026-09-20",
    title: "Documentation, comparisons and opt-in email",
    summary: "Public docs, honest comparisons and alerts you choose to receive.",
    items: [
      { kind: "new", text: "Public documentation: getting started, what MyKavo checks, severity levels and reducing false positives.", href: "/docs" },
      { kind: "new", text: "Side-by-side comparisons with other website monitoring tools.", href: "/compare" },
      { kind: "new", text: "Book a demo, the partner program and write for us pages.", href: "/partners" },
      { kind: "improved", text: "Email alerts are now opt-in, so nobody receives mail they did not ask for." },
      { kind: "improved", text: "Screenshots are compressed to 150 KB or less, so comparisons load faster." },
      { kind: "improved", text: "Deleting a website now also deletes its stored screenshots." },
    ],
  },
  {
    date: "2026-09-15",
    title: "A faster Android app",
    summary: "Smoother navigation, Google sign-in and more of MyKavo on your phone.",
    items: [
      { kind: "new", text: "Continue with Google on the Android app's sign-in screen." },
      { kind: "new", text: "Search Console data in the Android app." },
      { kind: "new", text: "Add a website from your phone, and see what each site is built with." },
      { kind: "new", text: "Push notifications for important changes." },
      { kind: "improved", text: "Faster tab switching, compact filters and hold-and-drag between tabs." },
    ],
  },
  {
    date: "2026-09-12",
    title: "Tech stack detection and domain expiry",
    summary: "Know what every site runs on, and when its domain expires.",
    items: [
      { kind: "new", text: "MyKavo detects what every monitored website is built with - CMS, frameworks and services." },
      { kind: "new", text: "Domain expiry dates on the dashboard, next to SSL expiry." },
      { kind: "new", text: "On WordPress sites, a change can name the plugin update that caused it." },
      { kind: "improved", text: "The dashboard shows your real plan limits and usage." },
    ],
  },
  {
    date: "2026-09-11",
    title: "Competitor Analysis and traffic drops explained",
    summary: "A new free tool, and answers to \"what changed before the drop?\"",
    items: [
      { kind: "new", text: "Free Competitor Analysis tool.", href: "/tools/competitor-analysis-tool" },
      {
        kind: "new",
        text: "Search Console traffic drops are matched with the changes MyKavo detected just before them.",
      },
      { kind: "improved", text: "The E-E-A-T Analyzer is now easy to find in the Tools menu.", href: "/tools/eeat-analyzer" },
    ],
  },
  {
    date: "2026-09-09",
    title: "Smarter visual severity",
    summary: "Visual changes are scored on what changed, not where it moved.",
    items: [
      {
        kind: "improved",
        text: "Visual severity is scored on changed content, so content that only shifts position is no longer a big change.",
      },
      { kind: "improved", text: "Unchanged pages reuse the stored screenshot instead of saving it again." },
      { kind: "improved", text: "Stronger security headers across mykavo.app." },
      { kind: "fixed", text: "A scan that could not finish comparing is no longer reported as clean." },
    ],
  },
  {
    date: "2026-08-03",
    title: "Search Console, the E-E-A-T Analyzer and a better Site Audit",
    summary: "Search data next to your changes, and a deeper audit.",
    items: [
      {
        kind: "new",
        text: "Google Search Console integration: clicks, impressions and positions synced daily, with Priority Opportunities.",
      },
      { kind: "new", text: "E-E-A-T Analyzer, as a free tool and a dashboard report.", href: "/tools/eeat-analyzer" },
      { kind: "improved", text: "Site Audit shows where each issue was found, with six new checks and CSV export." },
    ],
  },
  {
    date: "2026-08-02",
    title: "Site Audit, deploy checks and scheduled reports",
    summary: "Audit the whole site, verify every release, and send reports automatically.",
    items: [
      { kind: "new", text: "Site Audit: a technical SEO crawl of the whole site, with every issue explained." },
      {
        kind: "new",
        text: "Post-deploy checks: call one URL after a release and MyKavo replies \"Deploy verified\" or lists what changed.",
      },
      { kind: "new", text: "Client reports can be emailed on a schedule." },
    ],
  },
  {
    date: "2026-08-01",
    title: "White-label client reports",
    summary: "Share monitoring results with clients under your own brand.",
    items: [{ kind: "new", text: "Shareable client reports with your own logo and colors." }],
  },
  {
    date: "2026-07-18",
    title: "The MyKavo Android app",
    summary: "Your monitoring, in your pocket.",
    items: [
      { kind: "new", text: "The MyKavo Android app, kept in sync with the web dashboard.", href: "/android-app" },
    ],
  },
  {
    date: "2026-07-17",
    title: "A new look and two-factor authentication",
    summary: "The gold spark, and a safer account.",
    items: [
      { kind: "new", text: "Two-factor authentication with an authenticator app." },
      { kind: "improved", text: "The new MyKavo look: the gold spark logo across the site and dashboard." },
      { kind: "improved", text: "The Pro plan is now $20 a month.", href: "/pricing" },
    ],
  },
  {
    date: "2026-07-16",
    title: "Hello, MyKavo",
    summary: "The product gets its name and its home at mykavo.app.",
    items: [
      {
        kind: "new",
        text: "MyKavo launches at mykavo.app. The name comes from the Tamil word Kaval - protection, standing guard over your websites.",
        href: "/about",
      },
    ],
  },
];

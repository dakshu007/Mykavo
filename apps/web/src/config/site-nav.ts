import { TOOLS, TOOLS_HUB_PATH, toolHref } from "@/config/tools";

/** The site header's links, shared by both headers. */

export type NavLink = { href: string; label: string; badge?: string };
export type NavGroup = { title: string; links: NavLink[] };

export const PLATFORMS: NavLink[] = [
  { href: "/wordpress-plugin", label: "WordPress plugin" },
  { href: "/shopify-app", label: "Shopify app", badge: "Soon" },
  { href: "/website-monitoring-for-webflow", label: "Webflow" },
  { href: "/chrome-extension", label: "Chrome extension" },
  { href: "/android-app", label: "Android app" },
  { href: "/platforms", label: "All platforms" },
];

const popularTools = TOOLS.filter((t) => t.popular).slice(0, 7);

export const GROUPS: NavGroup[] = [
  {
    title: "Monitor",
    links: [
      { href: "/#categories", label: "What it watches" },
      { href: "/visual-regression-testing", label: "Visual regression" },
      { href: "/seo-monitoring", label: "SEO monitoring" },
      { href: "/website-content-monitoring", label: "Content monitoring" },
      { href: "/ai-website-insights", label: "AI Website Insights" },
      { href: "/#client-reports", label: "Client reports" },
      { href: "/preview", label: "Dashboard preview" },
    ],
  },
  {
    title: "Site Engineer",
    links: [
      { href: "/ask-kavo", label: "Ask Kavo", badge: "Beta" },
      { href: "/site-audit", label: "SEO site audit" },
      { href: "/ask-kavo#seo-engineer", label: "Ranked fix list" },
      { href: "/ask-kavo#connections", label: "Connections" },
      { href: "/ai-blog-writer", label: "AI Blog Writer" },
    ],
  },
  {
    title: "Free tools",
    links: [
      ...popularTools.map((t) => ({ href: toolHref(t.slug), label: t.menuLabel })),
      { href: TOOLS_HUB_PATH, label: `All ${TOOLS.length} tools` },
    ],
  },
  {
    title: "Compare",
    links: [
      { href: "/alternatives/jasper-alternative", label: "vs Jasper" },
      { href: "/alternatives/surfer-seo-alternative", label: "vs Surfer" },
      { href: "/alternatives/visualping-alternative", label: "vs Visualping" },
      { href: "/alternatives/distill-alternative", label: "vs Distill" },
      { href: "/alternatives/hexometer-alternative", label: "vs Hexometer" },
      { href: "/alternatives/hexowatch-alternative", label: "vs Hexowatch" },
      { href: "/best-website-monitoring-tools", label: "Best monitoring tools" },
      { href: "/alternatives", label: "All comparisons" },
    ],
  },
  {
    title: "Learn",
    links: [
      { href: "/blog", label: "Blog" },
      { href: "/docs", label: "Docs" },
      { href: "/video-tutorials", label: "Video tutorials" },
      { href: "/whats-new-on-mykavo", label: "What's new" },
      { href: "/support", label: "Support" },
      { href: "/contact", label: "Contact" },
    ],
  },
];

export const ASSISTANTS: NavLink[] = [
  { href: "/ai-connector", label: "Claude & ChatGPT" },
  { href: "/ai-assistants", label: "AI assistants (MCP)" },
];

/** The company links in the last column. */
export const COMPANY: NavLink[] = [
  { href: "/about", label: "About" },
  { href: "/partners", label: "Partners" },
  { href: "/demo", label: "Book a demo" },
];

/** Plain links in the left island, after the Product menu. */
export const TOP_LINKS: NavLink[] = [
  { href: "/#categories", label: "Monitoring" },
  { href: "/ask-kavo", label: "Site Engineer", badge: "Beta" },
  { href: "/pricing", label: "Pricing" },
  { href: TOOLS_HUB_PATH, label: "Free tools" },
  { href: "/blog", label: "Blog" },
];

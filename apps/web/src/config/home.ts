import type { Metadata } from "next";
import { getPlan, plans } from "@/config/plans";
import { keywordAllowanceSummary } from "@/config/ai-keywords";
import { TOOLS } from "@/config/tools";
import { withSocial } from "@/lib/social-metadata";
import { FEATURE_LIST, organizationNode, softwareApplicationNode, websiteNode } from "@/lib/seo/structured-data";

/**
 * The homepage's words and structured data, in one place: the live homepage
 * (app/page.tsx) and the redesign being tested at /pages/staging-test both
 * read from here, so the two can never say different things.
 */

export const homeMetadata: Metadata = withSocial({
  // Absolute title (not the layout template) so the homepage leads with the
  // primary keywords: website monitoring tool / website change detection.
  title: {
    // Matches the H1's promise ("Website monitoring, page by page") while
    // keeping the phrase people actually search for at the front, then names
    // the second half of the product. A title that contradicts the headline
    // costs trust on arrival and tells a search engine the page is about
    // something it is not.
    //
    // "Website change monitoring" leads again: the November 13 title dropped
    // "Change Detection Tool" for the AI Blog Writer, and the monitoring
    // searches ("monitor website for changes", "page change monitoring")
    // were the ones that fell most in the following week.
    absolute: "Website Change Monitoring Tool + AI Site Engineer - MyKavo",
  },
  description:
    "Website change monitoring, page by page: MyKavo alerts you with before-and-after proof when an important page breaks. Then its AI site engineer prepares the fix.",
  keywords: [
    "website monitoring tools",
    "best website monitoring software",
    "website monitoring tool",
    "website change detection tools",
    "website change detection",
    "monitor website for changes",
    "monitor website changes",
    "website content monitoring",
    "website regression monitoring",
    "visual regression testing",
    "SEO monitoring tools",
    "site monitoring tools",
    "broken link monitoring",
    "ai website engineer",
    "technical seo audit",
  ],
  alternates: { canonical: "/" },
  // Shared links show the same promise as the search result.
  openGraph: {
    title: "Website Change Monitoring Tool + AI Site Engineer - MyKavo",
    description:
      "Website change monitoring, page by page: MyKavo alerts you with before-and-after proof when an important page breaks. Then its AI site engineer prepares the fix.",
    url: "/",
    type: "website",
  },
});

// Structured data for search engines AND AI answer engines (AI Overviews,
// ChatGPT, Perplexity): organization, website, the app with real prices, and
// the homepage FAQ. homeFaqJsonLd is built below from the same `FAQS` array the
// page renders, so the markup can never drift from the visible answers.
export const homeJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    organizationNode(),
    websiteNode(),
    // The same SoftwareApplication node (one @id) as /pricing, so answer
    // engines see one product, not two. Prices from plans.ts.
    softwareApplicationNode({
      offers: plans.map((plan) => ({
        name: plan.name,
        priceUsd: plan.priceMonthlyUsd,
        description: plan.headline,
      })),
      featureList: FEATURE_LIST,
    }),
  ],
};

const agencyPlan = getPlan("agency");
const freePlan = getPlan("free");
const proPlan = getPlan("pro");

export const PROBLEMS = [
  {
    time: "Mon 14:09",
    source: "deploy #212",
    text: "A deploy silently breaks the signup button - nobody notices for a week.",
  },
  {
    time: "Tue 03:41",
    source: "plugin update",
    text: "A plugin update flips key pages to noindex - rankings quietly fall.",
  },
  {
    time: "Wed 11:26",
    source: "site rebuild",
    text: "Google Analytics disappears during a rebuild - a month of data lost.",
  },
  {
    time: "Fri 17:58",
    source: "client edit",
    text: "A client edits the homepage - and blames your agency when it breaks.",
  },
];

export const WORKFLOW = [
  {
    step: "01",
    title: "Add your websites",
    desc: "Point MyKavo at every site you manage. It discovers pages via sitemaps and internal links - you pick what matters.",
    keyword: "discovers",
  },
  {
    step: "02",
    title: "Approve a baseline",
    desc: "MyKavo captures a full snapshot of each page: screenshots, SEO tags, links, scripts, performance. You approve it as the known-good state.",
    keyword: "known-good",
  },
  {
    step: "03",
    title: "Monitor automatically",
    desc: "Recurring scans compare every page against its approved baseline using deterministic checks - consistent and reproducible.",
    keyword: "deterministic",
  },
  {
    step: "04",
    title: "Fix what matters",
    desc: "Get one grouped alert with severity levels and before-and-after views. Fix regressions, or approve expected changes as the new baseline.",
    keyword: "one grouped alert",
  },
];

export const USE_CASES = [
  { title: "Agencies", desc: "Monitor every client website from one dashboard. Know about problems before the client calls." },
  { title: "Developers", desc: "Catch regressions after deploys before users report them. Your post-deploy safety net." },
  { title: "SEO teams", desc: "Know the moment titles, canonicals, robots meta, or indexability signals change unexpectedly." },
  { title: "Maintenance businesses", desc: "Prove your maintenance value with monitoring history and clear change reports." },
  { title: "E-commerce", desc: "Checkout buttons, payment scripts, and product pages - watched on every scan." },
  { title: "Website owners", desc: "Sleep well knowing someone is watching your most important pages, and can help you fix them." },
];

export const HOME_TOOLS = [
  {
    href: "/tools/website-change-detector",
    title: "Website Change Detector",
    word: "Compare",
    desc: "Snapshot a page's status, SEO tags, links, and scripts - then re-check later to see what changed.",
    featured: true,
  },
  {
    href: "/tools/meta-tag-checker",
    title: "Meta Tag Checker",
    word: "Inspect",
    desc: "Grade a page's title, description, canonical, robots meta, Open Graph tags, and H1s.",
    featured: false,
  },
  {
    href: "/tools/redirect-chain-checker",
    title: "Redirect Chain Checker",
    word: "Trace",
    desc: "Trace every redirect hop with its status code, and catch loops and long chains.",
    featured: false,
  },
  {
    href: "/tools/script-detector",
    title: "Script Detector",
    word: "Reveal",
    desc: "List every external script on a page and identify the services behind them.",
    featured: false,
  },
  {
    href: "/tools/noindex-checker",
    title: "Noindex Checker",
    word: "Index",
    desc: "See if Google can index a page: robots meta, X-Robots-Tag, status code and robots.txt in one check.",
    featured: false,
  },
  {
    href: "/tools/broken-link-checker",
    title: "Broken Link Checker",
    word: "Find",
    desc: "Find every broken link on a page, with its status code and anchor text.",
    featured: false,
  },
  {
    href: "/tools/wordpress-theme-detector",
    title: "WordPress Theme Detector",
    word: "Detect",
    desc: "Find the theme, its version and parent, and the plugins any WordPress page loads.",
    featured: false,
  },
  {
    href: "/tools/robots-txt-tester",
    title: "Robots.txt Tester",
    word: "Allow?",
    desc: "Test a URL against robots.txt for Googlebot, Bingbot and AI crawlers, with the deciding rule.",
    featured: false,
  },
  {
    href: "/tools/ssl-certificate-checker",
    title: "SSL Certificate Checker",
    word: "Expiry",
    desc: "When the certificate expires, who issued it, what it covers and whether the chain is trusted.",
    featured: false,
  },
];

export const FAQS = [
  {
    q: "How is MyKavo different from uptime monitoring?",
    a: "Uptime tools tell you if a page responds. MyKavo tells you what changed on it - visual layout, SEO tags, content, links, scripts, performance, and conversion elements - and whether that change matters. A page can be 'up' and still be silently broken.",
  },
  {
    q: "Will I get flooded with alerts for tiny changes?",
    a: "No. Low false-positive rates are a core design goal. MyKavo normalizes dynamic content, lets you ignore volatile selectors, groups related changes into one alert, and applies severity thresholds - so notifications stay meaningful.",
  },
  {
    q: "Does MyKavo use AI to detect changes?",
    a: "No. Detection is fully deterministic: previous value versus current value, normalized DOM hashes, and pixel comparison. Results are consistent, reproducible, and explainable. AI comes in after a change is found, to explain it.",
  },
  {
    q: "What does MyKavo AI do?",
    a: `Two things. AI Website Insights explains every alert in plain English: what changed, why it matters and step-by-step fixes for your platform (WordPress, Shopify, Webflow and more), with an urgency call of act now, check this week or probably fine, plus a short weekly status note for each website. The Site Engineer, Ask Kavo, answers questions about your site, finds the cause of a problem and prepares the fix. Both are included on every plan, free plan too.`,
  },
  {
    q: "What is the Site Engineer?",
    a: `Site Engineer is the second half of MyKavo, and you talk to it in Ask Kavo. Monitoring tells you what changed; the Site Engineer finds out why. It audits the whole site, looks for the cause in the code, hosting and CMS you connect, and prepares the fix. Nothing goes live until you approve it, and fixes as pull requests are on Pro and Agency. It also includes the AI Blog Writer, which finds searches your site can win and drafts the post for you to edit: ${keywordAllowanceSummary()}.`,
  },
  {
    q: "Does MyKavo replace rank trackers or backlink tools?",
    a: "No. MyKavo does not track rankings or analyze backlinks, so keep a dedicated SEO suite if you need those. MyKavo watches your pages, finds what broke them and helps you fix it.",
  },
  {
    q: "What is a baseline?",
    a: "A baseline is the approved known-good state of a page. Every scan compares against it. When you make an intentional change, you approve it and it becomes the new baseline - so MyKavo always knows the difference between expected and unexpected changes.",
  },
  {
    q: "How many websites can I monitor?",
    // Built from plans.ts: this answer is also FAQPage markup that AI answer
    // engines quote, so a hand-typed price here would spread a wrong fact.
    a: `The free plan monitors ${freePlan.limits.websites} website with ${freePlan.limits.pagesPerWebsite} pages, checked weekly. Pro is $${proPlan.priceMonthlyUsd}/month for ${proPlan.limits.websites} websites with ${proPlan.limits.pagesPerWebsite} pages each, checked daily - ideal for freelancers and small teams. Agency is $${agencyPlan.priceMonthlyUsd}/month for ${agencyPlan.limits.websites} websites with ${agencyPlan.limits.pagesPerWebsite} pages each, plus white-label client reports and up to ${agencyPlan.limits.maxMembers} team members. New accounts start on the free plan, no card needed.`,
  },
  {
    q: "Is it safe to point MyKavo at my site?",
    a: "Yes. MyKavo only reads your public pages with strict limits on request counts, sizes, and frequency, respects robots.txt protections, and never stores credentials for your site.",
  },
  {
    q: "How do I monitor a website for changes?",
    a: "Pick the pages that matter, capture an approved baseline of each, and re-scan them on a schedule against that baseline. MyKavo automates all three steps: paste a URL, select pages, approve the baseline, and severity-ranked alerts with before-and-after evidence arrive whenever something meaningful changes.",
  },
  {
    q: "What is visual regression testing?",
    a: "Visual regression testing compares screenshots of a page against an approved baseline and flags pixel differences - broken layouts, missing sections, font failures. MyKavo runs it automatically on any live website with masks and thresholds to suppress noise, no test code or CI pipeline required.",
  },
  {
    q: "What makes the best website monitoring software?",
    a: "Four things: it should detect meaningful change (not just uptime), keep false positives near zero, show before-and-after evidence for every alert, and cover the full surface - visual, SEO, content, links, scripts, performance, and availability - in one place. That checklist is exactly what MyKavo is built around.",
  },
  {
    q: "What should I look for in an SEO monitoring tool?",
    a: "Rank trackers tell you that traffic moved; an SEO monitoring tool tells you what changed on the page to move it. Look for alerts on title, meta description, canonical, robots meta and H1 changes, indexability flips like index to noindex, broken internal links, redirect changes, and sitemap or robots.txt regressions - each with the previous and current value. MyKavo covers all of those, adds a technical site audit of 99 checks across 23 categories, and correlates them with your Google Search Console data.",
  },
  {
    q: "Is there a free website monitoring tool?",
    a: `MyKavo has a genuinely free plan: one website, five monitored pages, weekly scans, 30-day history and email alerts, with no card required. It is a working plan and it does not expire. Every new account starts on it, and you can upgrade when you need more. The Free plan includes a 150-page site audit each day, and all ${TOOLS.length} free tools work without an account at all.`,
  },
];

export const AGENCY_POINTS = [
    "Severity-ranked change feed across all clients",
    "Before-and-after evidence for every change",
    "Post-deploy checks - “Deploy verified” after every release",
    "White-label client reports with your logo and colors",
    "Shareable report links that prove your retainer's value",
    "Public status pages and uptime badges",
];

export const SOLUTION_LINKS = [
    { href: "/visual-regression-testing", label: "Visual regression testing" },
    { href: "/seo-monitoring", label: "SEO monitoring" },
    { href: "/website-content-monitoring", label: "Website content monitoring" },
    { href: "/website-monitoring-for-wordpress", label: "Website monitoring for WordPress" },
    { href: "/website-monitoring-for-shopify", label: "Website monitoring for Shopify" },
    { href: "/website-monitoring-for-webflow", label: "Website monitoring for Webflow" },
];

export const GUIDE_LINKS = [
    { href: "/guides/how-to-monitor-website-changes", label: "How to monitor website changes" },
    { href: "/guides/website-monitoring-checklist", label: "Website monitoring checklist" },
    { href: "/guides/website-maintenance-checklist", label: "Website maintenance checklist" },
    { href: "/guides/website-deployment-checklist", label: "Website deployment checklist" },
    { href: "/blog", label: "The MyKavo blog" },
];

export const homeFaqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

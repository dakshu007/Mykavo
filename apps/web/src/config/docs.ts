/**
 * Public product documentation.
 *
 * This exists because of a specific, repeated criticism: AI answer engines
 * describing MyKavo note that it lacks public documentation and independent
 * validation, and conclude that the only responsible way to evaluate it is to
 * try the free plan. That is a fair conclusion to draw from a site that had
 * marketing pages and a dashboard and nothing in between - and it is the kind
 * of gap that no amount of landing-page copy closes, because documentation is
 * a different genre: it describes what the software does, including the
 * limits, rather than why you should want it.
 *
 * So these pages are written to be checkable rather than persuasive. Every
 * number is one the product actually enforces, every limit is stated as a
 * limit, and where MyKavo does not do something the page says so. A
 * documentation set that reads like a brochure fails at the one job it was
 * added to do.
 *
 * Content is structured rather than raw JSX so that ordered procedures can
 * emit HowTo structured data automatically - answer engines lift steps from
 * HowTo far more readily than from prose.
 */

import { AGENT_LIMITS } from "@mykavo/keyword-agent/pure";
import { FREE_REWRITES_PER_POST, FREE_VISIBLE_KEYWORDS, keywordAllowanceSummary } from "./ai-keywords";
import { AGENCY_PRICE, PRO_PRICE } from "@/config/prices";

export type DocBlock =
  | { type: "p"; text: string }
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "note"; text: string }
  /** A copyable snippet (SQL, shell). Shown as-is, never executed. */
  | { type: "code"; language: string; text: string }
  | { type: "table"; head: string[]; rows: string[][] }
  /**
   * An ordered procedure. `name` becomes the HowTo name, so it must describe
   * the whole task ("Add your first website to MyKavo"), not the section.
   */
  | { type: "steps"; name: string; description: string; items: { title: string; text: string }[] };

export interface DocArticle {
  slug: string;
  title: string;
  /** Meta description and hub-card subtitle. */
  description: string;
  keywords: string[];
  /** The 50-70 word direct answer that opens the page. */
  capsule: string;
  blocks: DocBlock[];
  faqs?: { q: string; a: string }[];
}

export interface DocSection {
  slug: string;
  title: string;
  description: string;
  articles: DocArticle[];
}

export const DOCS_UPDATED = "October 14, 2026";
export const DOCS_PUBLISHED_ISO = "2026-09-20";

export const DOC_SECTIONS: DocSection[] = [
  {
    slug: "getting-started",
    title: "Getting started",
    description:
      "From a new account to a monitored website with an approved baseline, in the order you will actually do it.",
    articles: [
      {
        slug: "quick-start",
        title: "Quick start: monitoring your first website",
        description:
          "The complete path from signing up to a monitored website with an approved baseline, in seven steps.",
        keywords: ["how to monitor a website for changes", "mykavo quick start", "website monitoring setup"],
        capsule:
          "Add a website, let MyKavo discover its pages, choose the ones that matter, run a baseline scan, and approve the result as your known-good state. From then on every scheduled scan is compared against that baseline, and you are told only about what changed.",
        blocks: [
          {
            type: "steps",
            name: "Set up website change monitoring with MyKavo",
            description:
              "Add a website to MyKavo, choose which pages to monitor, and approve a baseline so future scans are compared against a known-good state.",
            items: [
              {
                title: "Create an account",
                text: "Sign up at mykavo.app with an email address and password, or with Google. A personal workspace is created for you automatically - the workspace owns your websites, your plan and your notification settings. Every new account starts on the Free plan, with no card required, and you can upgrade from Billing at any time.",
              },
              {
                title: "Add a website",
                text: "Enter the full URL including https://. MyKavo validates that the address resolves and is reachable, and rejects addresses that point at private or internal networks. The Free plan allows one website, Pro eight and Agency thirty.",
              },
              {
                title: "Let MyKavo discover your pages",
                text: "MyKavo reads robots.txt, follows any sitemap declarations it finds, parses sitemap index files, and falls back to crawling internal links from the homepage. Discovery is bounded - it will not crawl your site indefinitely.",
              },
              {
                title: "Choose the pages to monitor",
                text: "Select the pages that carry revenue or risk: homepage, pricing, checkout, key landing pages, the contact form. Monitoring everything is rarely useful; monitoring the pages you would be woken up for is. Free allows five monitored pages, Pro fifteen per website and Agency twenty-five per website.",
              },
              {
                title: "Run the baseline scan",
                text: "The first scan captures each page's screenshot, normalized DOM, visible text, SEO metadata, headings, internal links, third-party scripts and performance figures. It deliberately creates no change events - there is nothing to compare against yet.",
              },
              {
                title: "Approve the baseline",
                text: "Review what was captured and approve it. That approved state becomes the reference every future scan is compared against, which is what separates MyKavo from tools that compare each check against the previous one.",
              },
              {
                title: "Turn on alerts and let it run",
                text: "Email alerts are on by default and go to your account's address - one summary per scan, for high and critical changes. Change the recipients, the severity, or switch email off in Notifications. Scans then run daily on every paid plan and weekly on Free. Manual scans come with every paid plan, not with Free.",
              },
            ],
          },
          { type: "h2", text: "What happens after the first scan" },
          {
            type: "p",
            text: "Each scheduled scan captures the same set of measurements and compares them with the approved baseline. Anything that differs becomes a change event with a severity, a category, the previous value, the current value, and - for visual differences - a before screenshot, an after screenshot and a pixel diff.",
          },
          {
            type: "p",
            text: "You then do one of two things with each change. If it was expected, approve it: the new state becomes the baseline and it stops alerting. If it was not, fix the site and rescan. That loop is the entire product.",
          },
          {
            type: "note",
            text: "A first scan that finds problems is normal. The baseline records what your site looks like now, not what it should look like - run the site audit separately to find pre-existing issues.",
          },
        ],
        faqs: [
          {
            q: "How long does the first scan take?",
            a: "Usually under a minute for a handful of pages. Scans run asynchronously on MyKavo's own infrastructure, so you can close the tab - the dashboard updates when it finishes.",
          },
          {
            q: "Do I need to install anything on my website?",
            a: "No. MyKavo visits your pages the way a browser does. There is no script to embed and no DNS change. On WordPress there is an optional free plugin that lists every update and, on Pro and Agency, checks the site after each one - see the WordPress plugin guide.",
          },
          {
            q: "Will MyKavo slow my site down?",
            a: "No. A scan is a small number of page loads at a scheduled time - far less traffic than a search engine crawler, and nothing at all between scans.",
          },
        ],
      },
      {
        slug: "choosing-pages-to-monitor",
        title: "Choosing which pages to monitor",
        description:
          "Monitored-page slots are limited on every plan. How to spend them on the pages where a regression actually costs you money.",
        keywords: ["which pages to monitor", "website monitoring best practices"],
        capsule:
          "Monitor the pages where a silent break costs money or trust: the homepage, pricing, checkout or enquiry path, your top organic landing pages, and anything with a form. Skip pages that change constantly by design, like a blog index or a news feed - they generate noise without telling you anything you did not expect.",
        blocks: [
          { type: "h2", text: "Start with the pages that carry revenue" },
          {
            type: "ul",
            items: [
              "Homepage - the page most likely to be edited by someone other than you.",
              "Pricing - a wrong price is the most expensive kind of silent change.",
              "Checkout, booking or enquiry pages - where a missing button costs a sale directly.",
              "Your best-performing organic landing pages - if you use Search Console, MyKavo can show you which ones those are.",
              "Any page carrying a third-party script you depend on: analytics, tag manager, payment, chat.",
            ],
          },
          { type: "h2", text: "Pages that are usually a poor use of a slot" },
          {
            type: "ul",
            items: [
              "Blog indexes, news feeds and anything paginated - they change on purpose, constantly.",
              "Pages with rotating testimonials, carousels or personalised content, unless you mask the volatile region.",
              "Staging or preview URLs that are meant to change.",
              "Near-identical template pages - monitor two or three representative ones rather than forty.",
            ],
          },
          { type: "h2", text: "If a page you need is noisy" },
          {
            type: "p",
            text: "You do not have to give up on it. Use ignored selectors to exclude an element from comparison entirely, or screenshot masks to paint over a region so it cannot trigger a visual difference. A page with a live counter or an ad slot is perfectly monitorable once that region is excluded.",
          },
        ],
      },
      {
        slug: "reading-a-change",
        title: "Reading a change and deciding what to do",
        description:
          "What each field on a change means, what the severity levels are for, and when to approve rather than fix.",
        keywords: ["website change alert", "regression monitoring workflow"],
        capsule:
          "Every change tells you what changed, where, when, what it was before, what it is now, and how severe MyKavo thinks it is. You then either approve it - making the new state the baseline - or treat it as a regression, fix the site and rescan. Approving is not dismissing: it moves the reference point.",
        blocks: [
          { type: "h2", text: "What a change record contains" },
          {
            type: "table",
            head: ["Field", "What it tells you"],
            rows: [
              ["Category", "Availability, visual, SEO, content, links, script, performance or conversion."],
              ["Severity", "INFO through CRITICAL, from a central rules engine rather than a per-check guess."],
              ["Page", "The exact URL the change was found on."],
              ["Previous value", "What the baseline recorded - the actual old title, canonical, status code or screenshot."],
              ["Current value", "What this scan found instead."],
              ["Detected at", "When the scan that found it ran."],
              ["Evidence", "For visual changes, the before and after screenshots and a pixel diff image."],
            ],
          },
          { type: "h2", text: "Approve, or fix" },
          {
            type: "p",
            text: "Approving a change means \"this was intentional\". The current state becomes the new approved baseline, the change stops appearing as open, and future scans compare against the new state. Use it after a redesign, a deliberate copy change, or a planned price update.",
          },
          {
            type: "p",
            text: "If a change was not intentional, it is a regression. Fix the site, then run a scan. When the page matches the baseline again the change resolves. Nothing is silently discarded - the history stays, which is what makes it possible to answer \"when did this break?\" weeks later.",
          },
          {
            type: "note",
            text: "Ignoring a change is different from approving it. Ignoring hides this occurrence without moving the baseline, so the same difference will be detected again on the next scan.",
          },
        ],
      },
    ],
  },
  {
    slug: "monitoring",
    title: "What MyKavo monitors",
    description:
      "Reference for every category of check, how severity is decided, and how to stop a monitor crying wolf.",
    articles: [
      {
        slug: "what-mykavo-checks",
        title: "Every check MyKavo runs",
        description:
          "The complete list of what is captured on each scan and compared against your approved baseline.",
        keywords: ["website monitoring checks", "what does mykavo monitor", "seo change monitoring"],
        capsule:
          "On every scan MyKavo captures a full-page screenshot, the normalized DOM, visible text, SEO metadata, headings, structured data, internal links, third-party scripts and performance figures for each monitored page, then compares all of it against your approved baseline. Uptime and SSL are checked separately, every five minutes.",
        blocks: [
          { type: "h2", text: "Availability" },
          {
            type: "p",
            text: "HTTP status, final URL after redirects, and redirect behaviour. A page that starts returning 404 or 500, or that begins redirecting somewhere new, is among the highest-severity things MyKavo can find.",
          },
          { type: "h2", text: "Visual" },
          {
            type: "p",
            text: "A full-page screenshot at a fixed viewport, device scale and locale, with animations disabled and fonts loaded, compared pixel by pixel against the baseline screenshot. You get a difference percentage, the two images, and a diff image showing what moved.",
          },
          { type: "h2", text: "SEO" },
          {
            type: "ul",
            items: [
              "Title tag",
              "Meta description",
              "Canonical URL",
              "Robots meta and indexability signals",
              "H1 count and values",
              "Structured data",
            ],
          },
          { type: "h2", text: "Content" },
          {
            type: "p",
            text: "The DOM is normalized before comparison - comments removed, volatile attributes and framework hydration markers stripped, whitespace and attribute order normalized - so that a rebuild which changes nothing visible does not register as a change. Visible text is hashed and compared separately.",
          },
          { type: "h2", text: "Links" },
          {
            type: "p",
            text: "Internal links are extracted and checked, and results are grouped: seventeen newly broken links arrive as one alert, not seventeen emails. Added and removed links are tracked, as are destination status changes.",
          },
          { type: "h2", text: "Scripts" },
          {
            type: "p",
            text: "Third-party scripts are extracted and normalized, so you are told when analytics, a tag manager, a payment script or a chat widget appears or disappears. A vanished analytics script is the classic silent failure - the site works perfectly and you stop being able to measure it.",
          },
          { type: "h2", text: "Performance" },
          {
            type: "p",
            text: "Response time, page weight and request count, compared as percentage regressions rather than absolute thresholds. MyKavo is not a replacement for a dedicated performance monitoring platform and does not claim to be; it catches the step change when a page suddenly doubles in weight.",
          },
          { type: "h2", text: "Conversion elements" },
          {
            type: "p",
            text: "You name a CSS selector and what you expect of it - that it exists, that it is visible, its text, where it links. MyKavo checks each one on every scan, so \"the Start Free Trial button is missing from /pricing\" becomes an alert rather than a support ticket.",
          },
          { type: "h2", text: "Uptime and SSL" },
          {
            type: "p",
            text: "Checked every five minutes, independently of page scans, with downtime incidents recorded and certificate expiry warned about in advance.",
          },
          { type: "h2", text: "What MyKavo does not do" },
          {
            type: "ul",
            items: [
              "Keyword rank tracking, backlink analysis or competitor research.",
              "Monitoring websites you do not own or manage.",
              "Spelling and grammar checking.",
              "Mail server, DNS or file-transfer monitoring.",
              "Synthetic transaction testing or full Lighthouse monitoring on every scan.",
            ],
          },
        ],
      },
      {
        slug: "severity-levels",
        title: "How severity is decided",
        description:
          "The five severity levels, worked examples of each, and why the same change always scores the same way.",
        keywords: ["change severity", "website monitoring alerts severity"],
        capsule:
          "MyKavo scores every change from INFO to CRITICAL using a central, deterministic rules engine - not a model and not a per-check guess. The same change always produces the same severity, which is what makes the number worth acting on and what lets you filter alerts by it without missing things.",
        blocks: [
          { type: "h2", text: "The five levels" },
          {
            type: "table",
            head: ["Severity", "Means", "Examples"],
            rows: [
              [
                "CRITICAL",
                "The page is broken or has been removed from search.",
                "200 becomes 404 or 500; index becomes noindex; a critical conversion element is missing.",
              ],
              [
                "HIGH",
                "Something important changed that probably was not intended.",
                "Canonical tag removed or changed; title removed; analytics script disappeared; redirect destination changed.",
              ],
              [
                "MEDIUM",
                "A meaningful change worth a look.",
                "Title changed; a new redirect appeared; page weight up more than 20%.",
              ],
              ["LOW", "A small change, usually benign.", "Meta description edited; minor copy change."],
              ["INFO", "Recorded for history, not worth interrupting you.", "Tiny visual differences below the noise threshold."],
            ],
          },
          { type: "h2", text: "Why the rules are central" },
          {
            type: "p",
            text: "Severity lives in one rules engine rather than being decided inside each check. That means it is testable, it is consistent between categories, and changing how seriously MyKavo treats something is a single deliberate edit rather than a hunt through the codebase. It also means the score is explainable: there is a rule behind it you can be told about.",
          },
          { type: "h2", text: "Visual difference is an input, not the answer" },
          {
            type: "p",
            text: "A large pixel difference does not automatically mean a high severity, and a small one does not mean a low one. A 2% visual difference that removed your checkout button matters far more than a 40% difference caused by a new hero image. Visual difference percentage feeds the severity engine alongside everything else rather than deciding it.",
          },
        ],
      },
      {
        slug: "reducing-false-positives",
        title: "Reducing false positives",
        description:
          "Ignored selectors, screenshot masks, thresholds and baseline approval - the tools for making alerts trustworthy.",
        keywords: ["false positives website monitoring", "ignore dynamic content monitoring"],
        capsule:
          "A monitor you stop trusting is worse than no monitor. MyKavo stabilises pages before capture, normalizes the DOM, and gives you ignored selectors and screenshot masks for the regions that change by design - so alerts stay rare enough to be worth reading.",
        blocks: [
          { type: "h2", text: "What MyKavo does automatically" },
          {
            type: "ul",
            items: [
              "Waits for DOMContentLoaded, for fonts where possible, and for a bounded network-quiet period - never waiting indefinitely.",
              "Disables CSS animations and transitions, and hides text cursors, so nothing mid-animation is captured.",
              "Captures at a fixed viewport, device scale factor, locale and timezone, so identical pages produce identical bytes.",
              "Normalizes the DOM before hashing: comments, volatile attributes, nonces and framework hydration markers removed.",
              "Applies a noise threshold so sub-1% visual differences are ignored rather than reported.",
            ],
          },
          { type: "h2", text: "What MyKavo checks before it alerts you" },
          {
            type: "ul",
            items: [
              "Looks twice: a page error or a broken link is opened again, and a missing script or a slow response has to show up in two scans in a row.",
              "Groups: the same change on several pages is one alert with the pages listed inside it.",
              "Closes what is over: when a later scan finds the problem gone, the change is marked resolved by itself.",
              "Leaves out what nobody can act on: links added by a new post, new URLs in a sitemap, edits to llms.txt, code changes nobody can see.",
              "Learns from each website: a kind of change you keep approving, have ignored, or that keeps coming and going on a page is still listed, but turned down so it does not alert you. The change says why, and one button turns its alerts back on. Critical changes are never turned down.",
            ],
          },
          { type: "h2", text: "What you can configure" },
          {
            type: "h3",
            text: "Ignored selectors",
          },
          {
            type: "p",
            text: "Elements matching these CSS selectors are removed before comparison entirely. Use them for live counters, \"last updated\" timestamps, rotating testimonials and anything personalised.",
          },
          { type: "h3", text: "Screenshot masks" },
          {
            type: "p",
            text: "Elements matching these selectors are painted over with a solid block in the screenshot only. The mask colour is fixed, so a masked region is byte-identical between scans regardless of what was underneath. Use them for ad slots and third-party embeds you cannot control.",
          },
          { type: "h3", text: "Baseline approval" },
          {
            type: "p",
            text: "The strongest tool of the four. Approving an expected change moves the reference point, so a redesign produces one round of changes you approve rather than a permanent stream of differences against a state that no longer exists.",
          },
          {
            type: "note",
            text: "If one page is generating most of your alerts, that is usually a masking problem rather than a threshold problem. Look at the diff image and mask the region that keeps moving.",
          },
        ],
      },
    ],
  },
  {
    slug: "ai-keywords",
    title: "AI Keywords & Blog Writer",
    description:
      "How MyKavo finds the keywords worth writing about for your site and drafts the blog post, and what each plan allows.",
    articles: [
      {
        slug: "keywords-and-blog-writer",
        title: "AI Keywords & Blog Writer: find what to write, then draft it",
        description:
          "What the AI Keywords & Blog Writer does, where its keywords come from, what a drafted post contains, and the monthly allowances per plan.",
        keywords: ["ai blog writer", "ai keyword research", "striking distance keywords", "seo blog post generator"],
        capsule:
          "The AI Keywords & Blog Writer is the part of MyKavo that helps you win new search traffic. It reads your website and learns your business, finds the keywords worth writing about from your Search Console data, Google search suggestions and live search results, ranks them by what to write first, and drafts a full SEO blog post in one click. You edit the draft and copy it into your site.",
        blocks: [
          {
            type: "p",
            text: "Monitoring protects the traffic you have; AI Keywords helps you win more. You find it in the dashboard under AI Keywords.",
          },
          {
            type: "steps",
            name: "Write an SEO blog post with the MyKavo AI Keywords & Blog Writer",
            description:
              "Confirm your business profile, run a keyword report, then have MyKavo draft a blog post for the keyword you choose.",
            items: [
              {
                title: "Confirm your business profile",
                text: "MyKavo reads your website and fills in a short profile: your business, audience, services, market and language. Check it and correct anything that is off, because every keyword and post is based on it.",
              },
              {
                title: "Connect Search Console (optional)",
                text: "Connecting Google Search Console is optional but makes the results better: MyKavo can then use the searches your site already appears for, including striking distance searches where you rank 8 to 20.",
              },
              {
                title: "Run a keyword report",
                text: "MyKavo combines your Search Console data with Google search suggestions and today's live search results, and ranks the keywords by what to write first.",
              },
              {
                title: "Write the post",
                text: "Pick a keyword and MyKavo writes a full SEO blog post in one click. If the first version is not right, each post includes one free rewrite.",
              },
              {
                title: "Edit and publish it yourself",
                text: "Edit the post in MyKavo, then copy it into your site. The post stays a draft in MyKavo until you do.",
              },
            ],
          },
          { type: "h2", text: "What a drafted post contains" },
          {
            type: "ul",
            items: [
              "A title and a URL slug",
              "A meta description",
              "The article itself",
              "An FAQ section",
              "JSON-LD structured data",
              "Review notes",
            ],
          },
          {
            type: "note",
            text: "MyKavo does not publish to your site. There is no automatic WordPress publishing yet: you copy the finished post into your site yourself.",
          },
          { type: "h2", text: "Allowances" },
          {
            type: "table",
            head: ["", "Free", "Pro", "Agency"],
            rows: [
              ["Keyword reports a month", String(AGENT_LIMITS.free.reports), String(AGENT_LIMITS.pro.reports), String(AGENT_LIMITS.agency.reports)],
              ["Blog posts a month", String(AGENT_LIMITS.free.posts), String(AGENT_LIMITS.pro.posts), String(AGENT_LIMITS.agency.posts)],
              ["Keywords shown per report", `Top ${FREE_VISIBLE_KEYWORDS}`, "All", "All"],
            ],
          },
          {
            type: "p",
            text: `Allowances refill every month: on your billing date on paid plans, and on your signup date on Free. Each post includes ${FREE_REWRITES_PER_POST} free rewrite.`,
          },
          { type: "h2", text: "What it does not do" },
          {
            type: "p",
            text: "It does not track rankings, analyze backlinks or publish to your site. Treat every draft as a draft: read it, check the facts about your business, and edit it before it goes live. MyKavo does not promise rankings or traffic from a post.",
          },
        ],
        faqs: [
          {
            q: "Do I need Google Search Console?",
            a: "No. Search Console is optional. Without it, MyKavo still finds keywords from Google search suggestions and live search results; with it, MyKavo can also use the searches your site already appears for, which usually gives better results.",
          },
          {
            q: "How many keyword reports and blog posts do I get?",
            a: `${keywordAllowanceSummary()}. Allowances refill monthly.`,
          },
          {
            q: "Does MyKavo publish the post to my website?",
            a: "No. The post stays a draft in MyKavo. You edit it there and copy it into your site; there is no automatic WordPress publishing yet.",
          },
        ],
      },
    ],
  },
  {
    slug: "platform",
    title: "Plans, security and data",
    description:
      "Limits by plan, how MyKavo crawls responsibly, and what happens to your data when you delete something.",
    articles: [
      {
        slug: "plans-and-limits",
        title: "Plans and limits",
        description:
          "What the Free, Pro and Agency plans include, what the limits are, and how they are enforced.",
        keywords: ["mykavo pricing", "website monitoring pricing", "free website monitoring", "mykavo free plan"],
        capsule:
          `MyKavo has three plans. Free covers one website with five monitored pages, weekly scans and 30 days of history. Pro is ${PRO_PRICE} a month for eight websites with fifteen pages each, daily scans and a year of history. Agency is ${AGENCY_PRICE} a month for thirty websites with twenty-five pages each and white-label client reports. New accounts start on Free, with no card.`,
        blocks: [
          {
            type: "table",
            head: ["", "Free", "Pro", "Agency"],
            rows: [
              ["Price", "$0", `${PRO_PRICE} / month`, `${AGENCY_PRICE} / month`],
              ["Websites", "1", "8", "30"],
              ["Monitored pages per website", "5", "15", "25"],
              ["Scan frequency", "Weekly", "Daily", "Daily"],
              ["History retained", "30 days", "1 year", "1 year"],
              ["Workspace seats", "1", "3", "15"],
              ["Manual scans", "-", "20 a day", "100 a day"],
              ["White-label client reports", "-", "-", "Included"],
              ["Site audit pages per crawl", "150", "1,500", "2,000"],
              ["Uptime and SSL monitoring", "Included", "Included", "Included"],
              ["Email, Slack, Discord and webhook alerts", "Included", "Included", "Included"],
              ["WordPress plugin", "Included", "Included", "Included"],
              ["WordPress Safe Updates (a check after every update)", "-", "Included", "Included"],
              ["AI keyword reports a month", String(AGENT_LIMITS.free.reports), String(AGENT_LIMITS.pro.reports), String(AGENT_LIMITS.agency.reports)],
              ["AI blog posts a month", String(AGENT_LIMITS.free.posts), String(AGENT_LIMITS.pro.posts), String(AGENT_LIMITS.agency.posts)],
            ],
          },
          { type: "h2", text: "Starting on Free" },
          {
            type: "p",
            text: "Every new account starts on the Free plan. No card is required and Free has no time limit. Upgrade to Pro or Agency from the Billing page whenever you need more websites, more pages or daily scans.",
          },
          {
            type: "p",
            text: "MyKavo no longer offers a Pro trial to new accounts. A Pro trial that was already running keeps every Pro feature until it ends. Without a payment the workspace then moves to Free: the oldest monitored website stays monitored, scanned weekly, and any others are paused, not deleted. Upgrading resumes the paused websites automatically.",
          },
          { type: "h2", text: "Changing plans" },
          {
            type: "p",
            text: "Upgrading from Pro to Agency applies immediately, and you pay only the prorated difference for the rest of the billing period. Moving from Agency back to Pro takes effect at the end of the period you have already paid for. Pro subscriptions that began before the Agency plan launched keep white-label client reports and five seats for as long as the subscription continues.",
          },
          { type: "h2", text: "How limits are enforced" },
          {
            type: "p",
            text: "Every limit is checked on the server when the action is attempted. The interface also shows you when you are at a limit, but that is a convenience - it is not what stops you exceeding it. This matters because it means limits cannot be bypassed by calling the API directly.",
          },
          { type: "h2", text: "What happens when history expires" },
          {
            type: "p",
            text: "Scans and change events older than your plan's retention window are deleted by a nightly sweep, along with their screenshots and diff images. Snapshots referenced by an approved baseline are protected from that sweep regardless of age - your reference point is never deleted out from under you.",
          },
        ],
        faqs: [
          {
            q: "Is there a free plan?",
            a: "Yes. MyKavo has a free plan, and every new account starts on it with no card required. Free covers one website with five monitored pages, weekly scans and 30 days of history.",
          },
          {
            q: "Does the Free plan expire?",
            a: "No. Free is a working plan with no time limit and no card.",
          },
        ],
      },
      {
        slug: "wordpress-plugin",
        title: "The WordPress plugin: install, connect and Safe Updates",
        description:
          "How to install and connect the MyKavo WordPress plugin, what Safe Updates checks, and what the plugin sends to MyKavo.",
        keywords: [
          "mykavo wordpress plugin",
          "wordpress update broke site",
          "check wordpress site after update",
          "wordpress safe updates",
        ],
        capsule:
          "The MyKavo WordPress plugin brings a site's monitoring into wp-admin and adds Safe Updates: when WordPress updates a plugin, theme, translation or itself, or a plugin is activated or deactivated, MyKavo checks the site straight away and names the update on every change it finds. It is free on every plan; automatic checks need Pro or Agency. It adds nothing to the pages visitors load.",
        blocks: [
          {
            type: "steps",
            name: "Install and connect the MyKavo WordPress plugin",
            description: "Add the plugin to a WordPress site and link it to the site's website in MyKavo.",
            items: [
              {
                title: "Install the plugin",
                text: "In WordPress go to Plugins > Add New, search for MyKavo, and install MyKavo - Website Change Monitoring. It is listed at wordpress.org/plugins/mykavo. You need to be an administrator.",
              },
              {
                title: "Activate it",
                text: "Activate the plugin. To install it by hand instead, download the zip from wordpress.org/plugins/mykavo and upload it under Plugins > Add New > Upload Plugin - it is the same plugin.",
              },
              {
                title: "Connect",
                text: "Open MyKavo in the admin menu and press Connect to MyKavo. Sign in, or create a free account, choose which MyKavo website this site is, and approve. If the site is not in MyKavo yet, the approval screen offers to add it first.",
              },
              {
                title: "Check Safe Updates is on",
                text: "Open the Safe Updates tab. The switch is on by default. From now on every update is listed there with a verdict.",
              },
            ],
          },
          { type: "h2", text: "What Safe Updates checks" },
          {
            type: "ul",
            items: [
              "Plugin, theme, WordPress and translation updates, whether you pressed Update or WordPress updated automatically.",
              "A plugin being activated or deactivated, and the active theme being switched.",
              "Several updates in one go (a bulk update, or the nightly automatic run) are reported once, as one check.",
            ],
          },
          {
            type: "p",
            text: "When the update finishes the plugin tells MyKavo what changed, with the old and new versions, and MyKavo runs a deploy check: every monitored page is compared with its approved baseline. The result appears in the Safe Updates tab as \"Verified - nothing changed\" or \"3 changes found after this update\", and every change found is labelled with the update it appeared after. The same verdict goes to your email and chat alerts if you use them.",
          },
          {
            type: "note",
            text: "Automatic checks are part of Pro and Agency. On the Free plan every update is still listed, so you know what changed and when, but no check runs.",
          },
          { type: "h2", text: "Other things the plugin adds" },
          {
            type: "ul",
            items: [
              "The MyKavo screen: status, uptime, response time and SSL, changes with before-and-after screenshots, one-click approve, fixed or ignore, scan history and monitored pages.",
              "A \"Monitor with MyKavo\" link under every published page and post, and an address box on the Pages tab.",
              "With WooCommerce active, a store guard that shows whether Shop, Cart, Checkout and My account are monitored and adds the missing ones.",
              "A warning on the Plugins screen for a plugin whose last update changed the site.",
              "A MyKavo test in Tools > Site Health and a MyKavo section in its Info tab.",
              "WP-CLI commands: wp mykavo status, changes, scan --wait, monitor, updates, safe-updates and disconnect.",
            ],
          },
          { type: "h2", text: "Performance and privacy" },
          {
            type: "p",
            text: "The plugin adds nothing to the pages visitors load: no scripts, styles, database queries or remote requests, no autoloaded options and no cron jobs. It sends MyKavo only the site's address when connecting, the names and versions of what was updated or switched on or off, the addresses of pages you choose to monitor, and the actions you take on the MyKavo screen. Nothing about visitors is sent. The connection key stays on your server and works for that one website only.",
          },
          { type: "h2", text: "Disconnecting" },
          {
            type: "p",
            text: "Disconnect from the MyKavo screen's menu, from Settings > WordPress sites in the MyKavo dashboard, or by deleting the website in MyKavo. Deleting the plugin removes everything it stored on the site. Monitoring in your MyKavo account is not affected.",
          },
        ],
        faqs: [
          {
            q: "Does the plugin slow WordPress down?",
            a: "No. Nothing runs on the pages visitors load. The plugin works inside wp-admin and right after an update, and scanning happens on MyKavo's servers.",
          },
          {
            q: "Which WordPress and PHP versions are supported?",
            a: "WordPress 6.2 or newer, tested up to 7.1, on PHP 7.4 or newer.",
          },
        ],
      },
      {
        slug: "deploy-checks",
        title: "Deploy checks: Vercel, Netlify and GitHub Actions",
        description:
          "Start a MyKavo check the moment a deploy finishes - from a GitHub Actions step, a Netlify deploy notification or a Vercel webhook - and get a verdict on what the release changed.",
        keywords: [
          "post deploy website check",
          "vercel deploy monitoring",
          "netlify deploy notification webhook",
          "github actions website regression check",
          "check website after deploy",
        ],
        capsule:
          "A deploy check scans a website the moment a release goes out. Your pipeline sends a POST to the website's deploy hook URL, MyKavo compares every monitored page with its approved baseline, and the verdict arrives in your alert channels: \"Deploy verified\" when nothing important changed, or the changes with before-and-after evidence.",
        blocks: [
          { type: "h2", text: "How deploy checks work" },
          {
            type: "ul",
            items: [
              "Each website has its own deploy hook URL. Anything that can send an HTTP POST can start a check: a CI step, a hosting provider's deploy notification, a script.",
              "The check is a full scan of the website's monitored pages against their approved baselines, the same as a scheduled scan, labelled as a deploy in the scan history.",
              "An optional JSON body like {\"note\":\"v2.4.1\"} labels the check with your release (up to 140 characters). Any other body is ignored, so a provider's own payload is fine.",
            ],
          },
          {
            type: "note",
            text: "Deploy checks are part of the Pro and Agency plans, and each check counts toward the plan's daily on-demand scan quota. Call the hook for production deploys, not for every preview.",
          },
          {
            type: "steps",
            name: "Turn on deploy checks for a website",
            description: "Get the deploy hook URL that your pipeline will call.",
            items: [
              {
                title: "Enable deploy checks",
                text: "In MyKavo open the website, go to Deploy checks and press Enable deploy checks.",
              },
              {
                title: "Copy the deploy hook URL",
                text: "Copy the URL and store it as a secret in your CI or hosting provider. Anyone with it can start checks for this website, so keep it out of your repository.",
              },
            ],
          },
          { type: "h2", text: "GitHub Actions" },
          {
            type: "p",
            text: "Save the URL as a repository secret named MYKAVO_DEPLOY_HOOK (Settings > Secrets and variables > Actions), then add a step after the step that deploys to production. It only runs when the deploy succeeded, and labels the check with the short commit hash.",
          },
          {
            type: "code",
            language: "YAML",
            text: `- name: Check the site with MyKavo
  if: success()
  env:
    MYKAVO_DEPLOY_HOOK: \${{ secrets.MYKAVO_DEPLOY_HOOK }}
  run: |
    curl -fsS -X POST "$MYKAVO_DEPLOY_HOOK" \\
      -H "Content-Type: application/json" \\
      -d "{\\"note\\":\\"\${GITHUB_SHA::7}\\"}"`,
          },
          {
            type: "p",
            text: "The same one-line curl works in any CI system - GitLab CI, CircleCI, Bitbucket Pipelines, Jenkins - after the production deploy step.",
          },
          { type: "h2", text: "Netlify" },
          {
            type: "p",
            text: "In your Netlify site open the deploy notification settings and add an outgoing webhook for the Deploy succeeded event, with your deploy hook URL as the URL to notify. Netlify posts its deploy details as JSON; MyKavo ignores them and starts the check. If the site also builds deploy previews or branch deploys, they send the event too - each one starts a check of your production pages, so for busy sites prefer a step in your build or CI that runs only for production.",
          },
          { type: "h2", text: "Vercel" },
          {
            type: "p",
            text: "If you deploy to production from CI with the Vercel CLI, add the curl step from the GitHub Actions example right after the production deploy command. On plans that include webhooks you can instead add a webhook in your Vercel team settings for the deployment succeeded event on your project, pointing at the deploy hook URL. Webhook events also fire for preview deployments, so the CI step is the better fit when you deploy previews often.",
          },
          { type: "h2", text: "What the verdict looks like" },
          {
            type: "ul",
            items: [
              "Nothing important changed: a \"Deploy verified\" notification, and the check appears in the scan history with your note.",
              "Something changed: the changes are listed by severity, each with previous and current values and before-and-after screenshots, and the check carries your note so you know which release it followed.",
              "Expected changes from the release can be approved in one go, which updates the baselines for the next deploy.",
            ],
          },
          { type: "h2", text: "Security and limits" },
          {
            type: "ul",
            items: [
              "The deploy hook URL works for one website and can only start a check. It cannot read data or change settings.",
              "If the URL leaks, regenerate it under Deploy checks. The old URL stops working immediately.",
              "Repeated calls are rate limited, and a call that arrives while a check is already running does not start a second one.",
            ],
          },
        ],
        faqs: [
          {
            q: "Does MyKavo need access to my repository or hosting account?",
            a: "No. Your pipeline calls MyKavo's deploy hook, and MyKavo checks your public pages from the outside. It never connects to GitHub, Vercel or Netlify.",
          },
          {
            q: "Which pages does a deploy check scan?",
            a: "The website's monitored pages - the same pages as a scheduled scan - compared against their approved baselines.",
          },
        ],
      },
      {
        slug: "supabase",
        title: "Supabase: check your site when content or code changes",
        description:
          "Use a Supabase Database Webhook, or a trigger with pg_net, to start a MyKavo check whenever content is published, and monitor the pages of apps built on Supabase.",
        keywords: [
          "supabase website monitoring",
          "supabase database webhook",
          "supabase pg_net webhook",
          "monitor supabase app changes",
        ],
        capsule:
          "MyKavo checks the public pages of sites and apps built on Supabase, and it can run a check the moment your data changes. Point a Supabase Database Webhook, or a trigger that calls pg_net, at your website's MyKavo deploy hook. When content is published, MyKavo compares every monitored page with its approved baseline and reports what changed.",
        blocks: [
          { type: "h2", text: "What the integration does" },
          {
            type: "ul",
            items: [
              "Content-driven sites often read pages straight from Supabase tables, so a single row can change what visitors see. The integration starts a MyKavo check when that happens, instead of waiting for the next scheduled scan.",
              "The check compares every monitored page with its approved baseline: status codes, titles, meta descriptions, canonicals, robots tags, visible content, screenshots, scripts and the buttons and forms you marked as conversion elements.",
              "The verdict goes to your alert channels: \"Deploy verified\" when nothing important changed, or the list of changes with before-and-after evidence.",
            ],
          },
          {
            type: "note",
            text: "Deploy checks are part of the Pro and Agency plans, and each check counts toward the plan's daily on-demand scan quota. Trigger checks on meaningful events such as publishing, not on every row edit.",
          },
          {
            type: "steps",
            name: "Start a MyKavo check from a Supabase Database Webhook",
            description: "Connect a Supabase table to MyKavo so that publishing content starts a check of the website.",
            items: [
              {
                title: "Copy your deploy hook URL",
                text: "In MyKavo open the website, go to Deploy checks and press Enable deploy checks. Copy the deploy hook URL. It is a secret: anyone with it can start checks for this website.",
              },
              {
                title: "Create a Database Webhook in Supabase",
                text: "In the Supabase dashboard open Database Webhooks and create a new webhook. Choose the table that holds your published content and the events that matter, usually Insert and Update.",
              },
              {
                title: "Point it at MyKavo",
                text: "Set the type to HTTP Request, the method to POST and the URL to your deploy hook URL. Keep the Content-Type header as application/json. MyKavo ignores the row data Supabase sends.",
              },
              {
                title: "Publish something",
                text: "Publish or update a row. The website's scan history in MyKavo shows a new deploy check within seconds, and the verdict arrives when it finishes.",
              },
            ],
          },
          { type: "h2", text: "Only on publish: a trigger with pg_net" },
          {
            type: "p",
            text: "A Database Webhook fires on every matching event. To check only when a post goes live, call the hook from a trigger with the pg_net extension, and keep the URL in Supabase Vault rather than in your SQL. The example assumes a posts table with a boolean published column; adjust the names to your schema.",
          },
          {
            type: "code",
            language: "SQL",
            text: `-- Once: enable pg_net and store the hook URL as a Vault secret.
create extension if not exists pg_net;
select vault.create_secret('https://mykavo.app/api/hooks/deploy/YOUR_TOKEN', 'mykavo_deploy_hook');

create or replace function public.mykavo_check_on_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hook_url text;
begin
  select decrypted_secret into hook_url
  from vault.decrypted_secrets
  where name = 'mykavo_deploy_hook';

  if hook_url is not null then
    perform net.http_post(
      url := hook_url,
      body := jsonb_build_object('note', 'Content published in Supabase'),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return new;
end;
$$;

create trigger mykavo_check_on_publish
after insert or update of published on public.posts
for each row
when (new.published is true)
execute function public.mykavo_check_on_publish();`,
          },
          {
            type: "p",
            text: "The optional note (up to 140 characters) appears in the scan history and in the verdict, so you can tell which change started the check. pg_net sends the request asynchronously, so publishing is never slowed down or blocked by MyKavo.",
          },
          { type: "h2", text: "After you deploy code" },
          {
            type: "p",
            text: "Front ends on Supabase are usually deployed from CI or a host such as Vercel or Netlify. Add one step after the deploy that sends a POST to the same deploy hook URL, for example with curl and a JSON body like {\"note\":\"v1.4.0\"}. The same check runs, labelled with your release.",
          },
          { type: "h2", text: "What to monitor on a Supabase app" },
          {
            type: "ul",
            items: [
              "Public pages rendered from your tables: the home page, listings and detail pages that bring in search traffic.",
              "Sign-up and log-in pages, with the form and its submit button added as conversion elements, so a broken auth screen is a critical alert.",
              "Pricing and checkout pages, and any page that loads analytics or payment scripts.",
            ],
          },
          {
            type: "p",
            text: "MyKavo loads pages the way a signed-out visitor does. It does not sign in, so it cannot check pages behind authentication, and it never connects to your database: the only link is the webhook you create.",
          },
          { type: "h2", text: "Security" },
          {
            type: "ul",
            items: [
              "The deploy hook URL works for one website and can only start a check. It cannot read data or change settings.",
              "If the URL leaks, regenerate it under Deploy checks. The old URL stops working immediately; update the Vault secret or webhook with the new one.",
              "Repeated calls are rate limited, and a call that arrives while a check is already running does not start a second one.",
            ],
          },
        ],
        faqs: [
          {
            q: "Does MyKavo need access to my Supabase project?",
            a: "No. MyKavo never connects to your database or API. Supabase calls MyKavo's deploy hook when your data changes, and MyKavo checks your public pages from the outside.",
          },
          {
            q: "Will a bulk import start hundreds of checks?",
            a: "No. The hook is rate limited and a check that is already running absorbs further calls. For bulk jobs, prefer a trigger that fires only when content is published, or call the hook once at the end of the job.",
          },
        ],
      },
      {
        slug: "how-mykavo-crawls",
        title: "How MyKavo crawls, and how it protects your network",
        description:
          "The user agent, robots.txt handling, request limits, and the SSRF protections applied to every URL.",
        keywords: ["mykavo bot", "website monitoring crawler", "ssrf protection"],
        capsule:
          "MyKavo identifies itself as MyKavoBot, respects robots.txt, and crawls within bounded limits rather than indefinitely. Every URL it is asked to fetch - including ones discovered from your own sitemap - is independently validated against private, loopback, link-local and cloud-metadata address ranges before any request is made.",
        blocks: [
          { type: "h2", text: "Identifying itself" },
          {
            type: "p",
            text: "Scans use a user agent naming MyKavoBot and linking to a page explaining what it is, so your logs and your firewall can tell what the traffic is. MyKavo does not disguise itself as a normal browser.",
          },
          { type: "h2", text: "Respecting robots.txt" },
          {
            type: "p",
            text: "robots.txt is read during discovery and respected. MyKavo does not include a setting to bypass it.",
          },
          { type: "h2", text: "Why every URL is re-validated" },
          {
            type: "p",
            text: "A monitoring service fetches URLs supplied by its users, which makes it an attractive way to reach things the internet cannot otherwise see - internal dashboards, cloud metadata endpoints, services on a private network. MyKavo therefore treats every URL as untrusted, no matter where it came from.",
          },
          {
            type: "ul",
            items: [
              "Only HTTP and HTTPS are allowed; URLs containing credentials are rejected.",
              "DNS is resolved and the resulting address checked before the request is made.",
              "Localhost, loopback, private, link-local and reserved ranges are blocked, as are cloud metadata endpoints.",
              "Redirects are re-validated at every hop, with a maximum redirect count - a public URL that redirects to an internal one is stopped at the redirect.",
              "Request timeouts, maximum response size, and per-workspace rate limits are all enforced.",
            ],
          },
          {
            type: "note",
            text: "This applies to URLs found in your sitemap and in your page HTML too, not just ones typed into the dashboard. Discovered URLs are not more trusted than typed ones.",
          },
          { type: "h2", text: "Bounded crawling" },
          {
            type: "p",
            text: "Discovery has maximum page counts, maximum discovered URLs and a maximum scan duration. MyKavo will not crawl a large site indefinitely, which protects your server as much as its own.",
          },
        ],
      },
      {
        slug: "your-data",
        title: "Your data, and what deletion actually deletes",
        description:
          "What MyKavo stores, where screenshots live, and what happens when you delete a website or an account.",
        keywords: ["mykavo data retention", "delete website monitoring data"],
        capsule:
          "MyKavo stores page measurements and screenshots for the retention window your plan allows. Screenshots live in object storage, never in the database. Deleting a website removes its scans, snapshots and change events immediately, and queues its screenshots and diff images for deletion from object storage.",
        blocks: [
          { type: "h2", text: "What is stored" },
          {
            type: "ul",
            items: [
              "Per-page measurements: status codes, timings, hashes, SEO metadata, headings, links, scripts and page weight.",
              "Full-page screenshots, stored in object storage and capped at 150KB each.",
              "Change events with previous and current values, plus diff images for visual changes.",
              "Account and workspace records, and notification history.",
            ],
          },
          { type: "h2", text: "What deletion does" },
          {
            type: "p",
            text: "Deleting a website removes it and everything belonging to it from the database in one transaction: monitored pages, scans, snapshots, baselines and change events. Its screenshots and diff images are then queued for deletion from object storage and removed by a worker, usually within seconds.",
          },
          {
            type: "p",
            text: "Screenshots are stored content-addressed, meaning two pages that look identical share one stored image. Deletion is therefore reference-counted: an image is only removed once nothing else points at it, so deleting one website can never blank another one's history.",
          },
          { type: "h2", text: "Retention" },
          {
            type: "p",
            text: "Scan history older than your plan's window is removed nightly, along with the associated artifacts. Snapshots referenced by an approved baseline are exempt - the baseline is your reference point and is not aged out.",
          },
        ],
      },
    ],
  },
];

export function findDocSection(slug: string): DocSection | undefined {
  return DOC_SECTIONS.find((s) => s.slug === slug);
}

export function findDocArticle(
  sectionSlug: string,
  articleSlug: string,
): { section: DocSection; article: DocArticle } | undefined {
  const section = findDocSection(sectionSlug);
  const article = section?.articles.find((a) => a.slug === articleSlug);
  return section && article ? { section, article } : undefined;
}

/** Every article, flattened - for the sitemap and the docs index. */
export function allDocArticles(): { section: DocSection; article: DocArticle }[] {
  return DOC_SECTIONS.flatMap((section) =>
    section.articles.map((article) => ({ section, article })),
  );
}

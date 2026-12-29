/** The eight kinds of change MyKavo watches, each with one real-looking example. */
export interface ChangeCategory {
  key: ChangeCategoryKey;
  name: string;
  headline: string;
  blurb: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  field: string;
  before: string;
  after: string;
  footnote: string;
}

export type ChangeCategoryKey =
  | "availability"
  | "visual"
  | "seo"
  | "content"
  | "links"
  | "scripts"
  | "performance"
  | "conversion";

export const CHANGE_CATEGORIES: ChangeCategory[] = [
  {
    key: "availability",
    name: "Availability",
    headline: "A page starts failing",
    blurb:
      "Every scan records the HTTP status and final URL of every monitored page. A 200 that turns into a 404 or 500 is flagged as critical immediately.",
    severity: "CRITICAL",
    field: "HTTP status · /checkout",
    before: "200 OK",
    after: "500 Internal Server Error",
    footnote: "Detected on the next scan - before your customers pile up in support.",
  },
  {
    key: "visual",
    name: "Visual",
    headline: "The layout silently breaks",
    blurb:
      "Full-page screenshots compared pixel by pixel against the approved baseline, with masks and ignore rules so dynamic content never cries wolf.",
    severity: "HIGH",
    field: "Pixel diff · homepage",
    before: "0.3% (normal drift)",
    after: "12.4% of the page changed",
    footnote: "Before-and-after screenshots plus a diff image stored with every event.",
  },
  {
    key: "seo",
    name: "SEO",
    headline: "Rankings quietly at risk",
    blurb:
      "Titles, meta descriptions, canonicals, robots meta, H1s, and indexability signals - deterministic previous-vs-current comparison on the tags that decide whether you rank.",
    severity: "CRITICAL",
    field: "robots meta · /tents",
    before: "index, follow",
    after: "noindex, nofollow",
    footnote: "An accidental noindex can erase a page from Google. MyKavo treats it as critical.",
  },
  {
    key: "content",
    name: "Content",
    headline: "Words change without warning",
    blurb:
      "Normalized text comparison catches meaningful copy changes - prices, headlines, legal text - while ignoring volatile fragments like timestamps.",
    severity: "MEDIUM",
    field: "H1 · /pricing",
    before: "Simple pricing for every team",
    after: "Home",
    footnote: "A CMS revert or template bug often shows up as content regression first.",
  },
  {
    key: "links",
    name: "Links",
    headline: "Internal links start 404ing",
    blurb:
      "Every internal link extracted and checked on every scan. Breakages are grouped into one alert - never one email per dead link.",
    severity: "HIGH",
    field: "Internal links · site-wide",
    before: "142 links · all resolving",
    after: "17 links → 404",
    footnote: "One grouped alert: “17 internal links became broken”, with the full list.",
  },
  {
    key: "scripts",
    name: "Scripts",
    headline: "A tracking script vanishes",
    blurb:
      "External scripts are extracted and identified - Analytics, Tag Manager, Meta Pixel, Stripe, and more. Removals and unknown additions get flagged.",
    severity: "HIGH",
    field: "Scripts · site-wide",
    before: "googletagmanager.com present",
    after: "googletagmanager.com missing",
    footnote: "A rebuild that drops Analytics costs you a month of data. Caught in one scan.",
  },
  {
    key: "performance",
    name: "Performance",
    headline: "The page gets heavy",
    blurb:
      "Lightweight indicators tracked on every scan: response time, page weight, request count. Sustained regressions raise severity across scans.",
    severity: "MEDIUM",
    field: "Page weight · /booking",
    before: "1.4 MB · 38 requests",
    after: "2.0 MB · 61 requests",
    footnote: "A +43% weight jump after a deploy is a regression, not a redesign.",
  },
  {
    key: "conversion",
    name: "Conversion",
    headline: "Your signup button disappears",
    blurb:
      "Define the elements your business depends on - CTAs, forms, checkout buttons. MyKavo checks existence, visibility, text, and destination on every scan.",
    severity: "CRITICAL",
    field: "“Start Free Trial” button · /pricing",
    before: "present · visible",
    after: "missing from the page",
    footnote: "The most expensive kind of silent breakage - and the easiest to miss by eye.",
  },
];

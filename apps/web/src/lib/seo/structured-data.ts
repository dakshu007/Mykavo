/**
 * Shared schema.org builders (spec §48 SEO acquisition).
 *
 * Two audiences read this markup and they want different things:
 *
 *  - Search engines use it for rich results (FAQ accordions, breadcrumb
 *    trails, product pricing in the SERP).
 *  - AI answer engines - Google AI Overviews, ChatGPT Search, Perplexity,
 *    Claude - use it to decide whether a page can be *cited* as the answer to
 *    a question. A page that states its answer in machine-readable form is far
 *    likelier to be quoted than one that buries it in prose.
 *
 * Rule that keeps this honest: NEVER emit a fact here that is not also visible
 * on the rendered page. Schema that disagrees with the page is spam, gets
 * rich results revoked, and teaches answer engines to distrust the domain.
 * Every builder below is fed from the same constants the page renders.
 */

import { founder, officialListings, site, socials } from "@/config/site";

/** Escape `<` so a JSON-LD payload can never break out of its script tag. */
export function jsonLdScript(payload: object): string {
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}

export const ORGANIZATION_ID = `${site.url}/#organization`;
export const WEBSITE_ID = `${site.url}/#website`;

/** The publisher node every other node points at, so the graph stays linked. */
export function organizationNode() {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: site.name,
    url: site.url,
    logo: { "@type": "ImageObject", url: `${site.url}/icon.png` },
    description: site.definition,
    slogan: site.tagline,
    // The founder's node is the author page's Person (same @id), so the
    // company, its founder and the posts he writes resolve to one graph.
    founder: {
      "@type": "Person",
      "@id": `${site.url}${founder.path}#person`,
      name: founder.name,
      url: `${site.url}${founder.path}`,
      sameAs: [...founder.sameAs],
    },
    // What MyKavo is an authority on, in the words people search with.
    knowsAbout: [
      "Website change monitoring",
      "Website regression monitoring",
      "Visual regression testing",
      "SEO change monitoring",
      "WordPress update monitoring",
      "Broken link monitoring",
      "Uptime and SSL monitoring",
      "AI blog writing",
      "SEO keyword research",
    ],
    // How to reach MyKavo, for answer engines asked "how do I contact MyKavo".
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: "support@mykavo.app",
      url: `${site.url}/contact`,
      availableLanguage: "English",
    },
    // sameAs ties this domain to the same brand entity elsewhere, which is
    // how knowledge panels and AI answer engines resolve "who is MyKavo".
    // MyKavo's own E-E-A-T Analyzer scores sites on having it.
    // Official social accounts plus the product listings MyKavo publishes.
    sameAs: [...socials.map((s) => s.href), ...officialListings],
  };
}

export function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: site.name,
    url: site.url,
    publisher: { "@id": ORGANIZATION_ID },
  } as const;
}

export interface FaqItem {
  q: string;
  a: string;
}

/**
 * FAQPage - the highest-leverage schema for AI answer engines, because each
 * question/answer pair is a self-contained citable unit. Only pass questions
 * whose answers are actually rendered on the page.
 */
export function faqPage(items: readonly FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

export interface Crumb {
  name: string;
  /** Path relative to the site root, e.g. "/guides/website-monitoring-checklist". */
  path: string;
}

/**
 * BreadcrumbList tells both crawlers and answer engines where a page sits in
 * the site's hierarchy, which is what turns a pile of pages into a structure
 * they can reason about. "Home" is prepended automatically.
 */
export function breadcrumbList(crumbs: readonly Crumb[]) {
  const all: Crumb[] = [{ name: "Home", path: "" }, ...crumbs];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: all.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${site.url}${crumb.path}`,
    })),
  };
}

export interface OfferInput {
  name: string;
  priceUsd: number;
  description: string;
}

/**
 * SoftwareApplication + Offers. This is what lets an answer engine respond to
 * "how much does MyKavo cost" with real numbers instead of guessing from prose.
 * Prices come from config/plans.ts - never hardcode them here (spec §37).
 */
export function softwareApplicationNode(params: {
  offers: readonly OfferInput[];
  featureList: string;
}) {
  return {
    "@type": "SoftwareApplication",
    "@id": `${site.url}/#software`,
    name: site.name,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Website Monitoring Tool",
    operatingSystem: "Web",
    description: site.description,
    url: site.url,
    publisher: { "@id": ORGANIZATION_ID },
    offers: params.offers.map((offer) => ({
      "@type": "Offer",
      name: offer.name,
      price: String(offer.priceUsd),
      priceCurrency: "USD",
      description: offer.description,
      availability: "https://schema.org/InStock",
      url: `${site.url}/pricing`,
      // Says the price is per month, so "$7" is never read as one-off.
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: String(offer.priceUsd),
        priceCurrency: "USD",
        unitText: "MONTH",
        billingDuration: "P1M",
      },
    })),
    featureList: params.featureList,
  };
}

/**
 * Everything MyKavo monitors, as one comma-separated string. Single source so
 * the homepage graph, the pricing page and llms.txt cannot drift apart - they
 * did drift once, when a week of shipped features never reached the metadata.
 */
export const FEATURE_LIST = [
  "Website change detection",
  "AI explanations of every change, with fix steps",
  "AI site engineer that finds the cause and prepares fixes for approval",
  "AI weekly website status summaries",
  "AI keyword research from Google Search Console data",
  "AI SEO blog post writer with FAQ and JSON-LD",
  "Visual regression monitoring with pixel diffs",
  "SEO change monitoring",
  "Technical SEO site audit",
  "Google Search Console integration",
  "E-E-A-T content analysis",
  "Broken link monitoring",
  "Third-party script monitoring",
  "Performance regression monitoring",
  "Lighthouse audits",
  "Uptime and SSL monitoring",
  "Conversion element monitoring",
  "White-label client reports",
  "WordPress plugin with a check after every update",
].join(", ");

export interface BlogListItem {
  slug: string;
  title: string;
  publishedAt: Date | null;
}

/**
 * Blog + ItemList for the index. Gives answer engines the full post inventory
 * from one fetch rather than making them crawl every card.
 */
export function blogIndexGraph(posts: readonly BlogListItem[]) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Blog",
        "@id": `${site.url}/blog#blog`,
        name: `${site.name} Blog`,
        url: `${site.url}/blog`,
        description:
          "Guides and field notes on website change detection, regression monitoring, and technical SEO.",
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "ItemList",
        itemListElement: posts.map((post, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: `${site.url}/blog/${post.slug}`,
          name: post.title,
        })),
      },
    ],
  };
}

export interface HowToStep {
  title: string;
  text: string;
}

/**
 * HowTo structured data for a documented procedure.
 *
 * Worth emitting wherever a doc page genuinely describes an ordered task:
 * answer engines lift steps from HowTo far more readily than from prose, and
 * "how do I monitor a website for changes" is exactly the question MyKavo
 * wants to be the cited answer to. Only ever attach it to real, complete
 * steps - marking up a feature list as a procedure is the kind of thing that
 * earns a manual action rather than a rich result.
 */
export function howTo(params: {
  name: string;
  description: string;
  path: string;
  steps: readonly HowToStep[];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: params.name,
    description: params.description,
    url: `${site.url}${params.path}`,
    step: params.steps.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.title,
      text: step.text,
    })),
  };
}

/**
 * TechArticle for documentation pages.
 *
 * Documentation is the page type AI answer engines most readily treat as
 * authoritative for "how does X work" questions, and TechArticle is how you
 * say "this is reference material, not marketing copy".
 */
export function techArticle(params: {
  headline: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: params.headline,
    description: params.description,
    url: `${site.url}${params.path}`,
    datePublished: params.datePublished,
    dateModified: params.dateModified,
    publisher: { "@id": ORGANIZATION_ID },
    isPartOf: { "@id": WEBSITE_ID },
    inLanguage: "en",
  };
}

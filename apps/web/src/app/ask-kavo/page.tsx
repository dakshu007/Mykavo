import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { AUDIT_CHECK_COUNT } from "@mykavo/seo-audit";
import { LandingNav } from "@/components/landing/nav";
import { LandingFooter } from "@/components/landing/footer";
import { AnswerCapsule } from "@/components/landing/answer-capsule";
import { ApproveGate } from "@/components/landing/kavo/approve-gate";
import { AskBox } from "@/components/landing/kavo/ask-box";
import { FixStory } from "@/components/landing/kavo/fix-story";
import { SparkField } from "@/components/landing/kavo/spark-field";
import { ToolDial } from "@/components/landing/kavo/tool-dial";
import { SeoPlanExample } from "@/components/landing/kavo/seo-plan-example";
import { XrayLens } from "@/components/landing/kavo/xray-lens";
import { TrackedLink } from "@/components/landing/tracked-link";
import { fontDisplay, fontSans } from "@/components/landing/style";
import { BrandTile, type BRANDS } from "@/components/ask/brand-logos";
import { LiteYouTube } from "@/components/video/lite-youtube";
import { TrackOnView } from "@/components/track-on-view";
import { withSocial } from "@/lib/social-metadata";
import { MORE_PROVIDERS, label } from "@/lib/ask/providers";
import { ASK_MODELS, creditsLine } from "@/lib/ask/limits";
import { getPlan, type PlanId } from "@/config/plans";
import { ANDROID_MIN_VERSION } from "@/config/android-app";
import { keywordAllowanceSummary } from "@/config/ai-keywords";
import { site } from "@/config/site";
import { ORGANIZATION_ID, breadcrumbList, faqPage, jsonLdScript, organizationNode } from "@/lib/seo/structured-data";

const PATH = "/ask-kavo";

export const metadata: Metadata = withSocial({
  title: "Ask Kavo: Your Website's AI Engineer, From Audit to a Safe Fix",
  description:
    "Ask Kavo reads your site audit, finds the cause across your code and hosting, proposes the fix as a pull request and ships it only after you approve and the checks pass. Then it watches the deploy, with one-click rollback. Free first audit.",
  keywords: [
    "AI website engineer",
    "fix site audit issues",
    "AI SEO fixes pull request",
    "AI technical SEO assistant",
    "fix noindex and broken links",
    "website audit to fix",
    "AI deploy rollback",
  ],
  alternates: { canonical: PATH },
  openGraph: {
    title: "Ask Kavo: from audit to a safely deployed fix, in one conversation",
    description:
      "Run the audit, connect your deployment, approve the fix. Kavo finds the cause, opens the pull request, waits for the checks and watches the production deploy.",
    url: PATH,
  },
});

/** The Ask Kavo film, as published on the MyKavo YouTube channel. */
const VIDEO = {
  id: "aoyGcno-w0E",
  title: "What if your website could tell you what's wrong and help you fix it automatically?",
  description:
    "Ask Kavo in 36 seconds: connect your website and tools, ask in simple English, review and approve the fix, and let Kavo check the live site.",
  uploadDate: "2026-12-17T04:17:45-08:00",
  duration: "PT36S",
};

/** The connections Kavo works with, and what it does with each. */
const CONNECTIONS: { id: keyof typeof BRANDS; does: string }[] = [
  { id: "github", does: "Reads and searches the code, opens fixes as pull requests" },
  { id: "gitlab", does: "Reads and searches the code, opens fixes as merge requests" },
  { id: "netlify", does: "Deploys and deploy previews, rollback" },
  { id: "vercel", does: "Deployments, domains and build errors, rollback" },
  { id: "render", does: "Services and deploys" },
  { id: "cloudflare", does: "DNS, SSL, redirects and caching" },
  { id: "wordpress", does: "Pages, posts, plugins and SEO settings" },
  { id: "shopify", does: "Theme code, pages, redirects and storefront status" },
  { id: "webflow", does: "Page SEO, publishing and unpublished changes" },
];

/** Connected the same way, read only: shown as a row of logos under the dial. */
const ALSO_READS = MORE_PROVIDERS.map((id) => ({ id, name: label(id) }));

const CHECKS: { title: string; desc: string }[] = [
  { title: "Your Site Audit", desc: `Every issue from MyKavo's ${AUDIT_CHECK_COUNT}-check crawl, most important first.` },
  { title: "SEO tags", desc: "Titles, meta descriptions, canonicals, headings and structured data." },
  { title: "Indexing", desc: "noindex, canonicals that point away, and pages Google cannot reach." },
  { title: "robots.txt", desc: "Which crawlers may visit, the rule that decides it, and the sitemap." },
  { title: "Redirects", desc: "Every hop, loops, long chains, www and https mix-ups." },
  { title: "Tracking", desc: "Analytics, tag manager and pixels: missing, doubled or wrong IDs." },
  { title: "Scripts", desc: "Third-party scripts on the page and the services behind them." },
  { title: "Broken links", desc: "Links to pages that are gone, and the pages that link to them." },
  { title: "Traffic drops", desc: "Search Console clicks lined up with the day things changed." },
  { title: "MyKavo changes", desc: "What MyKavo detected on your monitored pages, and why it matters." },
];

const SAFETY: { title: string; desc: string }[] = [
  {
    title: "Nothing merges until you approve",
    desc: "Kavo never pushes to your default branch and has no way to. Every code change is a pull or merge request on a new branch, and only you can merge it.",
  },
  {
    title: "The checks and the deploy preview must pass",
    desc: "Before proposing, Kavo checks the repository can deploy safely: previews on, CI present, the default branch green. Merge and deploy stays locked until the request is mergeable, every check passed and the preview is built.",
  },
  {
    title: "Kavo watches the production deploy",
    desc: "It asks once more, naming the production site, then follows the deploy as it builds to Live or Deploy failed. It only calls a fix done after auditing the live site.",
  },
  {
    title: "One-click rollback",
    desc: "If something looks wrong, Roll back puts the previous production deploy live again on Netlify and Vercel. It runs only when you confirm it.",
  },
];

/** Plans, models and AI credits, read from the same config the product enforces. */
const PLAN_ROWS: { id: PlanId; models: string; extra: string }[] = [
  { id: "free", models: "Kavo Swift", extra: "A free first audit with follow-up questions. Reads your connected services; fixes come as exact steps and code." },
  { id: "pro", models: "Kavo Swift, Kavo Pro and Kavo Max", extra: "Fixes as pull and merge requests, approved hosting actions, watched deploys and rollback." },
  { id: "agency", models: "Kavo Swift, Kavo Pro and Kavo Max", extra: "Everything in Pro, with the most credits for client sites." },
];

const quotaLine = (id: PlanId): string => creditsLine(id);

const FAQS = [
  {
    q: "What is Ask Kavo?",
    a: "Ask Kavo is the AI website engineer inside MyKavo. It audits pages live, reads your MyKavo Site Audit, detected changes and Search Console traffic, connects to your code, hosting and site builder, and proposes fixes. On Pro and Agency it opens them as pull requests that ship only after you approve them and the checks pass.",
  },
  {
    q: "Can it write blog posts too?",
    a: `Yes. The AI Blog Writer is part of the Site Engineer. Kavo suggests a post for a search your site can win, and once you approve it, MyKavo writes the full draft for you to edit. Nothing is published for you. Included: ${keywordAllowanceSummary()}.`,
  },
  {
    q: "What does the SEO Engineer do?",
    a: `It crawls your site with ${AUDIT_CHECK_COUNT} checks, gives it a health score and puts every issue in one list, ordered by how serious it is, how many pages it affects and, with Search Console connected, the Google clicks those pages get. Open an issue to see the pages and the fix, hand it to Kavo, then run the audit again to see what is gone. It is on every plan: Free covers ${getPlan("free").limits.siteAuditPages} pages per audit, Pro ${getPlan("pro").limits.siteAuditPages.toLocaleString("en-US")} and Agency ${getPlan("agency").limits.siteAuditPages.toLocaleString("en-US")}.`,
  },
  {
    q: "Can Kavo break my website?",
    a: "Kavo cannot change your site on its own. It never pushes to your default branch: every code change is a pull or merge request you approve. Merge and deploy stays locked until the request is mergeable, every check passed and the deploy preview is built, and it asks once more before production. If a deploy goes wrong, Roll back puts the previous production deploy live again on Netlify and Vercel.",
  },
  {
    q: "Does Kavo change WordPress, Shopify or Webflow content for me?",
    a: "No. For titles, meta descriptions, redirects, plugins, theme code and page SEO on those platforms, Kavo reads what is there and gives you the exact steps: the admin screen, the setting and the value, with code where it helps.",
  },
  {
    q: "Which services can I connect?",
    a: `Hosting: Netlify, Vercel, Render, AWS, DigitalOcean, Railway, Fly.io, Heroku, Kinsta, WP Engine, Linode, Vultr, Hetzner, Google Cloud with Firebase, Azure, Hostinger and OVHcloud. DNS and CDN: Cloudflare with Pages and Workers, Bunny.net, Fastly, GoDaddy, NS1, DNS Made Easy, KeyCDN, Gcore and Akamai. Code and builds: GitHub with GitHub Actions and GitHub Pages, GitLab with its CI/CD pipelines, CircleCI, Azure DevOps, Jenkins, TeamCity, Octopus Deploy, Argo CD, Harness and AWS CodeDeploy. Sites and stores: WordPress, WooCommerce, Shopify, Webflow, Wix, Squarespace, BigCommerce, Ghost, HubSpot, Contentful, Sanity, Storyblok, Prismic, Contentstack, Builder.io, Strapi, Drupal, Magento and Duda. Google Search Console connects too. You only connect what you use, and each one has a short guide for making a key with the least access it needs.`,
  },
  {
    q: "Can I send Kavo a screenshot?",
    a: "Yes, on every plan. Add, paste or drop up to 3 pictures with a question, such as an error message, a Search Console screen or a page that looks wrong. Kavo reads the picture and, when it shows a public page, checks the live page too. Pictures are kept in your own browser. To answer, each one is sent to our AI provider, Anthropic; MyKavo does not save it on its servers.",
  },
  {
    q: "Where are my conversations stored?",
    a: "On your device, in your browser. The server keeps a working copy of a conversation for 24 hours so a long answer can finish and resume, and after that it is gone from the server.",
  },
  {
    q: "How are my connected accounts protected?",
    a: "Access tokens for the services you connect are encrypted before they are stored, with the same AES-256-GCM encryption MyKavo uses for Search Console. You can disconnect a service at any time.",
  },
  {
    q: "Which plan do I need?",
    a: `Free includes Kavo Swift and a free first audit with follow-up questions (${quotaLine("free")}). Pro (${quotaLine("pro")}) and Agency (${quotaLine("agency")}) add Kavo Pro, Kavo Max and fixes as pull requests with watched deploys and rollback.`,
  },
  {
    q: "What are Kavo Swift, Kavo Pro and Kavo Max?",
    a: "They are the three AI models you can pick in the chat. Kavo Swift is the quickest and uses the fewest credits. Kavo Pro is fast and sharp for everyday questions. Kavo Max thinks the deepest and uses the most credits. They run on Claude Haiku 5.5, Claude Sonnet 5.6 and Claude Opus 5.6 by Anthropic.",
  },
  {
    q: "How do AI credits work?",
    a: "Each answer uses credits for the AI work it really did. A quick Kavo Swift answer usually takes less than 1 credit; a deep Kavo Max investigation can take 10 or more. Stop Kavo early and you only use what ran up to then. Every answer shows what it used, and paid credits start again on the 1st of each month.",
  },
  {
    q: "Is Ask Kavo finished?",
    a: "Ask Kavo is in Beta. It works today and we improve it every week, so some answers and limits may change. Every finding comes with the evidence Kavo saw, and nothing ships without your approval.",
  },
  {
    q: "Does Kavo log in to my website?",
    a: "No. Kavo checks public pages only, through the same protected fetcher MyKavo's scanners use, and reaches your code and hosting only through the connections you add.",
  },
];

function offers() {
  return (["free", "pro", "agency"] as const).map((id) => {
    const plan = getPlan(id);
    return {
      "@type": "Offer",
      name: plan.name,
      price: String(plan.priceMonthlyUsd),
      priceCurrency: "USD",
      url: `${site.url}/pricing`,
    };
  });
}

const appJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    organizationNode(),
    {
      "@type": "SoftwareApplication",
      "@id": `${site.url}${PATH}#app`,
      name: "Ask Kavo",
      alternateName: "Ask Kavo by MyKavo",
      applicationCategory: "DeveloperApplication",
      applicationSubCategory: "AI website engineer",
      operatingSystem: "Web",
      url: `${site.url}${PATH}`,
      description: metadata.description,
      featureList: [
        "SEO Engineer: a whole-site audit as a ranked fix list, with what changed since the last one",
        "Reads the MyKavo Site Audit and works through issues most important first",
        "Live page audits: SEO tags, indexing, robots.txt, redirects, tracking, scripts and links",
        "Search Console traffic drop analysis against detected changes",
        `Connects to GitHub, GitLab, Netlify, Vercel, Render, Cloudflare, WordPress, Shopify, Webflow, ${ALSO_READS.map((s) => s.name).join(", ")}`,
        "Fixes proposed as pull or merge requests that merge only after approval and passing checks",
        "Watches the production deploy, with one-click rollback on Netlify and Vercel",
      ].join(", "),
      isAccessibleForFree: true,
      publisher: { "@id": ORGANIZATION_ID },
      offers: offers(),
    },
    {
      "@type": "VideoObject",
      name: VIDEO.title,
      description: VIDEO.description,
      thumbnailUrl: `https://i.ytimg.com/vi/${VIDEO.id}/maxresdefault.jpg`,
      uploadDate: VIDEO.uploadDate,
      duration: VIDEO.duration,
      embedUrl: `https://www.youtube-nocookie.com/embed/${VIDEO.id}`,
      publisher: { "@id": ORGANIZATION_ID },
    },
  ],
};

function Heading({ title, body, onDark = false, className = "" }: { title: React.ReactNode; body?: string; onDark?: boolean; className?: string }) {
  return (
    <div className={`max-w-3xl ${className}`}>
      <h2 className={`${fontDisplay} text-balance text-[38px] leading-[1.03] sm:text-[60px] ${onDark ? "text-[#E9EBDF]" : "text-[#151515]"}`}>{title}</h2>
      {body ? <p className={`mt-5 max-w-2xl text-[16px] leading-7 sm:text-[17px] ${onDark ? "text-[#B5B6AA]" : "text-[#5B5B52]"}`}>{body}</p> : null}
    </div>
  );
}

const wrap = "mx-auto max-w-6xl px-4 sm:px-6 lg:px-8";

export default function AskKavoLandingPage() {
  return (
    <div className={`${fontSans} min-h-svh overflow-x-clip bg-[#FBFAF3] text-[#151515] antialiased`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(appJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(faqPage(FAQS)) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbList([{ name: "Ask Kavo", path: PATH }])) }}
      />
      <TrackOnView event="ask_kavo_landing_viewed" />
      <LandingNav />

      <main>
        {/* The box is the hero: type here and Kavo takes over */}
        <section className="relative flex min-h-svh items-center justify-center overflow-hidden bg-[#FFD400] px-4 pb-20 pt-32 sm:px-6">
          <SparkField />
          <div data-spark-core className="relative w-full max-w-[720px] text-center">
            <h1 className={`${fontDisplay} text-balance text-[46px] leading-[0.98] tracking-[-0.035em] sm:text-[78px]`}>
              Your website&apos;s AI engineer.
            </h1>
            <p className="mx-auto mt-5 max-w-[540px] text-[17px] leading-7 sm:text-[19px] sm:leading-8">
              Tell Kavo your website. It finds what is broken, shows you the proof and writes the fix.
            </p>
            <div className="mt-8">
              <AskBox placement="hero" />
            </div>
          </div>
        </section>

        {/* From a sentence to a fix */}
        <section id="how-it-works" className="scroll-mt-24 bg-[#151515]">
          <div className={`${wrap} py-24 lg:py-36`}>
            <Heading onDark title={<>Most tools stop at the report. <span className="text-[#FFD400]">Kavo finishes the job.</span></>} />
            <div className="mt-14 lg:mt-20">
              <FixStory />
            </div>
          </div>
        </section>

        {/* The film */}
        <section aria-labelledby="film-title" className={`${wrap} py-24 lg:py-36`}>
          <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <h2 id="film-title" className={`${fontDisplay} text-[38px] leading-[1.03] sm:text-[60px]`}>
              See it in 36 seconds.
            </h2>
            <a
              href={`https://www.youtube.com/watch?v=${VIDEO.id}`}
              target="_blank"
              rel="noopener"
              className="text-[15px] font-semibold underline decoration-[#FFD400] decoration-[3px] underline-offset-4 hover:decoration-[#151515]"
            >
              Watch on YouTube
            </a>
          </div>
          <div className="relative aspect-video overflow-hidden rounded-[28px] bg-[#151515]">
            <LiteYouTube
              id={VIDEO.id}
              title={VIDEO.title}
              thumbnail={`https://i.ytimg.com/vi/${VIDEO.id}/maxresdefault.jpg`}
              fallbackThumbnail={`https://i.ytimg.com/vi/${VIDEO.id}/hqdefault.jpg`}
              placement="ask_kavo_landing"
            />
          </div>
        </section>

        {/* What it sees */}
        <section className="bg-[#F3F1E6]">
          <div className={`${wrap} py-24 lg:py-36`}>
            <Heading
              title="Your page looks fine. Look closer."
              body="Kavo sees what Google and your scripts see. Move the lens over this bakery's page."
            />
            <div className="mt-12 lg:mt-16">
              <XrayLens />
            </div>
            <dl className="mt-16 grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:mt-24 lg:grid-cols-3">
              {CHECKS.map((c) => (
                <div key={c.title}>
                  <dt className={`${fontDisplay} text-[18px]`}>{c.title}</dt>
                  <dd className="mt-1 text-[14.5px] leading-6 text-[#5B5B52]">{c.desc}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* The SEO Engineer */}
        <section id="seo-engineer" className={`${wrap} scroll-mt-24 pt-24 lg:pt-36`}>
          <Heading
            title="An SEO engineer with a plan."
            body={`One click audits the whole site with ${AUDIT_CHECK_COUNT} checks. You get one list in the order to fix it, led by the pages people find on Google when Search Console is connected. Hand any line to Kavo, then check again and see what is gone.`}
          />
          <div className="mt-14 lg:mt-20">
            <SeoPlanExample />
          </div>
        </section>

        {/* Connections */}
        <section id="connections" className={`${wrap} scroll-mt-24 py-24 lg:py-36`}>
          <Heading
            title="Plugged into the tools you already use."
            body="The cause is often somewhere else: a build, a DNS record, a plugin. Connect your services and Kavo looks there too. Tokens are stored encrypted, and you can disconnect at any time."
          />
          <div className="mt-14 lg:mt-20">
            <ToolDial tools={CONNECTIONS} />
          </div>
          <div className="mt-14 border-t border-[#151515]/12 pt-8 lg:mt-20">
            <h3 className={`${fontDisplay} text-[21px] leading-7`}>And {ALSO_READS.length} more, read only.</h3>
            <p className="mt-2 max-w-2xl text-[15.5px] leading-7 text-[#5B5B52]">
              Kavo looks for the cause in these too, and never changes anything in them. It never asks for your orders,
              customers or contacts.
            </p>
            <ul className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
              {ALSO_READS.map((s) => (
                <li key={s.id} className="flex items-center gap-3 text-[15px] font-medium">
                  <BrandTile provider={s.id} size={38} />
                  {s.name}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Safety */}
        <section className="bg-[#FFD400]">
          <div className={`${wrap} py-24 lg:py-36`}>
            <Heading title="Nothing ships without you." />
            <div className="mt-12 lg:mt-16">
              <ApproveGate />
            </div>
            <dl className="mt-14 grid gap-x-12 gap-y-9 sm:grid-cols-2">
              {SAFETY.map((r) => (
                <div key={r.title}>
                  <dt className={`${fontDisplay} text-[21px] leading-7`}>{r.title}</dt>
                  <dd className="mt-2 text-[15.5px] leading-7">{r.desc}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-12 max-w-3xl border-t-2 border-[#151515] pt-5 text-[14.5px] leading-6">
              WordPress, Shopify and Webflow content is never changed for you: Kavo gives you the exact screen, setting
              and value instead. If a repository cannot deploy safely, Kavo explains why and does not propose the change.
            </p>
          </div>
        </section>

        <AnswerCapsule
          className={`${wrap} max-w-4xl pt-24 lg:pt-36`}
          question="What is Ask Kavo?"
          answer="Ask Kavo is MyKavo's AI website engineer. It reads your Site Audit, your detected changes and your Search Console traffic, checks the live site, and finds the cause across your code, hosting and site builder. On Pro and Agency it proposes the fix as a pull request that merges only after you approve it and the checks and deploy preview pass, then watches the production deploy with one-click rollback."
          facts={[
            { label: "Status", value: "Beta, available on every plan" },
            { label: "Free plan", value: `Kavo Swift, ${quotaLine("free")}` },
            { label: "Fixes as pull requests", value: "Pro and Agency" },
            { label: "Conversations", value: "Kept on your device" },
          ]}
        />

        {/* Plans */}
        <section className={`${wrap} py-24 lg:py-36`}>
          <Heading
            title="Start free. Go deeper when you need it."
            body={`Every plan gets Ask Kavo. Models: ${ASK_MODELS.map((m) => `${m.name} (${m.blurb.toLowerCase()})`).join(", ")}.`}
          />
          <ul className="mt-12 grid gap-px overflow-hidden rounded-[28px] border-2 border-[#151515] bg-[#151515]/15 md:grid-cols-3">
            {PLAN_ROWS.map((row) => {
              const plan = getPlan(row.id);
              return (
                <li key={row.id} className={`flex flex-col p-6 sm:p-7 ${row.id === "pro" ? "bg-[#FFD400]" : "bg-white"}`}>
                  <h3 className="font-sans text-[17px] font-semibold">{plan.name}</h3>
                  <p className={`${fontDisplay} mt-2 text-[44px] leading-none`}>
                    ${plan.priceMonthlyUsd}
                    <span className="ml-1 text-[15px] font-normal tracking-normal">/month</span>
                  </p>
                  <p className="mt-6 text-[15px] font-semibold leading-6">{quotaLine(row.id)}</p>
                  <p className="text-[15px] leading-6">{row.models}</p>
                  <p className="mt-4 text-[14.5px] leading-6 text-[#3D3D36]">{row.extra}</p>
                </li>
              );
            })}
          </ul>
          <p className="mt-6 text-[14.5px] leading-6 text-[#5B5B52]">
            Ask Kavo is in Beta, so allowances may change. Plans also include MyKavo monitoring.{" "}
            <TrackedLink href="/pricing" event="cta_clicked" eventProps={{ cta: "ask_kavo_pricing" }} className={inlineLink}>
              Compare plans
            </TrackedLink>
          </p>
        </section>

        {/* FAQ */}
        <section className={`${wrap} grid gap-10 pb-24 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-16 lg:pb-36`}>
          <div>
            <h2 className={`${fontDisplay} text-[38px] leading-[1.03] sm:text-[60px]`}>Good questions.</h2>
            <p className="mt-5 text-[15px] leading-7 text-[#5B5B52]">
              Want alerts on your phone too?{" "}
              <Link href="/android-app" prefetch={false} className={inlineLink}>
                Request the Android app
              </Link>
              , for Android {ANDROID_MIN_VERSION} and up.
            </p>
          </div>
          <div className="divide-y divide-[#151515]/15 border-y border-[#151515]/15">
            {FAQS.map((f) => (
              <details key={f.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[18px] font-semibold leading-7 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#151515] [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <Plus className="size-5 shrink-0 transition-transform group-open:rotate-45 motion-reduce:transition-none" aria-hidden />
                </summary>
                <p className="mt-2.5 max-w-2xl text-[15.5px] leading-7 text-[#3D3D36]">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Ask, again */}
        <section className="relative flex items-center justify-center overflow-hidden bg-[#FFD400] px-4 py-32 sm:px-6 lg:min-h-[760px]">
          <SparkField />
          <div data-spark-core className="relative w-full max-w-[720px] text-center">
            <h2 className={`${fontDisplay} text-balance text-[42px] leading-[1] tracking-[-0.03em] sm:text-[68px]`}>
              So, what is broken?
            </h2>
            <div className="mt-8">
              <AskBox placement="final" />
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}

const inlineLink =
  "font-semibold text-[#151515] underline decoration-[#FFD400] decoration-[3px] underline-offset-4 hover:decoration-[#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]";

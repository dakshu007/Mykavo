import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  BarChart3,
  Bot,
  ClipboardCheck,
  Code2,
  Download,
  Eye,
  FileSearch,
  GitPullRequest,
  Globe,
  Link2Off,
  ListChecks,
  Lock,
  MonitorSmartphone,
  Moon,
  Quote,
  Radar,
  RotateCcw,
  Route,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Tags,
  Volume2,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { AUDIT_CHECK_COUNT } from "@mykavo/seo-audit";
import { LandingNav } from "@/components/landing/nav";
import { LandingFooter } from "@/components/landing/footer";
import { AnswerCapsule } from "@/components/landing/answer-capsule";
import { AskKavoPreview } from "@/components/landing/ask-kavo-preview";
import { TrackedLink } from "@/components/landing/tracked-link";
import { eyebrow, eyebrowOnDark, fontDisplay, fontSans } from "@/components/landing/style";
import { BRANDS, BrandTile } from "@/components/ask/brand-logos";
import { LogoTile } from "@/components/brand/logo";
import { LiteYouTube } from "@/components/video/lite-youtube";
import { TrackOnView } from "@/components/track-on-view";
import { withSocial } from "@/lib/social-metadata";
import { ASK_MODELS, askQuotaFor } from "@/lib/ask/limits";
import { getPlan, type PlanId } from "@/config/plans";
import { ANDROID_MIN_VERSION } from "@/config/android-app";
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

/** What makes the workspace itself pleasant to use every day. */
const DAILY: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: Radar, title: "Your sites, the moment you open it", desc: "See which monitored sites need a look and what changed, then press Find the cause." },
  { icon: ListChecks, title: "A fix board", desc: "Every fix from every conversation in one list, by site. Tick them off, then have Kavo check them on the live site." },
  { icon: Zap, title: "Playbooks", desc: "Ready-made jobs for audits, traffic drops, launches, better titles and client emails. No prompt writing." },
  { icon: Quote, title: "Highlight and ask", desc: "Select any words in an answer to ask about exactly that part, or have it explained simply." },
  { icon: Volume2, title: "Speak and listen", desc: "Ask with your voice where your browser supports it, and have answers read aloud." },
  { icon: Moon, title: "Your way", desc: "Simple, balanced or technical answers, and a night look for late fixes." },
];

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

const CHECKS: { icon: LucideIcon; title: string; desc: string }[] = [
  { icon: ClipboardCheck, title: "Your Site Audit", desc: `Every issue from MyKavo's ${AUDIT_CHECK_COUNT}-check crawl, most important first.` },
  { icon: Tags, title: "SEO tags", desc: "Titles, meta descriptions, canonicals, headings and structured data." },
  { icon: Eye, title: "Indexing", desc: "noindex, canonicals that point away, and pages Google cannot reach." },
  { icon: ScrollText, title: "robots.txt", desc: "Which crawlers may visit, the rule that decides it, and the sitemap." },
  { icon: Route, title: "Redirects", desc: "Every hop, loops, long chains, www and https mix-ups." },
  { icon: BarChart3, title: "Tracking", desc: "Analytics, tag manager and pixels: missing, doubled or wrong IDs." },
  { icon: Code2, title: "Scripts", desc: "Third-party scripts on the page and the services behind them." },
  { icon: Link2Off, title: "Broken links", desc: "Links to pages that are gone, and the pages that link to them." },
  { icon: Radar, title: "Traffic drops", desc: "Search Console clicks lined up with the day things changed." },
  { icon: FileSearch, title: "MyKavo changes", desc: "What MyKavo detected on your monitored pages, and why it matters." },
];

const SAFETY: { icon: LucideIcon; title: string; desc: string }[] = [
  {
    icon: Lock,
    title: "Nothing merges until you approve",
    desc: "Kavo never pushes to your default branch and has no way to. Every code change is a pull or merge request on a new branch, and only you can merge it.",
  },
  {
    icon: ShieldCheck,
    title: "The checks and the deploy preview must pass",
    desc: "Before proposing, Kavo checks the repository can deploy safely: previews on, CI present, the default branch green. Merge and deploy stays locked until the request is mergeable, every check passed and the preview is built.",
  },
  {
    icon: Eye,
    title: "Kavo watches the production deploy",
    desc: "It asks once more, naming the production site, then follows the deploy as it builds to Live or Deploy failed. It only calls a fix done after auditing the live site.",
  },
  {
    icon: RotateCcw,
    title: "One-click rollback",
    desc: "If something looks wrong, Roll back puts the previous production deploy live again on Netlify and Vercel. It runs only when you confirm it.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Add your site",
    desc: "Add your website to MyKavo. It finds your key pages, saves an approved baseline and starts watching them for changes.",
    detail: "Free plan included. No card.",
  },
  {
    n: "02",
    title: "Run the audit",
    desc: `Site Audit crawls the site and runs ${AUDIT_CHECK_COUNT} technical SEO checks. On the report, press Fix these with Ask Kavo and Kavo reads the whole audit.`,
    detail: "Kavo can also audit any page live, without one.",
  },
  {
    n: "03",
    title: "Connect your deployment",
    desc: "Connect your code (GitHub or GitLab) and your host (Netlify, Vercel or Render), or your site builder. Kavo diagnoses across all of them, not just the HTML.",
    detail: "Tokens are stored encrypted. Disconnect any time.",
  },
  {
    n: "04",
    title: "Approve the fix and it ships safely",
    desc: "Kavo proposes the fix as a pull request. You review it and the deploy preview, then merge from the card. Kavo watches it go live and keeps rollback ready.",
    detail: "Fixes as pull requests: Pro and Agency.",
  },
];

/** Plans, models and question allowances, read from the same config the product enforces. */
const PLAN_ROWS: { id: PlanId; models: string; extra: string }[] = [
  { id: "free", models: "Haiku 5.5", extra: "A free first audit with follow-up questions. Reads your connected services; fixes come as exact steps and code." },
  { id: "starter", models: "Haiku 5.5 and Sonnet 5.5", extra: "A daily allowance for every site you run. Reads your connected services; fixes come as exact steps and code." },
  { id: "pro", models: "Haiku 5.5, Sonnet 5.5 and Opus 5.5", extra: "Fixes as pull and merge requests, approved hosting actions, watched deploys and rollback." },
  { id: "agency", models: "Haiku 5.5, Sonnet 5.5 and Opus 5.5", extra: "Everything in Pro, with the largest daily allowance for client sites." },
];

function quotaLine(id: PlanId): string {
  const q = askQuotaFor(id);
  return q.kind === "lifetime" ? `${q.questions} questions to start` : `${q.questions} questions a day`;
}

const FAQS = [
  {
    q: "What is Ask Kavo?",
    a: "Ask Kavo is the AI website engineer inside MyKavo. It audits pages live, reads your MyKavo Site Audit, detected changes and Search Console traffic, connects to your code, hosting and site builder, and proposes fixes. On Pro and Agency it opens them as pull requests that ship only after you approve them and the checks pass.",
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
    q: "Where are my conversations stored?",
    a: "On your device, in your browser. The server keeps a working copy of a conversation for 24 hours so a long answer can finish and resume, and after that it is gone from the server.",
  },
  {
    q: "How are my connected accounts protected?",
    a: "Access tokens for the services you connect are encrypted before they are stored, with the same AES-256-GCM encryption MyKavo uses for Search Console. You can disconnect a service at any time.",
  },
  {
    q: "Which plan do I need?",
    a: `Free includes Haiku 5.5 and a free first audit with follow-up questions (${quotaLine("free")}). Starter adds Sonnet 5.5 (${quotaLine("starter")}). Pro (${quotaLine("pro")}) and Agency (${quotaLine("agency")}) add Opus 5.5 and fixes as pull requests with watched deploys and rollback.`,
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
  return (["free", "starter", "pro", "agency"] as const).map((id) => {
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
        "Reads the MyKavo Site Audit and works through issues most important first",
        "Live page audits: SEO tags, indexing, robots.txt, redirects, tracking, scripts and links",
        "Search Console traffic drop analysis against detected changes",
        "Connects to GitHub, GitLab, Netlify, Vercel, Render, Cloudflare, WordPress, Shopify and Webflow",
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

/** The primary and secondary calls to action, used in the hero and at the end. */
function Ctas({ placement, onDark = false }: { placement: string; onDark?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
      <TrackedLink
        href="/ask"
        event="cta_clicked"
        eventProps={{ cta: "ask_kavo_start", placement }}
        className={`inline-flex w-full items-center justify-center gap-2 rounded-full border-2 border-[#151515] bg-[#FFD400] px-6 py-3 text-[15px] font-semibold text-[#151515] transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:hover:translate-y-0 sm:w-auto ${
          onDark ? "shadow-[4px_4px_0_#E9EBDF] focus-visible:outline-[#FFD400]" : "shadow-[4px_4px_0_#151515] focus-visible:outline-[#151515]"
        }`}
      >
        Start free
        <ArrowRight className="size-4" aria-hidden />
      </TrackedLink>
      <TrackedLink
        href="/signup"
        event="cta_clicked"
        eventProps={{ cta: "ask_kavo_signup", placement }}
        className={`inline-flex w-full items-center justify-center gap-2 rounded-full border-2 px-6 py-3 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto ${
          onDark
            ? "border-[#E9EBDF]/30 text-[#E9EBDF] hover:border-[#FFD400] focus-visible:outline-[#FFD400]"
            : "border-[#151515] bg-white text-[#151515] hover:bg-[#FFF3B0] focus-visible:outline-[#151515]"
        }`}
      >
        Create your free account
      </TrackedLink>
    </div>
  );
}

function SectionHeading({
  kicker,
  title,
  sub,
  body,
  onDark = false,
  center = false,
}: {
  kicker: string;
  title: string;
  sub?: string;
  body?: string;
  onDark?: boolean;
  center?: boolean;
}) {
  return (
    <div className={center ? "mx-auto max-w-3xl text-center" : "max-w-2xl"}>
      <p className={`${onDark ? eyebrowOnDark : eyebrow} mb-4`}>{`// ${kicker} //`}</p>
      <h2 className={`${fontDisplay} text-[34px] leading-[1.06] sm:text-5xl ${onDark ? "text-[#E9EBDF]" : "text-[#151515]"}`}>
        {title}
        {sub ? (
          <>
            <br />
            <span className={onDark ? "text-[#FFD400]" : "text-[#6B6B60]"}>{sub}</span>
          </>
        ) : null}
      </h2>
      {body ? (
        <p className={`mt-5 text-[15px] leading-7 ${onDark ? "text-[#9C9E93]" : "text-[#6B6B60]"}`}>{body}</p>
      ) : null}
    </div>
  );
}

export default function AskKavoLandingPage() {
  const free = getPlan("free");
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
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-24 h-[520px] w-[900px] max-w-[140vw] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,212,0,0.22),transparent)]"
          />
          <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-28 sm:px-5 sm:pt-36 lg:px-8 lg:pb-24">
            <div className="mx-auto max-w-3xl text-center">
              <div className="mx-auto mb-6 inline-flex items-center gap-2.5 rounded-full border border-[#151515]/15 bg-white py-1.5 pl-1.5 pr-3.5 text-[12.5px] font-medium text-[#3D3D36]">
                <LogoTile size={22} className="rounded-md" />
                Ask Kavo
                <span className="rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#151515]">
                  Beta
                </span>
              </div>
              <h1 className={`${fontDisplay} text-[40px] leading-[1.04] sm:text-6xl lg:text-7xl`}>
                Your website&apos;s
                <br />
                <span className="relative inline-block whitespace-nowrap">
                  <span
                    aria-hidden
                    className="absolute inset-x-[-8px] bottom-[6%] top-[14%] -rotate-1 rounded-md bg-[#FFD400]"
                  />
                  <span className="relative">AI engineer.</span>
                </span>
              </h1>
              <p className="mx-auto mt-6 max-w-2xl text-[16px] leading-7 text-[#3D3D36] sm:text-[18px] sm:leading-8">
                From audit to a safely deployed fix, in one conversation. Kavo reads your site audit, finds the cause
                across your code and hosting, and writes the fix. On Pro and Agency it opens it as a pull request
                that ships only after you approve it and the checks pass, then watches it go live.
              </p>
              <div className="mt-9">
                <Ctas placement="hero" />
              </div>
              <p className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#6B6B60]">
                <span>Free first audit</span>
                <span aria-hidden>·</span>
                <span>No card</span>
                <span aria-hidden>·</span>
                <span>Nothing ships without you</span>
              </p>
            </div>

            <div className="mx-auto mt-14 max-w-5xl sm:mt-16">
              <AskKavoPreview />
            </div>
          </div>
        </section>

        {/* The film */}
        <section aria-labelledby="film-title" className="mx-auto max-w-5xl px-4 pb-16 sm:px-5 lg:px-8 lg:pb-24">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <h2 id="film-title" className={`${fontDisplay} text-[28px] leading-[1.1] sm:text-4xl`}>
              See Ask Kavo in 36 seconds.
            </h2>
            <a
              href={`https://www.youtube.com/watch?v=${VIDEO.id}`}
              target="_blank"
              rel="noopener"
              className="text-[13.5px] font-semibold underline decoration-[#FFD400] decoration-2 underline-offset-4 hover:decoration-[#151515]"
            >
              Watch on YouTube
            </a>
          </div>
          <div className="relative aspect-video overflow-hidden rounded-2xl border-2 border-[#151515] bg-[#151515] shadow-[8px_8px_0_#FFD400]">
            <LiteYouTube
              id={VIDEO.id}
              title={VIDEO.title}
              thumbnail={`https://i.ytimg.com/vi/${VIDEO.id}/maxresdefault.jpg`}
              fallbackThumbnail={`https://i.ytimg.com/vi/${VIDEO.id}/hqdefault.jpg`}
              placement="ask_kavo_landing"
            />
          </div>
        </section>

        <AnswerCapsule
          className="mx-auto max-w-4xl px-4 pb-4 sm:px-5 lg:px-8"
          question="What is Ask Kavo?"
          answer="Ask Kavo is MyKavo's AI website engineer. It reads your Site Audit, your detected changes and your Search Console traffic, checks the live site, and finds the cause across your code, hosting and site builder. On Pro and Agency it proposes the fix as a pull request that merges only after you approve it and the checks and deploy preview pass, then watches the production deploy with one-click rollback."
          facts={[
            { label: "Status", value: "Beta, available on every plan" },
            { label: "Free plan", value: `Haiku 5.5, ${quotaLine("free")}` },
            { label: "Fixes as pull requests", value: "Pro and Agency" },
            { label: "Conversations", value: "Kept on your device" },
          ]}
        />

        {/* What is different */}
        <section className="mt-16 bg-[#151515] lg:mt-24">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-5 lg:px-8 lg:py-28">
            <SectionHeading
              onDark
              kicker="the whole job"
              title="Most tools stop at the report."
              sub="Kavo finishes the job."
              body="An audit tool gives you a list. A chat assistant gives you advice. Kavo does the part in between and the part after: it reads the audit, proves each issue on the live site, finds the line of code or the setting behind it, opens the fix, and stays with it until production is healthy."
            />
            <ol className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { t: "Audit", d: "Your Site Audit, changes and live checks" },
                { t: "Diagnose", d: "Across your code, host, DNS and CMS" },
                { t: "Fix", d: "A pull request with exact edits" },
                { t: "Ship safely", d: "Your approval, green checks, a built preview" },
                { t: "Watch", d: "Production deploy, then rollback if needed" },
              ].map((s, i) => (
                <li key={s.t} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <span className="font-mono text-[10px] font-semibold text-[#9C9E93]">0{i + 1}</span>
                  <p className="mt-1 text-[17px] font-semibold text-[#E9EBDF]">{s.t}</p>
                  <p className="mt-1 text-[13px] leading-5 text-[#9C9E93]">{s.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-5 lg:px-8 lg:py-28">
          <SectionHeading
            kicker="how it works"
            title="Add your site. Run the audit."
            sub="Connect, approve, done."
            body="Four steps from a list of issues to fixes running in production, with you in control of the one that matters."
          />
          <ol className="mt-14 grid gap-4 md:grid-cols-2">
            {STEPS.map((s) => (
              <li
                key={s.n}
                className="group rounded-2xl border border-black/10 bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-[#151515] hover:shadow-[5px_5px_0_#151515] motion-reduce:hover:translate-y-0 sm:p-7"
              >
                <span className="inline-flex size-11 items-center justify-center rounded-xl border border-[#151515] bg-[#FFD400] font-mono text-[14px] font-bold shadow-[2px_2px_0_#151515]">
                  {s.n}
                </span>
                <h3 className="mt-5 text-[19px] font-semibold">{s.title}</h3>
                <p className="mt-2 text-[14.5px] leading-6 text-[#3D3D36]">{s.desc}</p>
                <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[#6B6B60]">{s.detail}</p>
              </li>
            ))}
          </ol>

          {/* The safety rules, in full */}
          <div className="mt-6 rounded-2xl border-2 border-[#151515] bg-white p-6 shadow-[6px_6px_0_#FFD400] sm:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 className={`${fontDisplay} text-2xl sm:text-[28px]`}>The safety rules</h3>
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#6B6B60]">Built in, not optional</p>
            </div>
            <p className="mt-2 max-w-2xl text-[14.5px] leading-6 text-[#3D3D36]">
              A deploy that goes wrong is the worst thing that can happen to your site, so Kavo is built around four
              rules it cannot skip.
            </p>
            <ul className="mt-6 grid gap-5 sm:grid-cols-2">
              {SAFETY.map((r) => (
                <li key={r.title} className="flex gap-4">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#151515]">
                    <r.icon className="size-5 text-[#FFD400]" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15.5px] font-semibold">{r.title}</p>
                    <p className="mt-1 text-[13.5px] leading-6 text-[#3D3D36]">{r.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-6 border-t border-black/10 pt-4 text-[13px] leading-6 text-[#6B6B60]">
              Changes to WordPress, Shopify and Webflow content are never applied for you: Kavo gives you the exact
              screen, setting and value instead. If a repository is blocked from deploying safely, Kavo explains why
              and does not propose the change.
            </p>
          </div>
        </section>

        {/* Connections */}
        <section className="border-y border-black/10 bg-[#F3F1E6]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-5 lg:px-8 lg:py-28">
            <SectionHeading
              center
              kicker="what it connects to"
              title="Diagnoses across your whole stack."
              body="Connect the services your site runs on. Kavo reads them to find the real cause, whether it sits in the code, the build, the DNS or the CMS."
            />
            <ul className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {CONNECTIONS.map((c) => (
                <li key={c.id} className="flex items-center gap-4 rounded-2xl border border-black/10 bg-white p-4">
                  <BrandTile provider={c.id} size={44} />
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold">{BRANDS[c.id]?.name}</p>
                    <p className="text-[13px] leading-5 text-[#6B6B60]">{c.does}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-center text-[13px] text-[#6B6B60]">
              Plus everything MyKavo already knows: your monitored pages, detected changes, Site Audit and Search
              Console.
            </p>
          </div>
        </section>

        {/* What it checks */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-5 lg:px-8 lg:py-28">
          <SectionHeading
            kicker="what it can check"
            title="Looks before it answers."
            sub="Quotes the evidence."
            body="Kavo runs real checks on the live site and reads your MyKavo data. Every finding comes with what it saw: the tag, the status code, the rule or the value."
          />
          <ul className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {CHECKS.map((c) => (
              <li key={c.title} className="rounded-2xl border border-black/10 bg-white p-5">
                <c.icon className="size-5" aria-hidden />
                <p className="mt-3 text-[15px] font-semibold">{c.title}</p>
                <p className="mt-1 text-[13px] leading-5 text-[#6B6B60]">{c.desc}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Everyday use */}
        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-5 lg:px-8 lg:pb-28">
          <SectionHeading
            kicker="made for every day"
            title="A workspace you will want open."
            body="Kavo remembers what is left to fix, starts you off with the right question and checks its own work on your live site."
          />
          <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-[#151515] bg-[#151515]/15 sm:grid-cols-2 lg:grid-cols-3">
            {DAILY.map((d) => (
              <li key={d.title} className="flex gap-4 bg-white p-6">
                <d.icon className="mt-0.5 size-5 shrink-0" aria-hidden />
                <div>
                  <h3 className="text-[15.5px] font-semibold">{d.title}</h3>
                  <p className="mt-1 text-[13.5px] leading-6 text-[#6B6B60]">{d.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* Plans and models */}
        <section className="border-y border-black/10 bg-[#F3F1E6]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-5 lg:px-8 lg:py-28">
            <SectionHeading
              center
              kicker="plans and models"
              title="Start free. Go deeper when you need it."
              body={`Every plan gets Ask Kavo. Higher plans unlock more capable models, more questions and fixes as pull requests. Models: ${ASK_MODELS.map((m) => `${m.name} (${m.blurb.toLowerCase()})`).join(", ")}.`}
            />
            <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {PLAN_ROWS.map((row) => {
                const plan = getPlan(row.id);
                const featured = row.id === "pro";
                return (
                  <li
                    key={row.id}
                    className={`flex flex-col rounded-2xl border bg-white p-6 ${
                      featured ? "border-2 border-[#151515] shadow-[5px_5px_0_#151515]" : "border-black/10"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[17px] font-semibold">{plan.name}</p>
                      {featured ? (
                        <span className="rounded-full bg-[#FFD400] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em]">
                          Fixes as PRs
                        </span>
                      ) : null}
                    </div>
                    <p className={`${fontDisplay} mt-3 text-4xl`}>
                      ${plan.priceMonthlyUsd}
                      <span className="ml-1 text-[14px] font-normal text-[#6B6B60]">/month</span>
                    </p>
                    <dl className="mt-5 space-y-3 text-[13.5px] leading-5">
                      <div>
                        <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B6B60]">Models</dt>
                        <dd className="mt-0.5 font-medium">{row.models}</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B6B60]">Questions</dt>
                        <dd className="mt-0.5 font-medium">{quotaLine(row.id)}</dd>
                      </div>
                    </dl>
                    <p className="mt-4 border-t border-black/10 pt-4 text-[13px] leading-5 text-[#3D3D36]">{row.extra}</p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-6 text-center text-[13px] text-[#6B6B60]">
              Ask Kavo is in Beta, so allowances may change. Plans also include MyKavo monitoring.{" "}
              <TrackedLink
                href="/pricing"
                event="cta_clicked"
                eventProps={{ cta: "ask_kavo_pricing" }}
                className="font-semibold text-[#151515] underline underline-offset-2"
              >
                Compare plans
              </TrackedLink>
            </p>
          </div>
        </section>

        {/* Android app */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-5 lg:px-8">
          <div className="flex flex-col gap-6 rounded-2xl border border-black/10 bg-white p-6 sm:flex-row sm:items-center sm:p-8">
            <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-2xl border border-[#151515] bg-[#FFD400] shadow-[3px_3px_0_#151515]">
              <Smartphone className="size-6" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[19px] font-semibold">Watch your sites from your phone</h2>
              <p className="mt-1 text-[14px] leading-6 text-[#6B6B60]">
                The MyKavo Android app brings push alerts for critical changes and one-tap triage. It installs as an
                APK file on Android {ANDROID_MIN_VERSION} and up, and signs in to the same account.
              </p>
            </div>
            <Link
              href="/android-app"
              prefetch={false}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border-2 border-[#151515] bg-white px-5 py-2.5 text-[14px] font-semibold transition-colors hover:bg-[#FFF3B0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
            >
              <Download className="size-4" aria-hidden />
              Get the Android app
            </Link>
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-3xl px-4 pb-20 sm:px-5 lg:px-8 lg:pb-28">
          <SectionHeading center kicker="questions" title="Asked and answered." />
          <div className="mt-10 divide-y divide-black/10 rounded-2xl border border-black/10 bg-white">
            {FAQS.map((f) => (
              <details key={f.q} className="group px-5 py-4 sm:px-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15.5px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#151515] [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span
                    aria-hidden
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-[#151515]/20 text-[14px] transition-transform group-open:rotate-45 motion-reduce:transition-none"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-2.5 text-[14.5px] leading-7 text-[#3D3D36]">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="relative overflow-hidden bg-[#151515]">
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[820px] max-w-[140vw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,212,0,0.14),transparent)]"
          />
          <div className="relative mx-auto max-w-3xl px-4 py-20 text-center sm:px-5 lg:py-28">
            <LogoTile size={56} className="mx-auto rounded-2xl ring-1 ring-white/15" />
            <h2 className={`${fontDisplay} mt-6 text-[34px] leading-[1.06] text-[#E9EBDF] sm:text-5xl`}>
              Hand Kavo your audit.
              <br />
              <span className="text-[#FFD400]">Approve the fix.</span>
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-[15px] leading-7 text-[#9C9E93]">
              Start with a free audit on the {free.name} plan. Paste any page and Kavo shows you what is broken, with
              the evidence, and how to fix it.
            </p>
            <div className="mt-9">
              <Ctas placement="final" onDark />
            </div>
            <p className="mt-6 inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12.5px] text-[#9C9E93]">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="size-3.5" aria-hidden /> Public pages only
              </span>
              <span className="inline-flex items-center gap-1.5">
                <GitPullRequest className="size-3.5" aria-hidden /> Every change is a pull request
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MonitorSmartphone className="size-3.5" aria-hidden /> Web and Android
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Bot className="size-3.5" aria-hidden /> Beta
              </span>
            </p>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}

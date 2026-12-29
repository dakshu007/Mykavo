import { Suspense, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import localFont from "next/font/local";
import { AUDIT_CHECK_COUNT } from "@mykavo/seo-audit";
import { AI_BULLETS, AI_INSIGHTS_PATH, aiAllowanceLine } from "@/components/landing/ai-insights";
import { LandingAuditForm } from "@/components/landing/audit-form";
import { ChromeStoreButton } from "@/components/landing/chrome-store-button";
import { AskBox } from "@/components/landing/kavo/ask-box";
import { RequestAppButton } from "@/components/landing/request-app-dialog";
import { StickyCta } from "@/components/landing/sticky-cta";
import { WpPluginInstall } from "@/components/landing/wp-plugin-download";
import { HeroWpReviews } from "@/components/landing/wp-reviews";
import { NewYearBanner } from "@/components/seasonal/new-year-banner";
import { VALUE_QUOTE } from "@/components/value-quote";
import { ANDROID_APP_PAGE_PATH } from "@/config/android-app";
import { CHROME_EXTENSION_PAGE_PATH, CHROME_EXTENSION_VERSION } from "@/config/chrome-extension";
import { AGENCY_POINTS, FAQS, GUIDE_LINKS, HOME_TOOLS, PROBLEMS, SOLUTION_LINKS, USE_CASES, WORKFLOW } from "@/config/home";
import { PLATFORMS, PLATFORMS_PAGE_PATH, STATUS_LABEL } from "@/config/platforms";
import { getPlan, plans, type PlanId } from "@/config/plans";
import { PRO_PRICE } from "@/config/prices";
import { SHOPIFY_APP_PAGE_PATH } from "@/config/shopify-app";
import { TOOLS, TOOLS_HUB_PATH } from "@/config/tools";
import { WP_PLUGIN_PAGE_PATH } from "@/config/wordpress-plugin";
import { creditsLine } from "@/lib/ask/limits";
import { Film } from "./film";
import { GardenFooter } from "./footer";
import { Glyph, GlyphSheet } from "./glyph";
import { Btn, Chip, Eyebrow, Head, Hi, More, Px, StartBtn, Ticks, Walk } from "./kit";
import { GardenNav } from "./nav";
import { AuditFilm, CategoriesFilm, ConsoleFilm, ExplainFilm, PostOffice, ReportPress, STREET_BEATS, SyncFilm, ToolbarFilm, UpdateBelt, WorkshopFilm } from "./scenes-product";
import { ClientVillage, GardenStage, GroupAlert, HeroFilm, HOW_BEATS, NightTown, PickPages, StampBaseline, WeekRace } from "./scenes-story";
import type { SpriteName } from "./sprites";
import "./landing.css";
import "./scenes.css";

/**
 * The redesigned homepage: a pixel garden, one page of it for every part of
 * MyKavo. Everything the current homepage says is here; the shared words come
 * from config/home.ts and config/change-categories.ts, prices from plans.ts.
 */

const display = localFont({ src: "./google-sans.woff2", weight: "100 900", variable: "--gp-font", display: "swap", preload: true });

function Sky({ children }: { children?: ReactNode }) {
  return (
    <div className="gp-sky" aria-hidden>
      <i /><i /><i /><i /><i /><i />
      <b /><b /><b /><b />
      {children}
    </div>
  );
}

function Garden() {
  return (
    <div className="gp-garden" aria-hidden>
      <div className="gp-mill"><div className="gp-sails" /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ logos -- */

const CONNECTS: [string, string, SpriteName][] = [
  ["WordPress", "/wordpress-plugin", "logo-wordpress"],
  ["Slack", "#alert-channels", "logo-slack"],
  ["Google Search Console", "#search-console", "logo-googlesearchconsole"],
  ["Vercel", "/docs/platform/deploy-checks", "logo-vercel"],
  ["Discord", "#alert-channels", "logo-discord"],
  ["Supabase", "/docs/platform/supabase", "logo-supabase"],
  ["Netlify", "/docs/platform/deploy-checks", "logo-netlify"],
  ["GitHub Actions", "/docs/platform/deploy-checks", "logo-githubactions"],
  ["Microsoft Teams", "#alert-channels", "ic-chat"],
  ["Android", "/android-app", "logo-android"],
  ["Webhooks", "#alert-channels", "ic-webhook"],
  ["Email", "#alert-channels", "ic-mail"],
];

const BUILT_ON: [string, string | null, SpriteName][] = [
  ["WordPress", "/website-monitoring-for-wordpress", "logo-wordpress"],
  ["Shopify", "/website-monitoring-for-shopify", "logo-shopify"],
  ["Webflow", "/website-monitoring-for-webflow", "logo-webflow"],
  ["WooCommerce", "/wordpress-plugin", "logo-woocommerce"],
  ["Wix", null, "logo-wix"],
  ["Squarespace", null, "logo-squarespace"],
  ["Framer", null, "logo-framer"],
];

const SUPPORTERS: [string, string, SpriteName][] = [
  ["Claude", "https://claude.ai", "logo-claude"],
  ["ElevenLabs", "https://elevenlabs.io", "logo-eleven"],
  ["Linear", "https://linear.app", "logo-linear"],
  ["Moda", "https://moda.app", "logo-moda"],
  ["ClickHouse", "https://clickhouse.com", "logo-clickhouse"],
];

function LogoBlock({ name, href, sprite }: { name: string; href: string | null; sprite: SpriteName }) {
  const body = (
    <>
      <Px n={sprite} x={1.5} />
      <span>{name}</span>
    </>
  );
  if (!href) return <span className="gp-logo">{body}</span>;
  if (href.startsWith("http")) return <a className="gp-logo" href={href} target="_blank" rel="noopener noreferrer">{body}</a>;
  if (href.startsWith("#")) return <a className="gp-logo" href={href}>{body}</a>;
  return <Link prefetch={false} className="gp-logo" href={href}>{body}</Link>;
}

/* ------------------------------------------------------------ five ways in -- */

type ShopId = "web" | "wordpress" | "chrome" | "android" | "ai";

const SHOPS: { id: ShopId; name: string; line: string; href: string; cta: string; logos: SpriteName[]; awning: string; preview: ReactNode }[] = [
  {
    id: "web",
    name: "Web dashboard",
    line: "Every website you manage, every change, before-and-after proof. The home base.",
    href: "/signup?from=home_everywhere",
    cta: "Start free",
    logos: ["mark"],
    awning: "#ffc81a",
    preview: (
      <>
        <b>Your websites</b>
        <span><i className="bad" />northwind-coffee.com<em>2 critical</em></span>
        <span><i className="warn" />studio-avenue.co<em>1 to review</em></span>
        <span><i className="ok" />harbor-dental.com<em>All clear</em></span>
      </>
    ),
  },
  {
    id: "wordpress",
    name: "WordPress plugin",
    line: "A rollback when an update breaks the site, and on Pro and Agency a check after every update.",
    href: "/wordpress-plugin?from=home_everywhere",
    cta: "Get the plugin",
    logos: ["logo-wordpress"],
    awning: "#4d9cc4",
    preview: (
      <>
        <b>Safe Updates</b>
        <span><i className="ok" />WooCommerce 9.3 → 9.4<em>Verified</em></span>
        <span><i className="bad" />Contact Form 7 5.9.8<em>Rolled back</em></span>
      </>
    ),
  },
  {
    id: "chrome",
    name: "Chrome extension",
    line: "Check the page you're on in one click. Protect it in one more.",
    href: "/chrome-extension?from=home_everywhere",
    cta: "Add to Chrome",
    logos: ["logo-chrome"],
    awning: "#4cb06a",
    preview: (
      <>
        <b>northwind-coffee.com/shop</b>
        <span><i className="ok" />This page is protected</span>
        <strong>Check this page</strong>
      </>
    ),
  },
  {
    id: "android",
    name: "Android app",
    line: "Your sites in your pocket, with a push the moment something breaks.",
    href: "/android-app?from=home_everywhere",
    cta: PLATFORMS.find((p) => p.id === "android")?.status === "live" ? "Get the app" : "Request the app",
    logos: ["logo-android"],
    awning: "#e8784a",
    preview: (
      <>
        <b>MyKavo, now</b>
        <span><i className="bad" />“Add to cart” is missing on /shop</span>
        <strong>Open</strong>
      </>
    ),
  },
  {
    id: "ai",
    name: "Claude & ChatGPT",
    line: "Connect MyKavo to your AI assistant and ask what changed, in plain words.",
    href: "/ai-connector?from=home_everywhere",
    cta: "Connect your assistant",
    logos: ["logo-claude", "logo-openai"],
    awning: "#e27b99",
    preview: (
      <>
        <strong>What changed on my sites this week?</strong>
        <span>3 changes on northwind-coffee.com. The critical one: the Add to cart button disappeared after Tuesday&apos;s update.</span>
      </>
    ),
  },
];

function Street() {
  return (
    <Film beats={STREET_BEATS} title="Five places to use MyKavo" className="s-street">
      <ul className="s-street-shops">
        {SHOPS.map((s, i) => {
          const status = PLATFORMS.find((p) => p.id === s.id)?.status ?? "live";
          return (
            <li key={s.id} style={{ "--i": i, "--awning": s.awning } as CSSProperties}>
              <span className="s-street-awning" aria-hidden />
              <span className="s-street-sign">{s.logos.map((l) => <Px key={l} n={l} x={l === "mark" ? 2 : 1.25} />)}</span>
              <div className="s-street-window" aria-hidden>{s.preview}</div>
              <h3>{s.name}</h3>
              <Chip tone={status === "live" ? "ok" : "plain"}>{STATUS_LABEL[status]}</Chip>
              <p>{s.line}</p>
              <More href={s.href}>{s.cta}</More>
            </li>
          );
        })}
      </ul>
      <div className="s-street-road" aria-hidden><Walk /></div>
    </Film>
  );
}

/* ------------------------------------------------------------------- train -- */

const SIGNALS = ["HTTP status", "Screenshots", "Title tags", "Meta descriptions", "Canonicals", "robots.txt", "noindex flips", "H1 headings", "Broken links", "Redirect chains", "Analytics scripts", "Payment scripts", "Page weight", "Response time", "Sitemaps", "SSL expiry", "Uptime", "CTAs & forms"];

function Train() {
  return (
    <section aria-label="Everything MyKavo checks on every scan" className="gp-train">
      <p className="gp-train-title">Checked on every scan</p>
      <div className="gp-train-view">
        <div className="gp-train-run">
          {[0, 1].map((k) => (
            <ul key={k} aria-hidden={k === 1 || undefined}>
              {SIGNALS.map((s, i) => (
                <li key={s} className={`w${i % 4}`}>{s}</li>
              ))}
              <li className="engine" aria-hidden><Px n="engine" x={2} /><i /><i /><i /></li>
            </ul>
          ))}
        </div>
        <span className="gp-rails" aria-hidden />
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------- page -- */

const PARTS: { icon: SpriteName; title: string; body: string; href: string; link: string }[] = [
  { icon: "ic-report", title: "Audits the whole site", body: `${AUDIT_CHECK_COUNT} checks on every page it can reach, then one list in the order to fix it.`, href: "/site-audit", link: "See every check" },
  { icon: "ic-plug", title: "Finds the cause", body: "It opens the live page, then looks in the code, hosting and CMS you connect.", href: "/ask-kavo#connections", link: "See the connections" },
  { icon: "ic-fix", title: "Prepares the fix", body: "You see the exact change first. On Pro and Agency it arrives as a pull request.", href: "/ask-kavo", link: "How a fix goes live" },
  { icon: "ic-quill", title: "Drafts missing pages", body: "The AI Blog Writer finds searches your site can win and drafts the post for you to edit.", href: "/ai-blog-writer", link: "About the AI Blog Writer" },
];

const USE_ICONS: Record<string, SpriteName> = {
  Agencies: "ic-briefcase",
  Developers: "ic-laptop",
  "SEO teams": "ic-bars",
  "Maintenance businesses": "ic-toolbox",
  "E-commerce": "ic-bag",
  "Website owners": "ic-key",
};

const TOOL_ICONS: Record<string, SpriteName> = {
  "/tools/website-change-detector": "ic-compare",
  "/tools/meta-tag-checker": "ic-tag",
  "/tools/redirect-chain-checker": "ic-signpost",
  "/tools/script-detector": "ic-puzzle",
  "/tools/noindex-checker": "ic-ghost",
  "/tools/broken-link-checker": "ic-chain-broken",
  "/tools/wordpress-theme-detector": "ic-palette",
  "/tools/robots-txt-tester": "ic-robot",
  "/tools/ssl-certificate-checker": "ic-lock",
};

const GROW: Partial<Record<PlanId, SpriteName>> = { free: "grow-free", pro: "grow-pro", agency: "grow-agency" };

const PROBLEM_ICONS: SpriteName[] = ["ic-button", "ic-ghost", "ic-bars", "ic-page"];

export function GardenLanding() {
  const free = getPlan("free");
  const agency = getPlan("agency");
  return (
    <div className={`gp ${display.variable}`}>
      <GlyphSheet />
      <a className="gp-skip" href="#main">Skip to content</a>
      <GardenNav />
      <div className="gp-sticky"><StickyCta /></div>

      <main id="main">
        {/* Morning: the promise, and the whole product in one film. */}
        <section className="gp-hero" data-track-section="hero">
          <div className="gp-hero-sky"><Sky /><Garden /></div>
          <div className="gp-wrap gp-copy">
            <Link prefetch={false} href="/ask-kavo" className="gp-status">
              <span>New</span>Meet your Site Engineer: ask what broke, approve the fix<Glyph name="right" />
            </Link>
            <h1>
              Website monitoring, <br />
              <em>page by page.</em>
            </h1>
            <p>
              MyKavo re-checks the pages that matter on every website you manage and tells you the moment one changes, with
              before-and-after proof. Then its Site Engineer finds the cause and prepares the fix.
            </p>
            <div className="gp-row">
              <StartBtn from="home_hero" />
              <Btn href="#demo" tone="white" glyph="play">Watch how it works</Btn>
            </div>
            <p className="gp-small">Free plan · No credit card · Monitoring in minutes</p>
          </div>
          <div className="gp-wrap gp-demo" id="demo">
            <span className="gp-buddy" aria-hidden><Px n="buddy" x={4} eager /><Px n="heart" x={2} eager /></span>
            <HeroFilm />
            <div className="gp-tiles">
              <a href="#categories" className="gp-card">
                <Px n="kavo-look" x={1.5} />
                <span><b>Website Monitoring</b>Know when a page changes or breaks</span>
                <Glyph name="right" />
              </a>
              <Link prefetch={false} href="/ask-kavo?from=home_hero_tile" className="gp-card">
                <Px n="kavo-fix" x={1.5} />
                <span><b>Site Engineer <Chip tone="ink">Beta</Chip></b>Find the cause, approve the fix</span>
                <Glyph name="right" />
              </Link>
            </div>
          </div>
        </section>

        <section id="start" className="gp-section" data-track-section="pick-where-to-start">
          <div className="gp-wrap">
            <Head eyebrow="Pick where to start">Know what changed. <Hi>Fix what matters.</Hi></Head>
            <div className="gp-two">
              <article className="gp-card gp-f-sky">
                <Px n="logo-wordpress" x={2} />
                <h3>Running WordPress? Install the free plugin.</h3>
                <p>
                  It lists every update, runs a quick crash check and gives you one-click rollback. On Pro and Agency, MyKavo also
                  compares your key pages after each update and names the one that broke something. Nothing is added to the pages
                  your visitors load.
                </p>
                <ol className="gp-log">
                  <li><small>02:14</small>WooCommerce updated to 9.4</li>
                  <li><small>02:16</small>MyKavo re-checked 12 pages</li>
                  <li className="bad"><small>02:16</small>“Add to cart” missing on /shop, caused by the WooCommerce update</li>
                </ol>
                <p className="gp-small">Example alert on Pro and Agency</p>
                <div className="gp-row gp-row-left">
                  <span className="gp-ext"><WpPluginInstall placement="home_hero" /></span>
                  <More href={`${WP_PLUGIN_PAGE_PATH}?from=home_hero`}>How the plugin works</More>
                </div>
                <p className="gp-small">Free on WordPress.org · Works with WooCommerce · Set up in two minutes</p>
              </article>
              <article className="gp-card gp-f-butter">
                <Px n="kavo-fix" x={2} />
                <h3>Something wrong? Ask your Site Engineer. <Chip tone="ink">Beta</Chip></h3>
                <p>
                  Kavo audits your site, looks for the cause in your code, hosting and CMS, and prepares the fix. Nothing goes live
                  until you approve it.
                </p>
                <ol className="gp-log">
                  <li><small>Asked</small>Why did traffic drop on /pricing?</li>
                  <li><small>Found</small>A noindex tag added in the last deploy</li>
                  <li className="ok"><small>Ready</small>The fix, waiting for you to approve it</li>
                </ol>
                <p className="gp-small">Example</p>
                <div className="gp-row gp-row-left">
                  <Btn href="/ask">Ask about your site</Btn>
                  <More href="/ask-kavo?from=home_hero">How it works</More>
                </div>
                <p className="gp-small">Free plan: {creditsLine("free")} · No card</p>
              </article>
            </div>
            <Suspense fallback={null}><HeroWpReviews /></Suspense>
            <div className="gp-audit">
              <h3><Px n="lens" x={1} /> Not on WordPress? Get a free site audit by email</h3>
              <LandingAuditForm />
              <p className="gp-small">
                Up to {free.limits.siteAuditPages} pages, {AUDIT_CHECK_COUNT} checks, emailed to you in minutes. No signup needed.
              </p>
            </div>
          </div>
        </section>

        <div className="gp-plain">
          <NewYearBanner placement="home" className="mx-5 mb-14 lg:mx-auto lg:max-w-6xl" />
        </div>

        <section className="gp-section gp-band gp-logos" aria-label="Works with">
          <div className="gp-wrap">
            <Eyebrow>Works with your stack</Eyebrow>
            <ul>{CONNECTS.map(([name, href, sprite]) => <li key={name}><LogoBlock name={name} href={href} sprite={sprite} /></li>)}</ul>
            <Eyebrow>Monitors sites built on anything</Eyebrow>
            <ul>{BUILT_ON.map(([name, href, sprite]) => <li key={name}><LogoBlock name={name} href={href} sprite={sprite} /></li>)}</ul>
            <Eyebrow>Supported by</Eyebrow>
            <ul className="gp-supporters">{SUPPORTERS.map(([name, href, sprite]) => <li key={name}><LogoBlock name={name} href={href} sprite={sprite} /></li>)}</ul>
          </div>
        </section>

        <section id="what-it-is" className="gp-section">
          <div className="gp-wrap">
            <Head
              eyebrow="What MyKavo is"
              text={
                <>
                  More than an uptime check, and not a rank tracker. You choose the pages that matter, and MyKavo remembers exactly
                  how each one should look, then tells you when that stops being true. When it does, your{" "}
                  <a href="#site-engineer">Site Engineer</a> finds the cause and prepares the fix.
                </>
              }
            >
              MyKavo is <Hi>page monitoring.</Hi>
            </Head>
            <div className="gp-three gp-defs">
              <article className="gp-card">
                <PickPages />
                <p className="gp-label">The unit</p>
                <h3>A page, not a whole site</h3>
                <p>You choose which pages to watch: the homepage, pricing, checkout, the handful that actually cost you money when they break. Nothing else is scanned, so nothing else can cry wolf.</p>
              </article>
              <article className="gp-card">
                <StampBaseline />
                <p className="gp-label">The method</p>
                <h3>A baseline you approved</h3>
                <p>MyKavo stores an approved snapshot of each page: screenshot, normalized DOM, SEO tags, links, scripts, page weight. Every later scan is compared against it, deterministically, with no AI guesswork.</p>
              </article>
              <article className="gp-card">
                <GroupAlert />
                <p className="gp-label">The output</p>
                <h3>One alert, ranked by severity</h3>
                <p>Not a feed of every mutation. Related changes are grouped into a single alert, scored from INFO to CRITICAL, and delivered with the previous and current value side by side.</p>
              </article>
            </div>
          </div>
        </section>

        <section id="everywhere" className="gp-section gp-band">
          <div className="gp-wrap">
            <Head eyebrow="Everywhere you work" text="The dashboard, your WordPress admin, your browser, your phone and your AI assistant. One account, the same alerts, wherever you are when something changes.">
              One MyKavo. <Hi>Five ways in.</Hi>
            </Head>
            <Street />
            <p className="gp-after">
              Also: checks from GitHub Actions, Vercel and Netlify deploys. <More href={PLATFORMS_PAGE_PATH}>See every platform</More>
            </p>
          </div>
        </section>

        {/* Night falls: the problem. */}
        <section id="problem" className="gp-section gp-dark">
          <div className="gp-wrap">
            <Head eyebrow="The problem" text="Nobody re-checks every page after every deploy, plugin update, or client edit. Small changes slip through and turn into lost rankings, lost conversions, and awkward client calls.">
              Websites break <em className="gp-glow">silently.</em>
            </Head>
            <NightTown />
            <ul className="gp-four gp-incidents">
              {PROBLEMS.map((p, i) => (
                <li key={p.text}>
                  <Px n={PROBLEM_ICONS[i]} x={1.5} />
                  <small>{p.time} · {p.source}</small>
                  <p>{p.text}</p>
                </li>
              ))}
            </ul>
            <p className="gp-question">
              MyKavo answers one question, continuously: <b>“Did something important change or break on any website I manage?”</b>
            </p>
          </div>
        </section>

        {/* Sunrise: how it works. */}
        <section id="how-it-works" className="gp-section gp-sunrise">
          <div className="gp-wrap">
            <Head eyebrow="How it works">Baseline. Monitor. <Hi>Detect. Fix.</Hi></Head>
            <Film beats={HOW_BEATS} title="How MyKavo works, as a garden" className="s-how">
              <GardenStage />
              <ol className="gp-four s-how-steps">
                {WORKFLOW.map((w, i) => (
                  <li key={w.step} className="gp-step" style={{ "--i": i } as CSSProperties}>
                    <span>{w.step}</span>
                    <h3>{w.title}</h3>
                    <p>
                      {w.desc.split(w.keyword).map((part, k, all) => (
                        <span key={k}>{part}{k < all.length - 1 ? <b>{w.keyword}</b> : null}</span>
                      ))}
                    </p>
                  </li>
                ))}
              </ol>
            </Film>
            <div className="gp-row">
              <StartBtn from="home_how" />
              <Btn href="/preview" tone="white">Explore the dashboard</Btn>
            </div>
          </div>
        </section>

        <section id="ai-insights" className="gp-section gp-butter">
          <div className="gp-wrap gp-split">
            <div>
              <Head
                left
                eyebrow="AI Website Insights"
                text={
                  <>
                    A noindex tag, a missing pixel, a 7% visual shift. MyKavo AI reads each change and tells you{" "}
                    <b>what happened, what it costs you and exactly how to fix it</b>, with steps for the platform your site runs
                    on. No SEO degree, no digging through diffs.
                  </>
                }
              >
                Every alert, <Hi>explained by AI.</Hi>
              </Head>
              <Ticks items={AI_BULLETS} />
              <p className="gp-note">
                <b>AI explains. It never invents alerts.</b> Detection stays rule-based, so the same page always gives the same
                result. Included on every plan: {aiAllowanceLine()}.
              </p>
              <div className="gp-row gp-row-left">
                <Btn href="/signup">Try AI insights free</Btn>
                <More href={AI_INSIGHTS_PATH}>How AI Website Insights work</More>
              </div>
            </div>
            <ExplainFilm />
          </div>
        </section>

        <section id="site-engineer" className="gp-section">
          <div className="gp-wrap">
            <Head eyebrow="Site Engineer" text="Type a question about your website. Kavo checks the site, explains what is wrong and prepares the fix. Nothing goes live without your approval.">
              Monitoring tells you what broke. <Hi>Your Site Engineer helps you fix it.</Hi>
            </Head>
            <div className="gp-ask">
              <Px n="buddy" x={2.5} className="gp-ask-kavo" />
              <AskBox placement="home_site_engineer" autoHint={false} />
            </div>
            <WorkshopFilm />
            <ul className="gp-four gp-parts">
              {PARTS.map((p) => (
                <li key={p.title}>
                  <Px n={p.icon} x={1.5} />
                  <h3>{p.title}</h3>
                  <p>{p.body}</p>
                  <More href={p.href}>{p.link}</More>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="categories" className="gp-section gp-band">
          <div className="gp-wrap">
            <Head eyebrow="What MyKavo watches" text="Every scan checks each monitored page across all eight categories and scores what it finds by severity, so you see what matters first. Pick a category to see a real example.">
              Eight kinds of change. <Hi>One monitoring layer.</Hi>
            </Head>
            <CategoriesFilm />
          </div>
        </section>

        <Train />

        <section id="alert-channels" className="gp-section">
          <div className="gp-wrap">
            <Head eyebrow="Alert channels" text="When a scan finds something that matters, MyKavo delivers it where your team already lives: email, Slack, Discord, or a signed webhook into anything else. Grouped per scan, gated by severity, with a send-test button on every channel.">
              One alert, <Hi>wherever you work.</Hi>
            </Head>
            <PostOffice />
            <p className="gp-after">Critical, high, medium: you choose what gets through.</p>
          </div>
        </section>

        <section id="chrome-extension" className="gp-section gp-mint">
          <div className="gp-wrap">
            <p className="gp-ticket"><Px n="logo-chrome" x={1} /><b>Now live</b><span>Chrome Web Store · v{CHROME_EXTENSION_VERSION}</span></p>
            <Head eyebrow="Just shipped" text="Check any page's SEO in one click, right in your browser. Like the website? Press Protect and MyKavo watches it around the clock. No URLs to copy, nothing to set up.">
              MyKavo just moved <Hi>into your toolbar.</Hi>
            </Head>
            <ToolbarFilm />
            <ul className="gp-perks">
              <li><Px n="bolt" x={0.6} />One-click SEO check of any page</li>
              <li><Px n="shield" x={0.6} />One more click to protect the site</li>
              <li><Px n="ic-button" x={0.9} />Its status, wherever you browse</li>
            </ul>
            <div className="gp-row">
              <span className="gp-ext"><ChromeStoreButton placement="homepage" /></span>
              <More href={CHROME_EXTENSION_PAGE_PATH}>See how it works</More>
            </div>
            <p className="gp-small gp-center">Free · No account needed for the check · Runs locally</p>
          </div>
        </section>

        <section id="wordpress" className="gp-section">
          <div className="gp-wrap">
            <div className="gp-split">
              <div>
                <Px n="logo-wordpress" x={2} className="gp-lead-logo" />
                <Head left eyebrow="For WordPress" text="Updates are the number one way WordPress sites break. The free MyKavo plugin lists every update, does a quick crash check and gives you one-click rollback. On Pro and Agency, MyKavo also compares your key pages after each update and names the one that broke something.">
                  Update WordPress <Hi>without fear.</Hi>
                </Head>
                <Ticks
                  items={[
                    "Every plugin, theme and WordPress update listed, automatic ones too",
                    "Free on every plan: a quick crash check and one-click rollback",
                    "Pro and Agency: a page check after every update that names the one that broke something",
                    "Before-and-after screenshots and one-click decisions in wp-admin",
                    "Nothing added to the pages your visitors load",
                  ]}
                />
                <div className="gp-row gp-row-left">
                  <span className="gp-ext"><WpPluginInstall placement="homepage" /></span>
                  <More href={WP_PLUGIN_PAGE_PATH}>See everything it does</More>
                </div>
              </div>
              <UpdateBelt />
            </div>
            <div className="gp-card gp-f-mint gp-shopify">
              <Px n="logo-shopify" x={2} />
              <div>
                <h3>MyKavo for Shopify <Chip tone="ink">Coming soon</Chip></h3>
                <p>A check after every theme publish and edit, with before-and-after evidence in your Shopify admin. Nothing added to your storefront.</p>
              </div>
              <More href={SHOPIFY_APP_PAGE_PATH}>See the Shopify app</More>
            </div>
          </div>
        </section>

        {/* Evening: the phone. */}
        <section id="android-app" className="gp-section gp-dusk">
          <div className="gp-wrap">
            <Head eyebrow="In your pocket" text="The MyKavo app signs into the same account as your dashboard, so everything mirrors live in both directions. Trigger a scan from the couch, triage a change from the train, watch it land on the web seconds later. Monitor your sites from anywhere.">
              Web and Android, <em className="gp-glow">always in sync.</em>
            </Head>
            <SyncFilm />
            <p className="gp-small gp-center">One account · Live in both directions · 3s refresh while scans run</p>
            <div className="gp-row">
              <span className="gp-ext"><RequestAppButton /></span>
              <Btn href={ANDROID_APP_PAGE_PATH} tone="white">See the app</Btn>
              <Chip>iOS coming soon</Chip>
            </div>
            <p className="gp-small gp-center">Free on every plan · Approved in batches · Needs a MyKavo account with the same email</p>
            <ul className="gp-three gp-trust">
              <li><Px n="shield" x={1} /><h3>Safe and secured</h3><p>Official signed build over HTTPS. Same protected login as the web, including two-factor auth.</p></li>
              <li><Px n="crate" x={1.75} /><h3>Always the latest</h3><p>Built and signed by our release pipeline, so launch day ships the newest version. No stale builds.</p></li>
              <li><Px n="ic-phone" x={1.4} /><h3>Android 7.0+</h3><p>Access by request, approved in batches. Swipe between tabs, pull to refresh, dark mode included.</p></li>
            </ul>
          </div>
        </section>

        <section id="before-after" className="gp-section">
          <div className="gp-wrap">
            <Head eyebrow="Before and after">Your week, <Hi>with and without it.</Hi></Head>
            <WeekRace />
            <div className="gp-three gp-versus">
              {[
                ["Finding out a page broke", "An angry client email, days later", "One grouped alert, minutes after the scan"],
                ["Re-checking pages after a deploy", "Hours of clicking through every page", "Automatic on every scan and deploy check"],
                ["Proving what actually changed", "Guesswork and screenshots from memory", "Stored before-and-after evidence"],
              ].map(([title, without, with_]) => (
                <article key={title} className="gp-card">
                  <h3>{title}</h3>
                  <p className="bad"><Glyph name="cross" /><span><small>Without</small>{without}</span></p>
                  <p className="ok"><Glyph name="check" /><span><small>With MyKavo</small>{with_}</span></p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="agencies" className="gp-section gp-band">
          <div className="gp-wrap">
            <Head eyebrow="For agencies" text="Stop finding out about broken client sites from angry emails. MyKavo watches every site you maintain and tells you which one needs attention, before the client notices.">
              Every client website, <Hi>one dashboard.</Hi>
            </Head>
            <ClientVillage />
            <div className="gp-agency">
              <Ticks items={AGENCY_POINTS} />
              <p className="gp-note">
                The Agency plan covers {agency.limits.websites} client websites for ${agency.priceMonthlyUsd}/month, with reports
                under your own brand. <More href="/pricing">Compare plans</More>
              </p>
            </div>
            <ul className="gp-three gp-uses">
              {USE_CASES.map((u) => (
                <li key={u.title} className="gp-card">
                  <Px n={USE_ICONS[u.title]} x={1.5} />
                  <h3>{u.title}</h3>
                  <p>{u.desc}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="client-reports" className="gp-section">
          <div className="gp-wrap gp-split">
            <div>
              <Head left eyebrow="Client reports" text="Clients rarely see the work that keeps their site healthy. A MyKavo client report shows it: what was checked, what was caught, and how the site performed, in a page they can read in a minute.">
                Prove the retainer. <Hi>Every month.</Hi>
              </Head>
              <Ticks
                items={[
                  "A live report link for every website: uptime, response time, changes caught, SSL and Lighthouse scores for the last 30 days",
                  "Save it as a PDF in one click. It is laid out for print",
                  "Your brand, not ours: agency name, logo and accent color replace MyKavo",
                  "Emailed to up to five client addresses every week or month, automatically",
                  "Regenerate the link any time and the old one stops working; reports are never indexed by search engines",
                ]}
              />
              <p className="gp-note">
                Report links come with every plan. White-label branding and automatic client emails are part of the Agency plan:{" "}
                {agency.limits.websites} client websites for ${agency.priceMonthlyUsd}/month. <More href="/pricing">Compare plans</More>
              </p>
            </div>
            <div>
              <ReportPress />
              <p className="gp-chips"><Chip>Live share link</Chip><Chip>Your logo and color</Chip><Chip>PDF-ready</Chip></p>
            </div>
          </div>
        </section>

        <section id="site-audit" className="gp-section gp-band">
          <div className="gp-wrap gp-split gp-split-flip">
            <div>
              <Head left eyebrow="Site audit" text="A full technical SEO crawl of any site you manage: broken pages and links, redirect chains, noindex mistakes, duplicate titles, missing schema, mixed content, slow responses. The same job the expensive crawlers do, ranked by severity so the list reads as a to-do, not a data dump.">
                Every technical issue. <Hi>Found and sorted.</Hi>
              </Head>
              <Ticks
                items={[
                  `${AUDIT_CHECK_COUNT} checks across 23 categories: crawlability, indexability, titles, headings, links, images, schema, security, performance`,
                  "Sorted for you: errors first, then warnings, then notices, so you always know what to fix next",
                  "Every issue says what it means, why it matters, and exactly how to fix it",
                  "See the exact URLs each issue was found on, and export the whole list as CSV",
                ]}
              />
              <p className="gp-note">
                <b>Audits like the big tools, priced like neither.</b> Included in every plan: the Free plan audits 150 pages a day,
                Pro runs ten 1,500-page audits daily for {PRO_PRICE}/mo, monitoring included. The dedicated audit tools start at $129/mo.
              </p>
              <div className="gp-row gp-row-left">
                <Btn href="/signup">Audit your site free</Btn>
                <More href="/site-audit">How Site Audit works</More>
              </div>
            </div>
            <AuditFilm />
          </div>
        </section>

        <section id="search-console" className="gp-section">
          <div className="gp-wrap gp-split">
            <div>
              <Head left eyebrow="Search Console, correlated" text="Connect Search Console and MyKavo lays your clicks, impressions, and positions over its own change history and Site Audit, so when traffic drops, you see what changed on the page before it, and which fix wins the most back.">
                Google tells you what ranks. <Hi>MyKavo tells you why.</Hi>
              </Head>
              <Ticks
                items={[
                  "One-click Google connect, read-only, tokens encrypted",
                  "Clicks, queries, pages, countries synced daily with drop alerts",
                  "Priority Opportunities: search traffic crossed with audit issues",
                  "Sitemaps, URL inspection, and CSV exports built in",
                ]}
              />
              <div className="gp-row gp-row-left"><Btn href="/signup">Connect Search Console free</Btn></div>
            </div>
            <ConsoleFilm />
          </div>
        </section>

        <section id="free-tools" className="gp-section gp-butter">
          <div className="gp-wrap">
            <Head eyebrow="Free tools" text={`${TOOLS.length} free tools, no account needed. Every one is powered by the same engine that runs MyKavo's monitoring. Here are the most used.`}>
              Try the detection engine <Hi>free.</Hi>
            </Head>
            <ul className="gp-three gp-tools">
              {HOME_TOOLS.map((t) => (
                <li key={t.href}>
                  <Link prefetch={false} href={t.href} className="gp-card">
                    <Px n={TOOL_ICONS[t.href]} x={2} />
                    <div>
                      <small>{t.word}</small>
                      <h3>{t.title}</h3>
                      <p>{t.desc}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="gp-row"><Btn href={TOOLS_HUB_PATH} tone="white">See all {TOOLS.length} free tools</Btn></div>
          </div>
        </section>

        <section id="pricing" className="gp-section">
          <div className="gp-wrap">
            <Head eyebrow="Pricing">Simple plans that scale <Hi>with your websites.</Hi></Head>
            <blockquote className="gp-math">
              <small>Do the math</small>
              <p>{VALUE_QUOTE.lead}, {VALUE_QUOTE.tail}</p>
              <footer>{VALUE_QUOTE.perDay}</footer>
            </blockquote>
            <div className="gp-plans">
              {plans.map((plan) => (
                <article key={plan.id} className={`gp-card ${plan.highlighted ? "gp-f-yellow" : ""}`}>
                  <span className="gp-plan-art"><Px n={GROW[plan.id] ?? "grow-free"} x={2} /></span>
                  <h3>{plan.name} {plan.highlighted ? <Chip tone="ink">Most popular</Chip> : null}</h3>
                  <p>{plan.headline}</p>
                  <p className="gp-price"><b>${plan.priceMonthlyUsd}</b> / month</p>
                  <Btn href={plan.priceMonthlyUsd > 0 ? "/signup?next=/dashboard/billing" : "/signup"} tone="ink">
                    {plan.priceMonthlyUsd === 0 ? "Start free" : `Get ${plan.name}`}
                  </Btn>
                  {plan.priceMonthlyUsd > 0 ? <p className="gp-small">New accounts start on Free. Upgrade to {plan.name} from Billing at any time.</p> : null}
                  <Ticks items={plan.features} />
                </article>
              ))}
            </div>
            <p className="gp-after">Full plan details on the <More href="/pricing">pricing page</More></p>
          </div>
        </section>

        <section id="faq" className="gp-section gp-band">
          <div className="gp-wrap gp-faq">
            <div>
              <Head left eyebrow="FAQ">Questions, answered.</Head>
              <Px n="kavo-look" x={4} />
            </div>
            <div>
              {FAQS.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}<Glyph name="plus" /></summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="guides" className="gp-section">
          <div className="gp-wrap">
            <Head eyebrow="Go deeper">Guides &amp; solutions.</Head>
            <div className="gp-two gp-guides">
              {(
                [
                  ["Monitoring solutions", SOLUTION_LINKS, "ic-globe"],
                  ["Guides & checklists", GUIDE_LINKS, "ic-signpost"],
                ] as const
              ).map(([title, links, icon]) => (
                <div key={title} className="gp-card">
                  <Px n={icon} x={1.5} />
                  <h3>{title}</h3>
                  <ul>{links.map((l) => <li key={l.href}><Link prefetch={false} href={l.href}>{l.label}</Link></li>)}</ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="gp-cta">
          <Sky />
          <Garden />
          <div className="gp-wrap">
            <Px n="kavo-yay" x={4} />
            <h2>Stop finding out about broken websites <Hi>from your users.</Hi></h2>
            <p>
              Create a free account: monitor your first website in minutes, and get your first keyword report and blog post free. No
              credit card required.
            </p>
            <div className="gp-row">
              <StartBtn from="home_end" />
              <Btn href="/preview" tone="white">Explore the dashboard</Btn>
            </div>
          </div>
        </section>
      </main>
      <GardenFooter />
    </div>
  );
}

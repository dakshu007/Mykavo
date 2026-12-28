import type { Metadata } from "next";
import { withSocial } from "@/lib/social-metadata";
import Image from "next/image";
import Link from "next/link";
import { MarketingPageShell } from "@/components/landing/page-shell";
import { PageOverviewBlock } from "@/components/landing/page-overview";
import {
  FaqSection,
  RelatedLinks,
  SeoPageCta,
  faqJsonLd,
  jsonLdScript,
} from "@/components/landing/seo-page";
import { site } from "@/config/site";

export const metadata: Metadata = withSocial({
  title: "How to Monitor Website Changes (5 Methods, From Free to Automated)",
  description:
    "Five ways to monitor a website for changes, from free to automatic. See what each one catches, tested on a WordPress shop, and set up alerts in about ten minutes.",
  keywords: [
    "how to monitor website changes",
    "monitor website for changes",
    "track website changes",
    "website change tracker",
    "get notified when a website changes",
    "detect changes on a web page",
  ],
  alternates: { canonical: "/guides/how-to-monitor-website-changes" },
});

const faqs = [
  {
    q: "What is the easiest way to monitor a website for changes?",
    a: "Use a monitoring tool. You paste the address, pick the pages, and approve how they look today. The tool checks them again on a schedule and emails you what is different. You don't need to add code to the site.",
  },
  {
    q: "Can I monitor website changes for free?",
    a: "Yes. A free diff tool compares two versions of a page once. For ongoing checks, MyKavo's free plan watches one website and five pages every week.",
  },
  {
    q: "How do I get notified when a specific element changes?",
    a: "Use a tool that can watch one element. You give it a CSS selector for the button, price or form and say what you expect: that it exists, is visible, has a certain text or links to a certain page. In MyKavo this is available on paid plans.",
  },
  {
    q: "How often should scans run?",
    a: "Daily for a site that earns money, plus one right after each deploy or plugin update. Weekly is enough for a small site that rarely changes.",
  },
  {
    q: "Can Google Alerts monitor website changes?",
    a: "No. Google Alerts emails you when new pages mentioning your search term appear in Google. It doesn't compare a page with its earlier version, so it can't tell you that a price, tag or button changed.",
  },
];

const howToJsonLd = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "How to monitor a website for changes automatically",
  description:
    "Set up automated website change monitoring with baselines, scheduled scans, and severity-ranked alerts.",
  step: [
    {
      "@type": "HowToStep",
      name: "Pick the pages that matter",
      text: "List the pages where change is costly: homepage, pricing, top landing pages, checkout or signup, and your best-ranking content.",
    },
    {
      "@type": "HowToStep",
      name: "Create an approved baseline",
      text: "Save how each page looks and works today (screenshot, text, SEO tags, links and scripts) and approve it as the version to compare with.",
    },
    {
      "@type": "HowToStep",
      name: "Schedule recurring scans",
      text: "Check daily or weekly. Every scan compares the live page with the approved version.",
    },
    {
      "@type": "HowToStep",
      name: "Tune out expected noise",
      text: "Ignore parts that are supposed to change, such as dates, carousels and feeds.",
    },
    {
      "@type": "HowToStep",
      name: "Route severity-ranked alerts",
      text: "Send critical and high alerts straight to email or Slack. When you made the change yourself, approve it as the new baseline.",
    },
  ],
  totalTime: "PT10M",
  tool: [{ "@type": "HowToTool", name: `MyKavo (${site.url})` }],
};

/** Measured on our own test shop; the homepage returned 200 every time. */
const breakages = [
  { what: "Add to cart button hidden by a plugin update", pixels: "0.57%", caught: "Checking the button is visible" },
  { what: "Price changed from $289 to $28.90", pixels: "0.01%", caught: "Comparing the text" },
  { what: "noindex switched on", pixels: "0.00%", caught: "Reading the robots tag" },
  { what: "Page title replaced", pixels: "0.00%", caught: "Reading the title" },
  { what: "Tag Manager script removed", pixels: "0.00%", caught: "Comparing the scripts" },
  { what: "A link to a page that was renamed", pixels: "0.00%", caught: "Requesting every link" },
  { what: "Button dead from a plugin conflict", pixels: "0.00%", caught: "Clicking it" },
  { what: "Cart page crashing", pixels: "43.14%", caught: "Checking the cart page itself" },
];

const related = [
  { href: "/guides/website-monitoring-checklist", label: "Website monitoring checklist" },
  { href: "/visual-regression-testing", label: "Visual regression testing" },
  { href: "/website-content-monitoring", label: "Website content monitoring" },
  { href: "/tools/website-change-detector", label: "Free tool: Website Change Detector" },
];

export default function HowToMonitorChangesPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(faqJsonLd(faqs)) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(howToJsonLd) }}
      />
      <MarketingPageShell
        eyebrowText="guide"
        title={
          <>
            How to monitor
            <br />
            website changes.
          </>
        }
        intro="Save a copy of each important page while it works, check it again on a schedule, and compare the two. You can do that by hand, with a free tool, or automatically. Here are five ways, what each one misses, and a test on a small shop that shows why it matters."
      >
        <PageOverviewBlock
          path="/guides/how-to-monitor-website-changes"
          className="mb-12"
        />
        <h2>First, what are you trying to catch?</h2>
        <p>
          We set up a small WooCommerce shop, saved one product page, and then broke things one at
          a time. After each one we also requested the homepage, the way a basic uptime check does.
          It answered &ldquo;200 OK&rdquo; every time.
        </p>
        <table>
          <thead>
            <tr>
              <th>What we broke</th>
              <th>Screenshot changed by</th>
              <th>What caught it</th>
            </tr>
          </thead>
          <tbody>
            {breakages.map((row) => (
              <tr key={row.what}>
                <td>{row.what}</td>
                <td>{row.pixels}</td>
                <td>{row.caught}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <figure>
          <Image
            src="/blog-assets/wordpress-lab/missing-add-to-cart-before-after.webp"
            alt="The same product page before and after a plugin update. The Add to cart button is gone and everything else looks the same."
            width={1600}
            height={495}
            className="h-auto w-full rounded-2xl border border-black/10"
          />
          <figcaption className="mt-2 text-[13px] text-[#6B6B60]">
            Before and after a plugin update. Nobody can buy the tent, and 99.43% of the pixels are
            the same.
          </figcaption>
        </figure>
        <p>
          Seven of the eight changed less than 1% of the picture. So whichever method you choose,
          check that it looks at tags, links, scripts and buttons, not only at how the page looks.
        </p>
        <p className="text-[13px] text-[#6B6B60]">
          Tested on 24 December 2026 with WordPress 7.2 and WooCommerce 11.3.2, in Chromium at 1200
          pixels wide.
        </p>

        <h2>Method 1: Manual spot checks</h2>
        <p>
          Open your key pages and use them like a customer: click the main button, open the cart,
          send yourself the contact form. It&apos;s free and it finds things no tool will, such as
          a form that sends but never arrives.
        </p>
        <p>
          <strong>What it misses:</strong> anything you can&apos;t see. Five of our eight breakages
          left the page looking exactly the same.
        </p>

        <h2>Method 2: One-off diff tools</h2>
        <p>
          A diff tool compares two versions of a page and marks what&apos;s different. Use one
          before and after a change you make yourself. Ours is free:{" "}
          <Link prefetch={false} href="/tools/website-change-detector">Website Change Detector</Link>.
        </p>
        <p>
          <strong>What it misses:</strong> everything that happens when you aren&apos;t running it.
        </p>

        <h2>Method 3: Page-watch services</h2>
        <p>
          These load an address every so often and email you when it&apos;s different. They&apos;re
          handy for pages you don&apos;t own, such as a competitor&apos;s pricing page or a job
          board.
        </p>
        <p>
          <strong>What to watch for:</strong> noise. If the tool compares raw HTML, it will alert
          you when nothing happened. Across 4,403 repeat checks of 59 pages on our own account, the
          raw HTML was different 87% of the time. On our test shop the reason was tiny: WooCommerce
          gives the quantity box a new random ID on every load. Pick a tool that ignores that kind of
          thing, or lets you choose the part of the page to watch.
        </p>

        <h2>Method 4: CI-based tests</h2>
        <p>
          If your team deploys code through a pipeline, add tests that load the key pages and check
          that the button, the title and the scripts are there. A bad release then never goes live.
        </p>
        <p>
          <strong>What it misses:</strong> changes that don&apos;t go through the pipeline. A
          plugin that updates itself, an edit in the CMS or a change in someone else&apos;s script
          won&apos;t trigger your tests. On WordPress,{" "}
          <Link prefetch={false} href="/blog/wordpress-automatic-updates">that happens overnight</Link>.
        </p>

        <h2>Method 5: Automated baseline monitoring</h2>
        <p>
          This does the comparing for you, on a schedule, against a version you approved. It takes
          about ten minutes to set up:
        </p>
        <ol>
          <li>
            <strong>Pick the pages that matter.</strong> Homepage, pricing, top landing pages, and
            checkout or signup. Five good pages beat fifty random ones.
          </li>
          <li>
            <strong>Create an approved baseline.</strong> Look at each page first. If something is
            already broken when you approve it, the tool will treat broken as normal.
          </li>
          <li>
            <strong>Schedule recurring scans.</strong> Daily if the site earns money, weekly if it
            rarely changes.
          </li>
          <li>
            <strong>Tune out expected noise.</strong> Ignore dates, carousels and feeds. Do this
            after the first few scans, when you can see what moves.
          </li>
          <li>
            <strong>Send serious alerts straight away.</strong> A missing checkout button should
            reach you now. A reworded sentence can wait. When you made the change, approve it as
            the new baseline.
          </li>
        </ol>
        <p>
          <strong>What it misses:</strong> anything between two scans, and anything on pages you
          didn&apos;t pick. Keep a separate uptime check for outages.
        </p>
        <p>
          This is what we build. <Link prefetch={false} href="/">MyKavo</Link> checks status codes, layout, SEO tags,
          text, links, scripts, page weight and buttons, and shows the old and new value in each
          alert. The free plan covers one website and five pages.
        </p>

        <h2>Choosing by situation</h2>
        <table>
          <thead>
            <tr>
              <th>Your situation</th>
              <th>Best method</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Curious what changed between two moments</td>
              <td>Diff tool (Method 2)</td>
            </tr>
            <tr>
              <td>You ship code daily through CI you control</td>
              <td>CI tests plus baseline monitoring (4 and 5)</td>
            </tr>
            <tr>
              <td>Agency managing client sites you do not deploy</td>
              <td>Baseline monitoring (5)</td>
            </tr>
            <tr>
              <td>WordPress/Shopify/Webflow site with auto-updates</td>
              <td>Baseline monitoring (5)</td>
            </tr>
            <tr>
              <td>One page, zero budget</td>
              <td>Free plan of a monitoring tool (5)</td>
            </tr>
          </tbody>
        </table>

        <FaqSection faqs={faqs} />
        <RelatedLinks links={related} />
        <SeoPageCta heading="Watch your five most important pages for free." />
      </MarketingPageShell>
    </>
  );
}

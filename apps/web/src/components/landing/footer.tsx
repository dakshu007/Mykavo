import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { CookieSettingsButton } from "@/components/analytics/cookie-banner";
import { site, socials } from "@/config/site";
import { currentYear } from "@/lib/fresh-year";
import { popularTools, toolHref, TOOLS, TOOLS_HUB_PATH } from "@/config/tools";

/**
 * Brand glyphs are inlined because lucide-react ships none - it dropped every
 * social/brand icon for trademark reasons. Single-path, currentColor, so each
 * mark inherits the footer's ink and flips to ink-on-gold on hover exactly
 * like the rest of the v4 furniture.
 */
type SocialGlyph = (props: { className?: string }) => React.ReactElement;

const LinkedInGlyph: SocialGlyph = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden focusable="false">
    <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.63-1.85 3.36-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.22.79 24 1.77 24h20.45c.98 0 1.78-.78 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
  </svg>
);

const InstagramGlyph: SocialGlyph = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden focusable="false">
    <path d="M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.06 1.17-.26 1.8-.42 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.07.36-2.24.41-1.27.06-1.65.07-4.86.07s-3.59-.01-4.86-.07c-1.17-.06-1.82-.26-2.24-.42-.57-.22-.96-.48-1.38-.9-.42-.42-.69-.82-.9-1.38-.16-.42-.36-1.07-.42-2.24-.04-1.26-.06-1.65-.06-4.84s.02-3.59.06-4.86c.06-1.17.26-1.81.42-2.23.21-.57.48-.96.9-1.38.42-.42.81-.69 1.38-.9.42-.17 1.05-.36 2.22-.42 1.28-.05 1.65-.06 4.86-.06zM12 0C8.74 0 8.33.02 7.05.07 5.78.13 4.91.33 4.14.63c-.79.31-1.46.72-2.13 1.38C1.35 2.68.94 3.35.63 4.14.33 4.91.13 5.78.07 7.05.02 8.33 0 8.74 0 12s.02 3.67.07 4.95c.06 1.28.26 2.15.56 2.91.31.79.72 1.46 1.38 2.13.67.67 1.34 1.08 2.13 1.38.76.3 1.64.5 2.91.56C8.33 23.99 8.74 24 12 24s3.67-.02 4.95-.07c1.28-.06 2.15-.26 2.91-.56.79-.31 1.46-.72 2.13-1.38.67-.67 1.08-1.34 1.38-2.13.3-.76.5-1.64.56-2.91.06-1.28.07-1.69.07-4.95s-.02-3.67-.07-4.95c-.06-1.28-.26-2.15-.56-2.91-.31-.79-.72-1.46-1.38-2.13-.67-.67-1.34-1.08-2.13-1.38-.76-.3-1.64-.5-2.91-.56C15.67.02 15.26 0 12 0zm0 5.84a6.16 6.16 0 1 0 0 12.32 6.16 6.16 0 0 0 0-12.32zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm7.85-10.4a1.44 1.44 0 1 1-2.88 0 1.44 1.44 0 0 1 2.88 0z" />
  </svg>
);

const YouTubeGlyph: SocialGlyph = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden focusable="false">
    <path d="M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3.02 3.02 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3.02 3.02 0 0 0 2.12 2.14c1.88.5 9.38.5 9.38.5s7.5 0 9.38-.5a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81zM9.55 15.57V8.43L15.82 12l-6.27 3.57z" />
  </svg>
);

/** Glyph per social label. An unmapped label degrades to its initial. */
const SOCIAL_GLYPHS: Record<string, SocialGlyph> = {
  LinkedIn: LinkedInGlyph,
  Instagram: InstagramGlyph,
  YouTube: YouTubeGlyph,
};

/**
 * One subject per column and never more than nine links, so no list runs off
 * on its own. Labels are short enough to stay on one line at every width.
 */
export const columns: { title: string; links: { href: string; label: string; tag?: "soon" | "beta" }[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/#categories", label: "What it watches" },
      { href: "/#how-it-works", label: "How it works" },
      { href: "/ask-kavo", label: "Ask Kavo", tag: "beta" },
      { href: "/site-audit", label: "Site Audit" },
      { href: "/ai-blog-writer", label: "AI Blog Writer" },
      { href: "/ai-website-insights", label: "AI Insights" },
      { href: "/#client-reports", label: "Client reports" },
      { href: "/preview", label: "Dashboard preview" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Get MyKavo",
    links: [
      { href: "/platforms", label: "All platforms" },
      { href: "/wordpress-plugin", label: "WordPress plugin" },
      { href: "/chrome-extension", label: "Chrome extension" },
      { href: "/android-app", label: "Android app" },
      { href: "/shopify-app", label: "Shopify app", tag: "soon" },
      { href: "/ai-connector", label: "AI connector" },
      { href: "/whats-new-on-mykavo", label: "What's new" },
    ],
  },
  {
    title: "Free tools",
    links: [
      ...popularTools().map((t) => ({ href: toolHref(t.slug), label: t.name })),
      { href: TOOLS_HUB_PATH, label: `All ${TOOLS.length} free tools` },
    ],
  },
  {
    title: "Solutions",
    links: [
      { href: "/visual-regression-testing", label: "Visual regression testing" },
      { href: "/seo-monitoring", label: "SEO monitoring" },
      { href: "/website-content-monitoring", label: "Content monitoring" },
      { href: "/website-monitoring-for-wordpress", label: "For WordPress" },
      { href: "/website-monitoring-for-shopify", label: "For Shopify" },
      { href: "/website-monitoring-for-webflow", label: "For Webflow" },
      { href: "/compare", label: "Compare tools" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/blog", label: "Blog" },
      { href: "/docs", label: "Documentation" },
      { href: "/docs/getting-started/quick-start", label: "Quick start" },
      { href: "/video-tutorials", label: "Video tutorials" },
      { href: "/guides/how-to-monitor-website-changes", label: "Monitor website changes" },
      { href: "/guides/website-monitoring-checklist", label: "Monitoring checklist" },
      { href: "/guides/website-maintenance-checklist", label: "Maintenance checklist" },
      { href: "/guides/website-deployment-checklist", label: "Deployment checklist" },
    ],
  },
  {
    title: "Alternatives",
    links: [
      { href: "/alternatives/jasper-alternative", label: "Jasper alternative" },
      { href: "/alternatives/surfer-seo-alternative", label: "Surfer SEO alternative" },
      { href: "/alternatives/visualping-alternative", label: "Visualping alternative" },
      { href: "/alternatives/hexometer-alternative", label: "Hexometer alternative" },
      { href: "/alternatives/distill-alternative", label: "Distill alternative" },
      { href: "/alternatives/hexowatch-alternative", label: "Hexowatch alternative" },
      { href: "/alternatives", label: "All comparisons" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/demo", label: "Book a demo" },
      { href: "/services", label: "Services" },
      { href: "/products", label: "Our products" },
      { href: "/partners", label: "Partner program" },
      { href: "/brand", label: "Brand assets" },
      { href: "/write-for-us", label: "Write for us" },
      { href: "/support", label: "Support" },
      { href: "/contact", label: "Contact" },
    ],
  },
];

export const legal = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/cookies", label: "Cookie Policy" },
];

/**
 * Light footer with link columns, closing on a giant half-clipped gold
 * wordmark (ballpark/branch-style) - the brand as the final beat of the page.
 */
export function LandingFooter() {
  return (
    <footer className="overflow-hidden border-t border-black/10 bg-[#F3F1E6]">
      <div className="mx-auto max-w-7xl px-5 pt-16 lg:px-8">
        <div className="flex flex-col gap-7 border-b border-black/10 pb-10 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link prefetch={false} href="/" aria-label="MyKavo home" className="inline-flex items-center gap-2.5">
              <LogoMark size={28} />
              <span className="text-lg font-semibold tracking-tight text-[#151515]">MyKavo</span>
            </Link>
            <p className="mt-3 text-[15px] leading-6 text-[#151515]">{site.tagline}</p>
            <p className="text-[13px] leading-6 text-[#6B6B60]">Website monitoring and an AI site engineer, in one place.</p>
          </div>

            {/* Socials in the v4 language: ink border + offset shadow, gold on
                hover, shadow collapsing as the tile presses into the page. */}
            {socials.length > 0 && (
              <ul className="flex shrink-0 items-center gap-2.5">
                {socials.map((social) => {
                  const Glyph = SOCIAL_GLYPHS[social.label];
                  return (
                    <li key={social.label}>
                      <a
                        href={social.href}
                        target="_blank"
                        rel="me noopener noreferrer"
                        aria-label={`MyKavo on ${social.label}`}
                        title={`MyKavo on ${social.label}`}
                        className="inline-flex size-10 items-center justify-center rounded-xl border border-[#151515] bg-[#FBFAF3] text-[#151515] shadow-[3px_3px_0_#151515] transition-all hover:-translate-y-0.5 hover:bg-[#FFD400] hover:shadow-[5px_5px_0_#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] active:translate-y-0 active:shadow-[1px_1px_0_#151515]"
                      >
                        {Glyph ? (
                          <Glyph className="size-4.5" />
                        ) : (
                          <span aria-hidden className="text-[13px] font-semibold">
                            {social.label.charAt(0)}
                          </span>
                        )}
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
        </div>

        {/* Two, then four, then all seven side by side, each as wide as its
            longest label, so the gaps between them stay even. In the grids the
            last list takes two places, so no row ends in a gap. */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-10 pt-10 sm:gap-x-6 md:grid-cols-4 md:gap-x-4 lg:gap-x-6 xl:flex xl:justify-between">
          {columns.map((col) => (
            <nav key={col.title} aria-label={col.title} className="group/col last:col-span-2">
              <h3 className="mb-4 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#6B6B60]">
                {col.title}
              </h3>
              <ul className="space-y-3 group-last/col:grid group-last/col:grid-flow-col group-last/col:grid-cols-2 group-last/col:grid-rows-5 group-last/col:gap-x-3 group-last/col:gap-y-3 group-last/col:space-y-0 sm:group-last/col:gap-x-6 md:group-last/col:gap-x-4 lg:group-last/col:gap-x-6 xl:group-last/col:block xl:group-last/col:space-y-3">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link
                      href={l.href}
                      // Dozens of footer links, all in view at the bottom of
                      // every page: prefetching them cost every visitor
                      // hundreds of KB for pages they rarely open.
                      prefetch={false}
                      className="inline-flex items-center gap-2 text-sm leading-5 text-[#151515]/75 transition-colors hover:text-[#151515] xl:whitespace-nowrap"
                    >
                      {l.label}
                      {l.tag === "soon" && (
                        <span className="rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#151515]">
                          Soon
                        </span>
                      )}
                      {l.tag === "beta" && (
                        <span className="rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#151515]">
                          Beta
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-14 flex flex-col items-center justify-between gap-3 border-t border-black/10 pt-6 text-[13px] text-[#6B6B60] md:flex-row">
          <p>© {currentYear()} MyKavo. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            {legal.map((l) => (
              <Link key={l.href} prefetch={false} href={l.href} className="underline-offset-2 transition-colors hover:text-[#151515] hover:underline">
                {l.label}
              </Link>
            ))}
            <CookieSettingsButton className="underline-offset-2 transition-colors hover:text-[#151515] hover:underline" />
          </div>
        </div>

        {/* Giant clipped wordmark - the final beat */}
        <div aria-hidden className="pointer-events-none mt-10 h-[13vw] min-h-20 select-none overflow-hidden">
          <p
            className="text-center font-semibold leading-none tracking-[-0.04em] text-[#FFD400]"
            style={{
              fontSize: "clamp(96px, 19vw, 300px)",
              WebkitTextStroke: "2px #151515",
              textShadow: "6px 6px 0 rgba(21,21,21,0.12)",
            }}
          >
            MyKavo
          </p>
        </div>
      </div>
    </footer>
  );
}

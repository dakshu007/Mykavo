import { livePostWhere } from "@/lib/blog-schedule";
import type { MetadataRoute } from "next";
import { prisma } from "@mykavo/database";
import { site } from "@/config/site";
import { TOOLS, TOOLS_HUB_PATH, toolHref } from "@/config/tools";
import { ALTERNATIVES, PAGES_UPDATED_ON } from "@/config/alternatives";
import { WRITER_PAGES } from "@/config/ai-writer";
import { DOC_SECTIONS, allDocArticles } from "@/config/docs";
import { embedUrl, getTutorialVideos, watchPath } from "@/lib/youtube";
import { videoSitemapDescription, xmlEscape } from "@/lib/seo/video-sitemap";

// Regenerated at most once an hour, so newly published blog posts appear
// without a redeploy but crawlers do not run a function on every fetch.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const routes = [
    "",
    "/pricing",
    "/ask-kavo",
    TOOLS_HUB_PATH,
    ...TOOLS.map((t) => toolHref(t.slug)),
    "/preview",
    "/about",
    "/support",
    "/contact",
    "/privacy",
    "/terms",
    "/cookies",
    "/visual-regression-testing",
    "/seo-monitoring",
    "/best-website-monitoring-tools",
    "/website-content-monitoring",
    "/website-monitoring-for-wordpress",
    "/platforms",
    "/wordpress-plugin",
    "/chrome-extension",
    "/shopify-app",
    "/android-app",
    "/brand",
    "/site-audit",
    "/ai-website-insights",
    // The AI Writer cluster: /ai-blog-writer and its keyword pages.
    ...WRITER_PAGES.map((p) => p.path),
    "/ai-assistants",
    "/ai-connector",
    "/black-friday",
    "/whats-new-on-mykavo",
    "/website-monitoring-for-shopify",
    "/website-monitoring-for-webflow",
    "/guides/how-to-monitor-website-changes",
    "/guides/website-monitoring-checklist",
    "/guides/website-maintenance-checklist",
    "/guides/website-deployment-checklist",
    "/blog",
    "/compare",
    "/compare/uptime-monitoring",
    "/compare/visual-change-detection",
    "/compare/seo-crawlers",
    "/demo",
    "/write-for-us",
    "/partners",
    "/products",
    "/services",
    "/partners/agency",
    "/partners/tech",
    "/alternatives",
    "/docs",
    // Generated rather than listed: a docs set that grows faster than its
    // sitemap entry is a docs set search engines only half know about.
    ...ALTERNATIVES.map((a) => `/alternatives/${a.slug}`),
    ...DOC_SECTIONS.map((s) => `/docs/${s.slug}`),
    ...allDocArticles().map(({ section, article }) => `/docs/${section.slug}/${article.slug}`),
  ];
  // Comparison and alternative pages carry the date they last changed
  // (shown on the page too), so crawlers and AI engines see fresh facts.
  const COMPARISON_ROUTES = ["/compare/uptime-monitoring", "/compare/visual-change-detection", "/compare/seo-crawlers"];
  const comparisonsUpdated = new Date(`${PAGES_UPDATED_ON.iso}T00:00:00Z`);
  const comparisonRoutes = new Set([
    "/compare",
    ...COMPARISON_ROUTES,
    "/alternatives",
    ...ALTERNATIVES.map((a) => `/alternatives/${a.slug}`),
  ]);
  const isComparison = (route: string) => comparisonRoutes.has(route);
  // Key pages carry the date their title or copy last changed, so the daily
  // IndexNow run and search crawlers re-read them. Update when they change.
  const KEY_PAGES_UPDATED: Record<string, string> = { "": "2026-11-23", "/pricing": "2026-11-23" };
  const lastModifiedFor = (route: string): Date | undefined => {
    if (KEY_PAGES_UPDATED[route]) return new Date(`${KEY_PAGES_UPDATED[route]}T00:00:00Z`);
    return isComparison(route) ? comparisonsUpdated : undefined;
  };
  const entries: MetadataRoute.Sitemap = routes.map((route) => {
    const lastModified = lastModifiedFor(route);
    return {
      url: `${site.url}${route}`,
      ...(lastModified ? { lastModified } : {}),
      changeFrequency: "weekly" as const,
      priority: route === "" ? 1 : 0.8,
    };
  });

  // Listed only once the channel has a video: until then the page is
  // noindexed, and a noindexed URL in the sitemap is a Search Console error.
  const videos = await getTutorialVideos();
  if (videos.length > 0) {
    entries.push({ url: `${site.url}/video-tutorials`, changeFrequency: "weekly", priority: 0.7 });
  }
  // One watch page per video, each carrying its video:video entry. Next
  // writes these fields into the XML as they are, so they are escaped here.
  for (const v of videos) {
    entries.push({
      url: `${site.url}${watchPath(v.slug)}`,
      lastModified: v.publishedAt,
      changeFrequency: "monthly",
      priority: 0.6,
      videos: [
        {
          title: xmlEscape(v.title),
          thumbnail_loc: xmlEscape(v.thumbnail),
          description: xmlEscape(videoSitemapDescription(v.title, v.description)),
          player_loc: xmlEscape(embedUrl(v.id)),
          publication_date: v.publishedAt,
          family_friendly: "yes",
        },
      ],
    });
  }

  const { posts, authors } = await loadBlogEntries();
  for (const post of posts) {
    entries.push({
      url: `${site.url}/blog/${post.slug}`,
      lastModified: post.updatedAt,
      changeFrequency: "monthly",
      priority: 0.7,
    });
  }
  for (const a of authors) {
    entries.push({
      url: `${site.url}/blog/author/${a.slug}`,
      lastModified: a.updatedAt,
      changeFrequency: "monthly",
      priority: 0.5,
    });
  }

  return entries;
}

interface DatedSlug {
  slug: string;
  updatedAt: Date;
}

/**
 * Every live post and author. A database hiccup used to drop them all, so
 * search engines were told for an hour that two thirds of the site was gone.
 * Now it is tried again, and if it still fails the refresh fails too: Next
 * keeps serving the last good sitemap. Only a build without a database is
 * allowed to go on without them.
 */
async function loadBlogEntries(): Promise<{ posts: DatedSlug[]; authors: DatedSlug[] }> {
  for (let attempt = 1; ; attempt++) {
    try {
      const posts = await prisma.blogPost.findMany({
        where: livePostWhere(),
        select: { slug: true, updatedAt: true },
        orderBy: { publishedAt: "desc" },
      });
      const authors = await prisma.blogAuthor.findMany({ select: { slug: true, updatedAt: true } });
      return { posts, authors };
    } catch (err) {
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
        continue;
      }
      if (process.env.NEXT_PHASE === "phase-production-build") return { posts: [], authors: [] };
      throw err;
    }
  }
}

import { livePostWhere } from "@/lib/blog-schedule";
import { freshPost } from "@/lib/fresh-year";
import type { Metadata } from "next";
import { withSocial } from "@/lib/social-metadata";
import Link from "next/link";
import { BlogCta } from "@/components/blog/blog-cta";
import { PenLine, Rss } from "lucide-react";
import { prisma } from "@mykavo/database";
import { LandingNav } from "@/components/landing/nav";
import { HolidayOffer } from "@/components/seasonal/holiday-offer";
import { LandingFooter } from "@/components/landing/footer";
import { card, eyebrow, fontSans, fontDisplay } from "@/components/landing/style";
import { readingMinutesForWords } from "@/components/blog/blocks";
import { BlogIndexList, type BlogTopic } from "@/components/blog/blog-index-list";
import { authorNameResolver } from "@/lib/blog-authors-server";
import { displayTags } from "@/lib/blog-display";
import { blogIndexGraph, breadcrumbList, jsonLdScript } from "@/lib/seo/structured-data";

// Cached and served from the CDN, regenerated at most every 15 minutes.
// Publishing, editing or deleting a post from the dashboard revalidates it on
// the spot (lib/blog-revalidate.ts), so new posts still appear immediately;
// the timer covers scheduled posts going live and the first regeneration
// after a deploy (see livePosts), so a scheduled post shows up here within
// 15 minutes. It was 30 seconds, which ran a Netlify Function up to 2,880
// times a day; egress is kept down by never reading content.
// This page used to be force-dynamic, and every click on "Blog" waited on a
// cold serverless function and the database - several seconds of nothing.
export const revalidate = 900;

export const metadata: Metadata = withSocial({
  title: "Blog",
  description:
    "Guides and practical notes on website change detection, regression monitoring, SEO health, and keeping client websites working - from the MyKavo team.",
  alternates: {
    canonical: "/blog",
    types: { "application/rss+xml": "/blog/feed.xml" },
  },
});

const dateFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
});

/**
 * The topics worth offering as filters: every displayable tag, grouped
 * case-insensitively (first spelling wins), most-used first. A topic with a
 * single post is still a topic once there are few of them; the list is
 * capped so the row stays one glance long.
 */
function topicsOf(posts: readonly { tags: readonly string[] }[]): BlogTopic[] {
  const byKey = new Map<string, BlogTopic>();
  for (const post of posts) {
    for (const tag of displayTags(post.tags)) {
      const key = tag.toLowerCase();
      const hit = byKey.get(key);
      if (hit) hit.count += 1;
      else byKey.set(key, { label: tag, count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, 7);
}

/**
 * Live posts, plus whether they could not be read. `unavailable` is true only
 * during `next build`: Netlify keeps DATABASE_URL out of the build, so the
 * prerendered copy of this page has no posts. It says "loading" rather than
 * "no posts yet", regenerates on the first visit after 30 seconds, and the
 * deploy workflow makes that first visit itself right after going live.
 */
async function livePosts() {
  const query = async () => {
    const now = new Date();
    // No `content`: the cards only need a read time, and the full text of
    // every post (~1 MB) was being downloaded for it on each regeneration.
    // Postgres counts the words instead - same rule as readingTimeMinutes.
    const [posts, counts] = await Promise.all([
      prisma.blogPost.findMany({
        where: livePostWhere(now),
        orderBy: { publishedAt: "desc" },
        select: {
          slug: true,
          title: true,
          excerpt: true,
          authorName: true,
          publishedAt: true,
          tags: true,
        },
      }),
      prisma.$queryRaw<Array<{ slug: string; words: number }>>`
        SELECT slug,
          CASE WHEN content ~ '[^[:space:]]'
            THEN cardinality(array_remove(string_to_array(translate(content, E'\\n\\r\\t', '   '), ' '), ''))
            ELSE 0 END AS words
        FROM blog_post
        WHERE status = 'PUBLISHED' AND "publishedAt" <= ${now}
      `,
    ]);
    const words = new Map(counts.map((c) => [c.slug, Number(c.words)]));
    return posts.map((post) => ({ ...freshPost(post), words: words.get(post.slug) ?? 0 }));
  };
  try {
    return { posts: await query(), unavailable: false };
  } catch (err) {
    // This page is prerendered during `next build`. If the database is out of
    // reach from the build machine, ship the page and let the first visit
    // regenerate it, rather than failing the whole deploy. At runtime a
    // database error still surfaces as an error - never as an empty blog.
    if (process.env.NEXT_PHASE === "phase-production-build") {
      console.warn("[blog] database not available at build time; /blog fills in on its first regeneration");
      return { posts: [], unavailable: true };
    }
    throw err;
  }
}

export default async function BlogIndexPage() {
  const { posts, unavailable } = await livePosts();

  // Serialized for the client list - dates preformatted so SSR and the
  // visitor's browser render the same label regardless of timezone.
  const displayAuthor = await authorNameResolver();
  const indexPosts = posts.map((post) => ({
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    authorName: displayAuthor(post.authorName),
    publishedAtIso: post.publishedAt?.toISOString() ?? null,
    publishedAtLabel: post.publishedAt ? dateFormat.format(post.publishedAt) : null,
    readMinutes: readingMinutesForWords(post.words),
    tags: displayTags(post.tags),
  }));
  const topics = topicsOf(posts);

  return (
    <div className={`${fontSans} min-h-svh bg-[#FBFAF3] text-[#151515] antialiased`}>
      {/* Blog + ItemList: answer engines get the whole post inventory from one
          fetch instead of having to crawl every card to discover it. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(blogIndexGraph(posts)) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(breadcrumbList([{ name: "Blog", path: "/blog" }])),
        }}
      />
      <LandingNav />
      <main className="mx-auto w-full max-w-[1440px] px-5 pb-24 pt-28 sm:pt-32 lg:px-8">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <p className={`${eyebrow} mb-4`}>{"// blog //"}</p>
          <h1 className={`${fontDisplay} text-4xl leading-[1.05] tracking-[-0.01em] sm:text-[56px]`}>
            Notes on keeping{" "}
            <span className="relative inline-block whitespace-nowrap">
              <span aria-hidden className="absolute inset-x-[-4px] bottom-[6%] top-[14%] -rotate-1 rounded-md bg-[#FFD400]" />
              <span className="relative">websites working.</span>
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-[15px] leading-7 text-[#6B6B60]">
            Practical guides on change detection, WordPress and deploy regressions, and SEO
            health - from watching websites break, and catching it before anyone notices.
          </p>
          <p className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] text-[#6B6B60]">
            <span>
              {posts.length} {posts.length === 1 ? "guide" : "guides"}
            </span>
            <span aria-hidden>·</span>
            <Link prefetch={false}
              href="/blog/feed.xml"
              className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-[#151515]"
            >
              <Rss className="size-3.5" aria-hidden /> RSS feed
            </Link>
          </p>
        </div>

        {/* Christmas only (renders nothing outside the live offer). */}
        <HolidayOffer variant="banner" placement="blog_index" />

        {posts.length === 0 ? (
          <div className={`${card} mx-auto flex max-w-xl flex-col items-center px-6 py-16 text-center shadow-[5px_5px_0_#FFD400]`}>
            <PenLine className="mb-4 size-7 text-[#151515]" aria-hidden />
            <h2 className={`${fontDisplay} text-2xl text-[#151515]`}>
              {unavailable ? "The latest guides are loading." : "No posts yet."}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-6 text-[#6B6B60]">
              {unavailable
                ? "Refresh in a moment to see every guide."
                : "We're writing our first guides on website change monitoring. Check back soon - or start monitoring in the meantime."}
            </p>
            <Link prefetch={false}
              href="/signup"
              className="mt-7 rounded-full border border-[#151515] bg-[#FFD400] px-6 py-3 text-sm font-semibold text-[#151515] shadow-[3px_3px_0_#151515] transition-colors hover:bg-[#ffe14d]"
            >
              Start Monitoring Free
            </Link>
          </div>
        ) : (
          <BlogIndexList posts={indexPosts} topics={topics} />
        )}
        <div className="mx-auto mt-16 max-w-5xl">
          <BlogCta showMorePosts={false} />
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}

import type { Metadata } from "next";
import { noBreakHyphens, splitTitle } from "@/lib/blog-title";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { BlogCta } from "@/components/blog/blog-cta";
import { GoogleButton } from "@/components/landing/google-cta";
import { ShareButtons } from "@/components/blog/share-buttons";
import { WriteForUsBox } from "@/components/blog/write-for-us-box";
import { ReadingProgress } from "@/components/blog/reading-progress";
import { PostTool } from "@/components/blog/post-tool";
import { BlogStickyCta } from "@/components/blog/blog-sticky-cta";
import { avatarSrc } from "@/lib/blog-authors";
import { resolveAuthor } from "@/lib/blog-authors-server";
import { AuthorBox } from "@/components/blog/author-box";
import { displayTags, showUpdated } from "@/lib/blog-display";
import { toolForPost } from "@/lib/blog-tools";
import { SummarizeWithAi } from "@/components/blog/summarize-with-ai";
import { livePostWhere } from "@/lib/blog-schedule";
import { prisma } from "@mykavo/database";
import { LandingNav } from "@/components/landing/nav";
import { LandingFooter } from "@/components/landing/footer";
import { fontSans, fontDisplay, gold } from "@/components/landing/style";
import { collectFaqItems, freshenPost, parsePost, readingTimeMinutes } from "@/components/blog/blocks";
import { PostContent, PostTocMobile, PostTocRail } from "@/components/blog/post-content";
import { AiOverview } from "@/components/blog/ai-overview";
import { HolidayOffer } from "@/components/seasonal/holiday-offer";
import { AudioPlayer, type AudioChapter } from "@/components/blog/audio-player";
import { buildNarration } from "@mykavo/shared/blog-narration";
import { MonitorUrlCta } from "@/components/cta/monitor-url-cta";
import { WordpressPluginCta } from "@/components/cta/wordpress-plugin-cta";
import { isContentTopic } from "@/lib/content-topic";
import { AiWriterCta, AiWriterRailCta } from "@/components/cta/ai-writer-cta";
import { isWordpressTopic } from "@/lib/wordpress-topic";
import { freshPost } from "@/lib/fresh-year";
import { site } from "@/config/site";
import { ORGANIZATION_ID, breadcrumbList, jsonLdScript } from "@/lib/seo/structured-data";

// Cached per slug on first visit and served from the CDN after that,
// regenerated at most once an hour (fewer metered function runs); dashboard edits revalidate it on the
// spot (lib/blog-revalidate.ts). Was force-dynamic: every visit rendered from
// scratch on a serverless function, often a cold one.
export const revalidate = 3600;

// No slugs at build time - each page is rendered on its first request and
// then cached. Unknown slugs still 404 (notFound below).
export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  return [];
}

type Params = { params: Promise<{ slug: string }> };

const dateFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
});

/**
 * Up to three other published posts for "Keep reading": posts sharing a tag
 * first, then the most recent. Internal links between posts help readers
 * and crawlers alike find the rest of the blog.
 */
async function getRelatedPosts(post: { id: string; tags: string[] }) {
  const select = { id: true, slug: true, title: true, excerpt: true } as const;
  const tagged =
    post.tags.length > 0
      ? await prisma.blogPost.findMany({
          where: { ...livePostWhere(), id: { not: post.id }, tags: { hasSome: post.tags } },
          select,
          orderBy: { publishedAt: "desc" },
          take: 3,
        })
      : [];
  if (tagged.length >= 3) return tagged.map((p) => freshPost(p));
  const recent = await prisma.blogPost.findMany({
    where: { ...livePostWhere(), id: { notIn: [post.id, ...tagged.map((p) => p.id)] } },
    select,
    orderBy: { publishedAt: "desc" },
    take: 3 - tagged.length,
  });
  return [...tagged, ...recent].map((p) => freshPost(p));
}

/**
 * The post's narration, only while it still reads the post's current text:
 * after an edit the worker narrates it again, and until then no player.
 */
async function getPostAudio(
  post: { id: string; title: string; authorName: string; content: string },
  headings: ReadonlyArray<{ text: string; id: string; depth: number }>,
) {
  const audio = await prisma.blogAudio
    .findUnique({
      where: { postId: post.id },
      // Everything but the timeline, which only listeners load.
      select: {
        status: true,
        storageKey: true,
        durationMs: true,
        narrationHash: true,
        chapters: true,
        peaks: true,
        timelineVersion: true,
      },
    })
    .catch(() => null);
  if (!audio || audio.status !== "ready" || !audio.storageKey || audio.durationMs <= 0) return null;
  if (audio.narrationHash !== buildNarration(post).hash) return null;

  const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const byText = new Map(headings.filter((h) => h.depth === 2).map((h) => [normalize(h.text), h.id]));
  const rawChapters = Array.isArray(audio.chapters) ? audio.chapters : [];
  const chapters: AudioChapter[] = rawChapters.flatMap((c) => {
    if (!c || typeof c !== "object" || Array.isArray(c)) return [];
    const { title, startMs } = c as { title?: unknown; startMs?: unknown };
    if (typeof title !== "string" || typeof startMs !== "number") return [];
    return [{ title, startMs, headingId: byText.get(normalize(title)) ?? null }];
  });
  const peaks = (Array.isArray(audio.peaks) ? audio.peaks : []).filter(
    (v): v is number => typeof v === "number",
  );
  const name = audio.storageKey.slice(audio.storageKey.lastIndexOf("/") + 1);
  return {
    src: `/api/blog-audio/${name}`,
    timelineSrc: audio.timelineVersion > 0 ? `/api/blog-audio/${name.replace(/\.mp3$/, ".json")}` : null,
    durationMs: audio.durationMs,
    chapters,
    peaks,
  };
}

/** ISO 8601 duration for schema.org, e.g. PT12M41S. */
function isoDuration(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return `PT${m > 0 ? `${m}M` : ""}${sec}S`;
}

/**
 * Only live posts are visible publicly - drafts and scheduled posts 404.
 * Wrapped in cache() so generateMetadata and the page share one database
 * read per render instead of each fetching the full post (database egress).
 */
const getPublishedPost = cache(async (slug: string) => {
  return prisma.blogPost.findFirst({
    where: { slug, ...livePostWhere() },
  });
});

/**
 * Escape "<" so post-authored text (e.g. "</script>") can't terminate the
 * script element - JSON.stringify alone does not prevent this.
 */
// Escaping now lives in lib/seo/structured-data alongside the schema builders.

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const stored = await getPublishedPost(slug);
  if (!stored) return {};
  const post = freshPost(stored);

  const title = post.seoTitle ?? post.title;
  const description = post.seoDescription ?? post.excerpt ?? undefined;
  const keywords = [post.primaryKeyword, post.secondaryKeyword, ...post.tags].filter(
    (keyword): keyword is string => Boolean(keyword),
  );
  return {
    title,
    description,
    keywords: keywords.length > 0 ? keywords : undefined,
    // The Markdown copy, for AI assistants that read plain text.
    alternates: { canonical: `/blog/${post.slug}`, types: { "text/markdown": `/blog/${post.slug}.md` } },
    openGraph: {
      type: "article",
      title,
      description,
      url: `${site.url}/blog/${post.slug}`,
      publishedTime: post.publishedAt?.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
    },
    // Without this, X shows the site's general title. No picture is named, so
    // Next.js repeats the share card's own address: a second address meant the
    // server drew the same picture twice.
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function BlogPostPage({ params }: Params) {
  const { slug } = await params;
  const stored = await getPublishedPost(slug);
  if (!stored) notFound();
  // Evergreen years move on for readers; the narration check below still
  // compares the text as stored, which is what was read aloud.
  const post = freshPost(stored);

  const related = await getRelatedPosts(post).catch(() => []);
  const parsed = parsePost(stored.content);
  const { segments, headings } = freshenPost(parsed);
  const faqItems = collectFaqItems(segments);
  const readMinutes = readingTimeMinutes(post.content);
  const audio = await getPostAudio(stored, parsed.headings);
  const showTocRail = headings.length >= 2;
  const author = await resolveAuthor(post.authorName);
  const authorName = author?.name ?? post.authorName;
  const authorInitial = authorName.trim().charAt(0).toUpperCase() || "M";
  const tags = displayTags(post.tags);
  const updated = showUpdated(post.publishedAt, post.updatedAt);
  const tool = toolForPost(post);
  // WordPress readers get the plugin pitch instead of the generic sign-up box.
  const wordpressPost = isWordpressTopic(post.slug, post.title, post.primaryKeyword, post.tags);
  // Keyword and blogging posts pitch the AI Keywords & Blog Writer instead.
  const contentPost = !wordpressPost && isContentTopic(post.slug, post.title, post.primaryKeyword);
  const postUrl = `${site.url}/blog/${post.slug}`;
  const shareImage = `${postUrl}/opengraph-image`;

  const jsonLdKeywords = [post.primaryKeyword, post.secondaryKeyword, ...post.tags]
    .filter((keyword): keyword is string => Boolean(keyword))
    .join(", ");
  // Every published post gets the full treatment automatically - nothing here
  // is per-post configuration. wordCount and timeRequired tell answer engines
  // this is substantive rather than thin content; `image` is required for
  // Google's article rich results and falls back to the site OG image so a
  // post is never disqualified for lacking one; articleSection carries the
  // post's own tags; isAccessibleForFree tells crawlers there is no paywall.
  const wordCount = post.content.trim().split(/\s+/).filter(Boolean).length;
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.seoDescription ?? post.excerpt ?? undefined,
    ...(post.excerpt ? { abstract: post.excerpt } : {}),
    datePublished: post.publishedAt?.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    // A real, verifiable person where there is one (E-E-A-T); the
    // organisation for team posts - never a Person named "MyKavo Team".
    author: author
      ? {
          "@type": "Person",
          // The author page's Person node, so every post links to one person.
          "@id": `${author.url}#person`,
          name: author.name,
          ...(author.role ? { jobTitle: author.role } : {}),
          ...(author.bio ? { description: author.bio } : {}),
          url: author.url,
          worksFor: { "@id": ORGANIZATION_ID },
          ...(author.image ? { image: author.image } : {}),
          ...(author.links.length > 0 ? { sameAs: author.links.map((l) => l.href) } : {}),
        }
      : { "@type": "Organization", "@id": ORGANIZATION_ID, name: site.name, url: site.url },
    publisher: {
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: site.name,
      url: site.url,
      logo: { "@type": "ImageObject", url: `${site.url}/icon.png` },
    },
    mainEntityOfPage: { "@type": "WebPage", "@id": `${site.url}/blog/${post.slug}` },
    url: `${site.url}/blog/${post.slug}`,
    image: [shareImage],
    inLanguage: "en",
    isAccessibleForFree: true,
    wordCount,
    timeRequired: `PT${Math.max(1, readMinutes)}M`,
    isPartOf: { "@type": "Blog", "@id": `${site.url}/blog#blog` },
    ...(post.tags.length > 0 ? { articleSection: post.tags } : {}),
    ...(jsonLdKeywords ? { keywords: jsonLdKeywords } : {}),
    ...(audio
      ? {
          audio: {
            "@type": "AudioObject",
            name: `${post.title} (audio)`,
            description: "The article read aloud by an AI narrator.",
            contentUrl: `${site.url}${audio.src}`,
            encodingFormat: "audio/mpeg",
            duration: isoDuration(audio.durationMs),
            inLanguage: "en",
          },
        }
      : {}),
  };

  const breadcrumbJsonLd = breadcrumbList([
    { name: "Blog", path: "/blog" },
    { name: post.title, path: `/blog/${post.slug}` },
  ]);

  const faqJsonLd =
    faqItems.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqItems.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: { "@type": "Answer", text: item.answer },
          })),
        }
      : null;

  return (
    <div className={`${fontSans} min-h-svh bg-[#FBFAF3] text-[#151515] antialiased`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(articleJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdScript(faqJsonLd) }}
        />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbJsonLd) }}
      />
      <LandingNav />
      <ReadingProgress />
      <main>
        {/* Hero band on the warm paper canvas */}
        <section className="mx-auto w-full max-w-[1440px] px-5 pb-10 pt-28 sm:pt-32 lg:px-8">
          {/* Back to the index. The arrow slides out left and a fresh one
              slides in from the right on hover - CSS only, still a plain link,
              and motion-reduce keeps it static. */}
          <Link prefetch={false}
            href="/blog"
            className="group inline-flex items-center gap-2.5 rounded-full border border-[#151515]/15 bg-white/80 py-1.5 pl-1.5 pr-4 text-sm font-semibold text-[#151515] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#151515] hover:shadow-[3px_3px_0_#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] active:translate-y-0 active:shadow-[1px_1px_0_#151515] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
          >
            <span className="relative flex size-8 items-center justify-center overflow-hidden rounded-full bg-[#151515] text-[#FFD400] transition-colors duration-200 group-hover:bg-[#FFD400] group-hover:text-[#151515]">
              <ArrowLeft
                className="size-4 transition-transform duration-300 ease-out group-hover:-translate-x-[180%] motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
                aria-hidden
              />
              <ArrowLeft
                className="absolute size-4 translate-x-[180%] transition-transform duration-300 ease-out group-hover:translate-x-0 motion-reduce:hidden"
                aria-hidden
              />
            </span>
            All posts
          </Link>
          <div className="mx-auto mt-6 max-w-3xl text-center">
            <span
              style={{ backgroundColor: gold }}
              className="inline-flex items-center rounded-full border border-black/15 px-3 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#151515]"
            >
              Blog
            </span>
            <h1
              className={`${fontDisplay} mt-4 text-[34px] leading-[1.08] tracking-[-0.01em] text-[#151515] sm:text-5xl lg:text-[54px]`}
            >
              {(() => {
                // A trailing "(...)" goes on its own line, unbroken.
                const { main, aside } = splitTitle(post.title);
                return aside ? (
                  <>
                    {main}{" "}
                    <span className="mt-1 block">{noBreakHyphens(aside)}</span>
                  </>
                ) : (
                  post.title
                );
              })()}
            </h1>
            <p className="mt-5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-sm text-[#6B6B60]">
              {author?.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- small byline avatar
                <img
                  src={avatarSrc(author.image)}
                  alt=""
                  width={28}
                  height={28}
                  className="mr-1 size-7 rounded-full border border-[#151515] object-cover"
                />
              ) : (
                <span
                  aria-hidden
                  className="mr-1 flex size-7 items-center justify-center rounded-full border border-[#151515] bg-[#FFD400] text-[12px] font-bold text-[#151515]"
                >
                  {authorInitial}
                </span>
              )}
              By{" "}
              <a href="#author" className="font-medium text-[#151515] underline-offset-4 hover:underline">
                {authorName}
              </a>
              {post.publishedAt && (
                <>
                  <span aria-hidden>·</span>
                  <time dateTime={post.publishedAt.toISOString()}>
                    {dateFormat.format(post.publishedAt)}
                  </time>
                </>
              )}
              {updated && (
                <>
                  <span aria-hidden>·</span>
                  <span>
                    Updated{" "}
                    <time dateTime={post.updatedAt.toISOString()}>{dateFormat.format(post.updatedAt)}</time>
                  </span>
                </>
              )}
              <span aria-hidden>·</span>
              {readMinutes} min read
            </p>
            {tags.length > 0 && (
              <ul className="mt-3 flex flex-wrap justify-center gap-1.5">
                {tags.map((tag) => (
                  <li
                    key={tag}
                    className="rounded-full border border-[#151515]/15 bg-[#FFD400]/25 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#151515]"
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <GoogleButton size="md" from="blog:top" />
              <span className="text-[12.5px] text-[#6B6B60]">Free plan · No credit card required</span>
            </div>
          </div>
        </section>

        {/* Body: article + optional sticky ToC rail. The article and ToC keep
            theme-token cards (bg-card & friends) so the markdown typography
            stays readable in the visitor's light OR dark app theme. */}
        <section className="blog-reader mx-auto w-full max-w-[1440px] px-5 pb-20 lg:px-8">
          <div className="flex justify-center gap-10">
            <article className="w-full min-w-0 max-w-5xl">
              {/* The post's answer, stated up front - the excerpt, written as
                  a self-contained answer, is what AI answers and readers in
                  a hurry both want first. */}
              {audio && (
                <AudioPlayer
                  src={audio.src}
                  timelineSrc={audio.timelineSrc}
                  slug={post.slug}
                  title={post.title}
                  author={authorName}
                  artwork={shareImage}
                  durationMs={audio.durationMs}
                  chapters={audio.chapters}
                  peaks={audio.peaks}
                  className="mb-8"
                />
              )}
              {/* Christmas only: a one-line offer above the overview. */}
              <HolidayOffer variant="note" placement="blog_post_top" />
              <AiOverview answer={post.excerpt} takeaways={post.keyTakeaways} className="mb-6" />
              {/* Many readers get their answer from the overview and leave:
                  the next step sits right under it, about their own site. */}
              {wordpressPost ? (
                <WordpressPluginCta placement="blog:overview" className="mb-8" />
              ) : contentPost ? (
                <AiWriterCta placement="blog:overview" className="mb-8" />
              ) : (
                <MonitorUrlCta from="blog:overview" className="mb-8" />
              )}
              <SummarizeWithAi url={`${site.url}/blog/${post.slug}`} />
              {showTocRail && <PostTocMobile headings={headings} className="mb-6" />}
              <div
                data-post-body
                className="rounded-[28px] bg-card p-7 shadow-[0_20px_50px_rgba(38,54,115,0.12)] sm:p-10"
              >
                {/* The matched free tool sits mid-article, between sections:
                    readers who never reach the end still meet it. */}
                <PostContent
                  content={post.content}
                  fresh
                  midpoint={
                    tool ? (
                      <PostTool tool={tool} />
                    ) : contentPost ? (
                      <AiWriterCta
                        placement="blog:midpoint"
                        heading="Let MyKavo find the keywords and write the draft."
                        className="my-10"
                      />
                    ) : wordpressPost ? (
                      <WordpressPluginCta
                        placement="blog:midpoint"
                        heading="Update WordPress without the guesswork."
                        className="my-10"
                      />
                    ) : (
                      <MonitorUrlCta
                        from="blog:midpoint"
                        heading="Want this checked on your site, automatically?"
                        body="MyKavo watches the pages that matter on your website and emails you when something important changes or breaks, with before and after proof."
                        className="my-10"
                      />
                    )
                  }
                />
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <span className="text-sm font-semibold text-[#151515]">Share this post</span>
                <ShareButtons url={postUrl} title={post.title} />
              </div>

              {/* Author bio */}
              <aside
                id="author"
                aria-label="About the author"
                className="mt-8 scroll-mt-28 rounded-[28px] bg-card p-7 shadow-[0_20px_50px_rgba(38,54,115,0.12)] sm:p-8"
              >
                {author ? (
                  <AuthorBox author={author} showPageLink={author.url.includes("/blog/author/")} />
                ) : (
                  <AuthorBox
                    author={{
                      name: authorName,
                      role: null,
                      bio: "Team MyKavo - writing about website monitoring, SEO, and catching regressions before customers do.",
                      image: null,
                      url: `${site.url}/about`,
                      links: [],
                      highlights: [],
                    }}
                    showPageLink={false}
                  />
                )}
              </aside>

              <WriteForUsBox slug={post.slug} />

              {related.length > 0 && (
                <nav aria-label="Keep reading" className="mt-8">
                  <h2 className={`${fontDisplay} text-2xl text-[#151515]`}>Keep reading</h2>
                  <ul className="mt-4 grid gap-4 sm:grid-cols-3">
                    {related.map((r) => (
                      <li key={r.slug}>
                        <Link prefetch={false}
                          href={`/blog/${r.slug}`}
                          className="flex h-full flex-col rounded-2xl border border-black/10 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-[#151515] hover:shadow-[4px_4px_0_#FFD400]"
                        >
                          <span className="text-[15px] font-semibold leading-snug text-[#151515]">{r.title}</span>
                          {r.excerpt && (
                            <span className="mt-2 line-clamp-3 text-[13.5px] leading-6 text-[#6B6B60]">{r.excerpt}</span>
                          )}
                          <span className="mt-auto inline-flex items-center gap-1 pt-4 text-[13px] font-semibold text-[#151515]">
                            Read <ArrowRight className="size-3.5" aria-hidden />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              )}

              {/* End-of-post product CTA - see components/blog/blog-cta.tsx.
                  Keyword and blogging posts close on the SEO Blog Writer
                  pitch instead, matching their other CTAs. */}
              {contentPost ? (
                <AiWriterCta
                  placement="blog:end"
                  heading="Your next post, researched and drafted."
                  body="You just read how it works. MyKavo's SEO Blog Writer finds the keywords your site can win in your own Search Console data and writes the full post for each one: title, meta, article, FAQ and schema, ready for you to edit."
                  className="mt-8"
                />
              ) : (
                <BlogCta />
              )}
              <BlogStickyCta variant={contentPost ? "writer" : "monitor"} />
            </article>

            <aside className="hidden w-72 shrink-0 lg:block">
              <div className="sticky top-24 space-y-4">
                {showTocRail && <PostTocRail headings={headings} sticky={false} />}
                {/* Signup stays in reach for the whole read, not just at the top. */}
                {contentPost ? (
                  <AiWriterRailCta />
                ) : (
                <div className="rounded-card border-2 border-[#151515] bg-white p-5 text-[#151515] shadow-[5px_5px_0_#FFD400]">
                  <p className="text-[15px] font-semibold leading-snug">Catch this on your own site</p>
                  <p className="mt-1.5 text-[13px] leading-5 text-[#6B6B60]">
                    MyKavo watches your pages and tells you when something important changes or breaks.
                  </p>
                  <GoogleButton size="md" className="mt-4 w-full" from="blog:rail" />
                  <Link prefetch={false}
                    href="/signup"
                    className="mt-2.5 block text-center text-[12.5px] text-[#6B6B60] underline underline-offset-4 hover:text-[#151515]"
                  >
                    or sign up with email
                  </Link>
                </div>
                )}
                <div className="rounded-card bg-card p-5 shadow-card">
                  <p className="label-micro mb-3">Share this post</p>
                  <ShareButtons url={postUrl} title={post.title} compact />
                </div>
              </div>
            </aside>
          </div>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}

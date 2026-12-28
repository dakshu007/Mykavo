import type { NextConfig } from "next";
import path from "node:path";
import { ASK_HOST, ASK_ORIGIN, MAIN_ORIGIN } from "./src/lib/ask/host";
import { securityHeaders } from "./src/lib/security-headers";

const onAskHost: [{ type: "host"; value: string }] = [{ type: "host", value: ASK_HOST }];

const nextConfig: NextConfig = {
  // Monorepo: trace files from the repo root so workspace packages and the
  // Prisma query engine are bundled into the serverless functions. During
  // `next build` the cwd is apps/web, so ../.. is the repo root.
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  // Which release is running, for the error alarm (lib/error-alarm.ts).
  env: { APP_RELEASE: (process.env.GITHUB_SHA ?? process.env.COMMIT_REF ?? "").slice(0, 12) },
  // Keep Prisma out of the bundle (its `export *` is CommonJS and breaks the
  // server bundle) - load it from node_modules at runtime; the engine binary is
  // included via output-file tracing above. Required for Prisma on Netlify/Lambda.
  serverExternalPackages: ["@prisma/client", "prisma", "@prisma/engines"],
  experimental: {
    // Client Router Cache: recently visited dashboard sections re-render
    // instantly from cache when switching back - dynamic pages stay fresh for
    // 30s, prefetched static content for 3 minutes.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  // The page's address as it was first shared, misspelled.
  async redirects() {
    return [
      { source: "/chrom-extension", destination: "/chrome-extension", permanent: true },
      // The roundup moved to a landing page, so the two stop competing for
      // "best ai blog writer" (config/ai-writer, /best-ai-blog-writer).
      { source: "/blog/best-ai-blog-writers", destination: "/best-ai-blog-writer", permanent: true },
      // Paths Google pulled out of page text and scripts ("$7/mo", "/month",
      // the "/products/coffee" example in the blog CTA) and then reported as
      // 404s in Search Console. Each goes to the page a visitor would want.
      { source: "/mo", destination: "/pricing", permanent: true },
      { source: "/month", destination: "/pricing", permanent: true },
      // X now gets the same share card as everyone else.
      { source: "/blog/:slug/twitter-image", destination: "/blog/:slug/opengraph-image", permanent: true },
      { source: "/homepage", destination: "/", permanent: true },
      { source: "/page", destination: "/", permanent: true },
      { source: "/products/coffee", destination: "/products", permanent: true },
      // ask.mykavo.app is Ask Kavo and nothing else (rewrites below). Its own
      // files and API stay; any other page belongs to mykavo.app. Temporary
      // (307), so no browser remembers a redirect we may change.
      { source: "/ask", has: onAskHost, destination: `${ASK_ORIGIN}/`, permanent: false },
      {
        source: "/:path((?!api/|ask/|videos/|_next/|\\.netlify/|ask$|[^/]*\\.[a-z0-9]+$).+)",
        has: onAskHost,
        destination: `${MAIN_ORIGIN}/:path`,
        permanent: false,
      },
    ];
  },
  // Plain-Markdown copies of blog posts for AI assistants (app/md/blog).
  // beforeFiles, so /blog/<slug>.md never reaches the /blog/[slug] page.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", has: onAskHost, destination: "/ask" },
        { source: "/blog/:slug([a-z0-9-]+).md", destination: "/md/blog/:slug" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  // Dev-only CORS so the Expo WEB dev preview (http://localhost:8081) can call
  // the local Next dev server with credentials. No-op in production builds.
  async headers() {
    // Security headers on every production response. This used to return an
    // empty array in production - the early return below short-circuited the
    // whole function - so the live site shipped with no HSTS, no CSP and no
    // clickjacking protection while dev had CORS. See src/lib/security-headers.
    // Every path except /shopify, the embedded Shopify app, which the
    // Shopify admin must be able to frame. That route sends its own
    // headers, with frame-ancestors limited to the store's admin. The same
    // goes for /api/ask/history, which only ask.mykavo.app may frame.
    const secure = [{ source: "/:path((?!shopify$|api/ask/history$).*)", headers: securityHeaders }];
    // Files that never change under the same name. Without this, browsers and
    // crawlers re-check them on every visit.
    const cached = ["/ask/:path*.svg", "/videos/:path*"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=86400" }],
    }));
    if (process.env.NODE_ENV === "production") return [...secure, ...cached];
    return [
      ...secure,
      {
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "http://localhost:8081" },
          { key: "Access-Control-Allow-Credentials", value: "true" },
          {
            key: "Access-Control-Allow-Methods",
            value: "GET,POST,PATCH,PUT,DELETE,OPTIONS",
          },
          { key: "Access-Control-Allow-Headers", value: "Content-Type,Accept" },
        ],
      },
    ];
  },
};

export default nextConfig;

import type { Metadata } from "next";
import { getSession } from "@/lib/session";
import { THEME_SCRIPT } from "@/lib/ask/ui-theme";
import { withSocial } from "@/lib/social-metadata";
import { AskApp } from "@/components/ask/ask-app";
import { fontSans } from "@/components/landing/style";

/**
 * Ask Kavo (also served at ask.mykavo.app): MyKavo's AI website engineer.
 * Visitors who aren't signed in see the same screen and are sent to sign up
 * when they ask, with their question carried through (?q=) and sent the
 * moment they land back here.
 */

export const metadata: Metadata = withSocial({
  title: "Ask Kavo: Your Website's AI Engineer | Free AI Site Audit",
  description:
    "Paste your website and Kavo audits it live: SEO tags, indexing, robots.txt, redirects, tracking and scripts. See exactly what's broken, with the evidence, and get the fix. Then ask anything.",
  alternates: { canonical: "/ask" },
});

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const [session, params] = await Promise.all([getSession(), searchParams]);
  const q = typeof params.q === "string" ? params.q.slice(0, 4000) : null;
  return (
    <div className={fontSans}>
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      <AskApp signedIn={Boolean(session)} initialQuestion={q} />
    </div>
  );
}

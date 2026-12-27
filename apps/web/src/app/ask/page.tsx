import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { ASK_ORIGIN, askAddress, guestSignup, isAskHost, isMainHost, SIGNED_IN_PARAM, WORKSPACE_PARAM } from "@/lib/ask/host";
import { THEME_SCRIPT } from "@/lib/ask/ui-theme";
import { withSocial } from "@/lib/social-metadata";
import { WORKSPACE_COOKIE } from "@/lib/team";
import { ErrorListener } from "@/components/errors/error-listener";
import { AskApp } from "@/components/ask/ask-app";
import { AskAddress, AskHandoff } from "@/components/ask/ask-gate";
import { fontSans } from "@/components/landing/style";

/**
 * Ask Kavo, MyKavo's AI website engineer. Lives at ask.mykavo.app, where
 * next.config.ts maps "/" to this page; mykavo.app/ask sends people there
 * with their question, conversation and sign-in (lib/ask/host.ts).
 *
 * Visitors who aren't signed in see the same screen and are sent to sign up
 * when they ask, with their question carried through (?q=) and sent the
 * moment they land back here.
 */

export const metadata: Metadata = withSocial({
  title: "Ask Kavo: Your Website's AI Engineer | Free AI Site Audit",
  description:
    "Paste your website and Kavo audits it live: SEO tags, indexing, robots.txt, redirects, tracking and scripts. See exactly what's broken, with the evidence, and get the fix. Then ask anything.",
  alternates: { canonical: `${ASK_ORIGIN}/` },
});

export default async function AskPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, jar, head] = await Promise.all([searchParams, cookies(), headers()]);
  const host = head.get("host");
  const workspaceId = jar.get(WORKSPACE_COOKIE)?.value ?? null;
  // Only whether a sign-in cookie is there: ask.mykavo.app asks for the real thing.
  const signedIn = jar.getAll().some((c) => c.name.endsWith("better-auth.session_token"));
  const signup = isAskHost(host) ? null : guestSignup(params, signedIn);
  if (signup) redirect(signup);
  if (isMainHost(host)) {
    redirect(askAddress(params, { signedIn, workspaceId }));
  }

  const session = await getSession();
  const onAskHost = isAskHost(host);
  const sentWorkspace = typeof params[WORKSPACE_PARAM] === "string" ? params[WORKSPACE_PARAM] : null;
  const carryOver =
    onAskHost && params[SIGNED_IN_PARAM] === "1" && (!session || (sentWorkspace !== null && sentWorkspace !== workspaceId));
  const q = typeof params.q === "string" ? params.q.slice(0, 4000) : null;
  const app = <AskApp signedIn={Boolean(session)} initialQuestion={q} />;
  return (
    <div className={fontSans}>
      <ErrorListener />
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      {carryOver ? <AskHandoff /> : onAskHost ? <AskAddress signedIn={Boolean(session)}>{app}</AskAddress> : app}
    </div>
  );
}

import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { ASK_ORIGIN } from "@/lib/ask/host";
import { CONSENT_COOKIE, parseConsent } from "@/lib/consent";
import { logger } from "@/lib/logger";
import { getSession } from "@/lib/session";
import { WORKSPACE_COOKIE } from "@/lib/team";

/**
 * mykavo.app's half of signing in on ask.mykavo.app: a single-use token for
 * the caller's own session. Only a page on ask.mykavo.app may ask for it or
 * read the answer; the token is stored hashed and lasts a minute.
 */
export async function POST(request: Request) {
  if (request.headers.get("origin") !== ASK_ORIGIN) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const cors = {
    "access-control-allow-origin": ASK_ORIGIN,
    "access-control-allow-credentials": "true",
    "cache-control": "no-store",
    vary: "Origin",
  };
  const session = await getSession();
  if (!session) return new NextResponse(null, { status: 204, headers: cors });
  try {
    const { token } = await auth.api.generateOneTimeToken({ headers: await headers() });
    const jar = await cookies();
    return NextResponse.json(
      {
        token,
        workspaceId: jar.get(WORKSPACE_COOKIE)?.value ?? null,
        consent: parseConsent(jar.get(CONSENT_COOKIE)?.value),
      },
      { headers: cors },
    );
  } catch (err) {
    logger.warn("ask kavo sign-in handoff failed", {
      userId: session.user.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Please try again." }, { status: 503, headers: cors });
  }
}

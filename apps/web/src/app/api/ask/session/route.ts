import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@mykavo/database";
import { auth } from "@/lib/auth";
import { ASK_ORIGIN, isAskHost } from "@/lib/ask/host";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";
import { WORKSPACE_COOKIE } from "@/lib/team";

const bodySchema = z.object({
  token: z.string().min(16).max(200),
  workspaceId: z.string().max(100).optional(),
});

/**
 * ask.mykavo.app's half: swaps the single-use token for a session cookie on
 * this address. The origin check stops another site from signing a visitor
 * in to an account that is not theirs.
 */
export async function POST(request: Request) {
  if (!isAskHost(request.headers.get("host")) || request.headers.get("origin") !== ASK_ORIGIN) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  if (!rateLimit(`ask-session:${clientKey(request)}`, { limit: 20, windowMs: 60_000 }).allowed) {
    return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  let signedIn;
  try {
    signedIn = await auth.api.verifyOneTimeToken({
      body: { token: parsed.data.token },
      headers: await headers(),
      returnHeaders: true,
    });
  } catch {
    return NextResponse.json({ error: "That sign-in has expired." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  const { workspaceId } = parsed.data;
  const member = workspaceId
    ? await prisma.workspaceMember.findFirst({
        where: { workspaceId, userId: signedIn.response.user.id },
        select: { workspaceId: true },
      })
    : null;
  if (member) {
    res.cookies.set(WORKSPACE_COOKIE, member.workspaceId, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  // Last: res.cookies.set() rewrites the whole header and would drop these.
  for (const cookie of signedIn.headers.getSetCookie()) res.headers.append("set-cookie", cookie);
  return res;
}

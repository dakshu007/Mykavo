import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { enqueueGscSync } from "@/lib/queue";
import { prisma } from "@mykavo/database";
import { encryptToken, exchangeAuthCode, listProperties, verifyOauthState } from "@mykavo/shared";
import { getApiContext, requireRole } from "@/lib/api-auth";
import { GSC_RETURN_COOKIE, gscConfigured, gscKey } from "@/lib/gsc";
import { matchProperty } from "@/lib/gsc-property";
import { appBaseUrl } from "@/lib/app-url";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

/**
 * OAuth callback: verify the HMAC state, exchange the code, store encrypted
 * tokens (property chosen in a second step), then bounce to the dashboard.
 *
 * Started in Ask Kavo (a cookie set by /api/gsc/connect), it goes back to the
 * keyword board there. When one property is clearly this website, it is
 * picked for the person, so connecting is a single step.
 */
export async function GET(request: Request) {
  const ctx = await getApiContext();
  const url = new URL(request.url);
  const fromAsk = (await cookies()).get(GSC_RETURN_COOKIE)?.value === "ask";
  const go = (path: string) => {
    const response = NextResponse.redirect(`${appBaseUrl()}${path}`);
    if (fromAsk) response.cookies.delete({ name: GSC_RETURN_COOKIE, path: "/api/gsc" });
    return response;
  };
  const fail = (reason: string) =>
    go(fromAsk && reason !== "auth" ? `/ask?keywords=1&gsc=${reason}` : `/dashboard/search-console?error=${reason}`);

  if (!ctx || !gscConfigured()) return fail("auth");
  if (requireRole(ctx, "OWNER", "ADMIN")) return fail("auth");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return fail("denied");
  const websiteId = verifyOauthState(state, ctx.userId, gscKey());
  if (!websiteId) return fail("state");
  const website = await prisma.website.findFirst({
    where: { id: websiteId, workspaceId: ctx.workspace.id },
    select: { id: true, url: true },
  });
  if (!website) return fail("website");

  try {
    const tokens = await exchangeAuthCode({
      code,
      clientId: env.GOOGLE_CLIENT_ID!,
      clientSecret: env.GOOGLE_CLIENT_SECRET!,
      redirectUri: `${appBaseUrl()}/api/gsc/callback`,
    });
    if (!tokens.refreshToken) return fail("norefresh");
    const data = {
      connectedById: ctx.userId,
      accessTokenEnc: encryptToken(tokens.accessToken, gscKey()),
      refreshTokenEnc: encryptToken(tokens.refreshToken, gscKey()),
      expiresAt: tokens.expiresAt,
      lastError: null,
    };
    let saved = await prisma.gscConnection.upsert({
      where: { websiteId: website.id },
      create: { websiteId: website.id, ...data },
      update: data,
      select: { property: true },
    });
    if (!saved.property) {
      // Best effort: without a clear match the person picks it themselves.
      const property = await listProperties(tokens.accessToken)
        .then((list) => matchProperty(list, website.url))
        .catch(() => null);
      if (property) {
        saved = await prisma.gscConnection.update({
          where: { websiteId: website.id },
          data: { property },
          select: { property: true },
        });
      }
    }
    logger.info("gsc connected", { websiteId: website.id, workspaceId: ctx.workspace.id });
    // A reconnect keeps the property chosen before, and a new connection may
    // have matched one: no setup step, and fresh data straight away instead of at the next daily sync.
    if (saved.property) {
      await enqueueGscSync({ websiteId: website.id }).catch((err) =>
        logger.error("gsc sync enqueue after reconnect failed", { websiteId: website.id }, err),
      );
      return go(fromAsk ? `/ask?keywords=${website.id}` : `/dashboard/search-console/${website.id}?reconnected=1`);
    }
    return go(fromAsk ? `/ask?keywords=${website.id}` : `/dashboard/search-console/${website.id}?setup=1`);
  } catch (err) {
    logger.error("gsc oauth exchange failed", { websiteId }, err);
    return fail("exchange");
  }
}

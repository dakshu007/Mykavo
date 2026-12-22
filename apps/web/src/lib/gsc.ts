/**
 * Server-side GSC helpers for the web app: config gate, workspace-scoped
 * connection lookup, and access-token retrieval with auto-refresh (rotated
 * tokens re-encrypted and persisted). Tokens are never returned to clients.
 */

import { prisma, type GscConnection } from "@mykavo/database";
import { GscAuthError, decryptToken, encryptToken, refreshAccessToken } from "@mykavo/shared";
import { env } from "@/lib/env";

/** Set by /api/gsc/connect when the connection was started in Ask Kavo. */
export const GSC_RETURN_COOKIE = "mk_gsc_from";

export function gscConfigured(): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GSC_TOKEN_KEY?.length === 64,
  );
}

export function gscKey(): string {
  if (env.GSC_TOKEN_KEY?.length !== 64) throw new Error("GSC_TOKEN_KEY not configured");
  return env.GSC_TOKEN_KEY;
}

/** Connection for a website the workspace owns, or null. */
export async function getGscConnection(
  workspaceId: string,
  websiteId: string,
): Promise<GscConnection | null> {
  return prisma.gscConnection.findFirst({
    where: { websiteId, website: { workspaceId } },
  });
}

/** Decrypted, refreshed-if-stale access token for API calls. */
export async function gscAccessToken(connection: GscConnection): Promise<string> {
  if (connection.expiresAt > new Date(Date.now() + 2 * 60 * 1000)) {
    return decryptToken(connection.accessTokenEnc, gscKey());
  }
  let tokens: Awaited<ReturnType<typeof refreshAccessToken>>;
  try {
    tokens = await refreshAccessToken({
      refreshToken: decryptToken(connection.refreshTokenEnc, gscKey()),
      clientId: env.GOOGLE_CLIENT_ID!,
      clientSecret: env.GOOGLE_CLIENT_SECRET!,
    });
  } catch (err) {
    // Google ended the grant (revoked, password change, or the 7-day limit
    // while the consent screen is in Testing). Record it now so the dashboard
    // shows "Reconnect" at once instead of after the next daily sync.
    if (err instanceof GscAuthError) {
      await prisma.gscConnection.update({ where: { id: connection.id }, data: { lastError: err.message } });
    }
    throw err;
  }
  await prisma.gscConnection.update({
    where: { id: connection.id },
    data: {
      accessTokenEnc: encryptToken(tokens.accessToken, gscKey()),
      expiresAt: tokens.expiresAt,
      ...(tokens.refreshToken
        ? { refreshTokenEnc: encryptToken(tokens.refreshToken, gscKey()) }
        : {}),
    },
  });
  return tokens.accessToken;
}

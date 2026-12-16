import { prisma } from "@mykavo/database";
import { decryptToken, encryptToken } from "@mykavo/shared";
import { gscKey } from "@/lib/gsc";
import { decodeCredential, encodeCredential, verifyCredential, type Credential, type Provider } from "@/lib/ask/providers";

/**
 * A workspace's connected services for Ask Kavo (Beta). Credentials are
 * stored encrypted with the same AES-256-GCM key as Search Console tokens,
 * checked against the service before they are saved, and only ever
 * decrypted on the server for a call to that service.
 *
 * tokenEnc holds a JSON credential ({token, site?, user?, team?}) so services
 * that need more than a token (a WordPress site and username, a Shopify
 * store) fit without a schema change. Rows saved before that hold the bare
 * token, which decodeCredential still reads.
 */

export interface ConnectionView {
  provider: Provider;
  accountLabel: string | null;
  connectedAt: Date;
}

export async function listConnections(workspaceId: string): Promise<ConnectionView[]> {
  const rows = await prisma.integrationCredential.findMany({
    where: { workspaceId },
    select: { provider: true, accountLabel: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({ provider: r.provider as Provider, accountLabel: r.accountLabel, connectedAt: r.createdAt }));
}

/** Verify the credential with the service, then store it encrypted. Throws ProviderError when refused. */
export async function connect(params: {
  workspaceId: string;
  userId: string;
  provider: Provider;
  credential: Credential;
}): Promise<ConnectionView> {
  const { accountLabel, credential } = await verifyCredential(params.provider, params.credential);
  const tokenEnc = encryptToken(encodeCredential(credential), gscKey());
  const row = await prisma.integrationCredential.upsert({
    where: { workspaceId_provider: { workspaceId: params.workspaceId, provider: params.provider } },
    create: {
      workspaceId: params.workspaceId,
      provider: params.provider,
      tokenEnc,
      accountLabel,
      connectedById: params.userId,
    },
    update: { tokenEnc, accountLabel, connectedById: params.userId },
  });
  return { provider: params.provider, accountLabel: row.accountLabel, connectedAt: row.createdAt };
}

export async function disconnect(workspaceId: string, provider: Provider): Promise<void> {
  await prisma.integrationCredential.deleteMany({ where: { workspaceId, provider } });
}

/** The decrypted credential for a call, or null when the service isn't connected. */
export async function credentialFor(workspaceId: string, provider: Provider): Promise<Credential | null> {
  const row = await prisma.integrationCredential.findUnique({
    where: { workspaceId_provider: { workspaceId, provider } },
    select: { id: true, tokenEnc: true },
  });
  if (!row) return null;
  await prisma.integrationCredential
    .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);
  return decodeCredential(decryptToken(row.tokenEnc, gscKey()));
}

/** The decrypted token alone, for services that need nothing else. */
export async function tokenFor(workspaceId: string, provider: Provider): Promise<string | null> {
  return (await credentialFor(workspaceId, provider))?.token ?? null;
}

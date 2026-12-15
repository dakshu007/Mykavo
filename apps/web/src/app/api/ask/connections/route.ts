import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/security/rate-limit";
import { connect, disconnect, listConnections } from "@/lib/ask/connections";
import { PROVIDERS, ProviderError, TOKEN_HELP, isProvider, label } from "@/lib/ask/providers";
import { getAskViewer, jsonError } from "@/lib/ask/server";
import { logger } from "@/lib/logger";

/**
 * Ask Kavo (Beta) connections: Cloudflare, Netlify and GitHub, by access
 * token. Owners and admins connect and disconnect; tokens never come back.
 */

export async function GET() {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  const connections = await listConnections(viewer.workspaceId);
  return NextResponse.json(
    {
      canManage: viewer.canManage,
      providers: PROVIDERS.map((p) => ({
        provider: p,
        name: label(p),
        help: TOKEN_HELP[p],
        connection: connections.find((c) => c.provider === p) ?? null,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

const connectSchema = z.object({
  provider: z.string(),
  token: z.string().trim().min(10).max(500),
});

export async function POST(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  if (!viewer.canManage) return jsonError("Only workspace owners and admins can connect services.", 403, "forbidden");
  const limit = rateLimit(`ask-connect:${viewer.userId}`, { limit: 10, windowMs: 60_000 });
  if (!limit.allowed) return jsonError("Please wait a moment and try again.", 429, "rate");

  let input: z.infer<typeof connectSchema>;
  try {
    input = connectSchema.parse(await request.json());
  } catch {
    return jsonError("Paste the access token.", 400, "invalid");
  }
  if (!isProvider(input.provider)) return jsonError("Unknown service.", 400, "invalid");

  try {
    const connection = await connect({
      workspaceId: viewer.workspaceId,
      userId: viewer.userId,
      provider: input.provider,
      token: input.token,
    });
    return NextResponse.json({ connection });
  } catch (err) {
    if (err instanceof ProviderError) {
      return jsonError(`${label(err.provider)} didn't accept that token. ${err.message}`, 400, "refused");
    }
    // Never log the token: only the provider and the error message.
    logger.error("ask: connect failed", {
      provider: input.provider,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonError("Could not save the connection. Please try again.", 500, "failed");
  }
}

export async function DELETE(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  if (!viewer.canManage) return jsonError("Only workspace owners and admins can disconnect services.", 403, "forbidden");
  const provider = new URL(request.url).searchParams.get("provider");
  if (!isProvider(provider)) return jsonError("Unknown service.", 400, "invalid");
  await disconnect(viewer.workspaceId, provider);
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/security/rate-limit";
import { connect, disconnect, listConnections } from "@/lib/ask/connections";
import { CONNECT_FIELDS, PROVIDER_GROUPS, PROVIDERS, ProviderError, TOKEN_HELP, isProvider, label } from "@/lib/ask/providers";
import { getAskViewer, jsonError } from "@/lib/ask/server";
import { logger } from "@/lib/logger";

/**
 * Ask Kavo (Beta) connections: hosting (Netlify, AWS, Heroku...), DNS and CDN
 * (Cloudflare, Fastly...), code (GitHub, GitLab) and site builders (WordPress,
 * Shopify, Wix...), by access token plus, for some, a site address or an ID.
 * The full list is PROVIDER_GROUPS in providers.ts.
 * Owners and admins connect and disconnect; secrets never come back.
 */

export async function GET() {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  const connections = await listConnections(viewer.workspaceId);
  return NextResponse.json(
    {
      canManage: viewer.canManage,
      groups: PROVIDER_GROUPS.map((g) => ({ title: g.title, providers: g.providers })),
      providers: PROVIDERS.map((p) => ({
        provider: p,
        name: label(p),
        help: TOKEN_HELP[p],
        fields: CONNECT_FIELDS[p],
        connection: connections.find((c) => c.provider === p) ?? null,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

const connectSchema = z.object({
  provider: z.string().max(40),
  // Fly.io tokens run to a few thousand characters.
  token: z.string().trim().min(10).max(6_000),
  site: z.string().trim().max(300).optional(),
  user: z.string().trim().max(200).optional(),
  // Services with four parts to a key (OVHcloud, Akamai).
  team: z.string().trim().max(300).optional(),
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
  const provider = input.provider;
  // Every field the service's form marks required must be filled in.
  const missing = CONNECT_FIELDS[provider].find((f) => f.required && f.name !== "token" && !input[f.name]);
  if (missing) return jsonError(`Enter the ${missing.label.toLowerCase()}.`, 400, "invalid");
  const usesField = (name: "site" | "user" | "team") => CONNECT_FIELDS[provider].some((f) => f.name === name);

  try {
    const connection = await connect({
      workspaceId: viewer.workspaceId,
      userId: viewer.userId,
      provider,
      credential: {
        token: input.token,
        ...(usesField("site") && input.site ? { site: input.site } : {}),
        ...(usesField("user") && input.user ? { user: input.user } : {}),
        ...(usesField("team") && input.team ? { team: input.team } : {}),
      },
    });
    return NextResponse.json({ connection });
  } catch (err) {
    if (err instanceof ProviderError) {
      return jsonError(`Could not connect ${label(err.provider)}. ${err.message}`, 400, "refused");
    }
    // Never log the credential: only the provider and the error message.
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

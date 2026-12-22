import { NextResponse } from "next/server";
import { getApiContext, getOwnedWebsite, requireRole } from "@/lib/api-auth";
import { DiscoveryError } from "@/lib/discovery";
import { rateLimit } from "@/lib/security/rate-limit";
import { discoverWebsitePages } from "@/lib/website-discover";
import { logger } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  // Discovery makes several outbound requests - bound it per workspace.
  const limit = rateLimit(`discover:${ctx.workspace.id}`, {
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many discovery runs - please wait a few minutes." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  const { id } = await params;
  const website = await getOwnedWebsite(ctx, id);
  if (!website) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    return NextResponse.json(await discoverWebsitePages(website));
  } catch (err) {
    if (err instanceof DiscoveryError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 400 });
    }
    logger.error(
      "discovery failed unexpectedly",
      { websiteId: website.id, workspaceId: ctx.workspace.id },
      err,
    );
    return NextResponse.json(
      { error: "Page discovery failed. Please try again." },
      { status: 500 },
    );
  }
}

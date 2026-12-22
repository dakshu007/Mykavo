import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { getApiContext, requireRole } from "@/lib/api-auth";
import { rateLimit } from "@/lib/security/rate-limit";
import { startSiteAudit } from "@/lib/site-audit-start";

type Params = { params: Promise<{ id: string }> };

const STATUS = { not_found: 404, quota: 429, running: 409, failed: 500 } as const;

/** Trigger a technical SEO site audit (plan-capped crawl). */
export async function POST(_request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  const rl = rateLimit(`site-audit:${ctx.workspace.id}`, { limit: 5, windowMs: 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many audit requests. Please wait a moment." },
      { status: 429, headers: { "retry-after": String(rl.retryAfterSeconds) } },
    );
  }

  const { id } = await params;
  const started = await startSiteAudit({ workspaceId: ctx.workspace.id, websiteId: id });
  if (!started.ok) {
    return NextResponse.json(
      { error: started.error, ...(started.auditId ? { auditId: started.auditId } : {}) },
      { status: STATUS[started.code] },
    );
  }
  const audit = await prisma.siteAudit.findUniqueOrThrow({ where: { id: started.auditId } });
  return NextResponse.json({ audit }, { status: 201 });
}

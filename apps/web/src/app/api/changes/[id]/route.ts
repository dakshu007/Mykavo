import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, applyChangeAction, keepAlertingAbout } from "@mykavo/database";
import { learnedOf } from "@mykavo/shared/change-groups";
import { getApiContext, requireRole } from "@/lib/api-auth";
import { logger } from "@/lib/logger";
import { trackChangeDecision } from "@/lib/change-tracking";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  action: z.enum(["review", "approve", "ignore", "resolve", "reopen", "keep_alerting"]),
});

/** Triage a change event (review / approve / ignore / resolve / reopen), or turn its alerts back on. */
export async function PATCH(request: Request, { params }: Params) {
  const ctx = await getApiContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = requireRole(ctx, "OWNER", "ADMIN", "MEMBER");
  if (denied) return denied;

  const { id } = await params;
  const change = await prisma.changeEvent.findFirst({
    where: { id, website: { workspaceId: ctx.workspace.id } },
    select: { id: true, metadata: true },
  });
  if (!change) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  }

  if (body.action === "keep_alerting") {
    const learned = learnedOf(change.metadata);
    if (!learned) return NextResponse.json({ error: "You already get alerts about this." }, { status: 400 });
    const updated = await keepAlertingAbout(prisma, change, learned.from);
    logger.info("change alerts turned back on", { workspaceId: ctx.workspace.id, changeId: id });
    return NextResponse.json({ change: updated });
  }

  const updated = await applyChangeAction(prisma, id, body.action);
  logger.info("change action applied", {
    workspaceId: ctx.workspace.id,
    changeId: id,
    action: body.action,
  });
  trackChangeDecision({ workspaceId: ctx.workspace.id, changeIds: [id], decision: body.action, surface: "single" });
  return NextResponse.json({ change: updated });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { approvePilot, getWorkspaceEntitlement, grantApprovedPilot, prisma } from "@mykavo/database";
import { pilotApprovedEmail, sendEmail } from "@mykavo/email";
import { displayPersonName } from "@mykavo/shared";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSession } from "@/lib/session";

/**
 * Approve, decline or email again. Platform admin only; everyone else gets a
 * 404, like every other admin route.
 *
 * Approving takes one of the spots and, when the person already has an
 * account with a verified email, starts their 30 days of Pro at once.
 * Without one, Pro starts when they sign up (lib/auth.ts). The email goes
 * last and may fail without undoing anything: the list then offers "Send
 * email again".
 */
type Params = { params: Promise<{ id: string }> };

const schema = z.object({ action: z.enum(["approve", "decline", "resend"]) });
const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function PATCH(request: Request, { params }: Params) {
  const session = await getSession();
  if (!session) return fail("Unauthorized", 401);
  if (!isPlatformAdmin(session.user)) return fail("Not found", 404);
  if (!rateLimit(`pro-offer-decide:${session.user.id}`, { limit: 60, windowMs: 60_000 }).allowed) return fail("Slow down a moment.", 429);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Unknown action.", 400);
  const { action } = parsed.data;
  const { id } = await params;
  const row = await prisma.pilotApplication.findUnique({ where: { id } });
  if (!row) return fail("Not found", 404);

  if (action === "decline") {
    if (row.grantedAt) return fail("Their free month has already started, so it can't be declined.", 409);
    await prisma.pilotApplication.updateMany({
      where: { id, grantedAt: null },
      data: { status: "DECLINED", decidedAt: new Date(), decidedByUserId: session.user.id },
    });
    logger.info("free Pro offer: declined", { applicationId: id });
    return NextResponse.json({ status: "DECLINED" });
  }
  if (action === "resend" && row.status !== "APPROVED") return fail("Approve this person first.", 409);

  const user = await prisma.user.findFirst({
    where: { email: { equals: row.email, mode: "insensitive" }, emailVerified: true },
    select: { ownedWorkspaces: { select: { id: true }, orderBy: { createdAt: "asc" }, take: 1 } },
  });
  const workspaceId = user?.ownedWorkspaces[0]?.id ?? null;

  if (action === "approve") {
    const current = workspaceId ? await getWorkspaceEntitlement(prisma, workspaceId) : null;
    if (current && current.planId !== "free" && current.billedBy !== "trial") {
      return fail(`${row.email} is already on a paid plan, so a free month would change nothing.`, 409);
    }
    const result = await approvePilot(prisma, id, session.user.id);
    if (result === "missing") return fail("Not found", 404);
    if (result === "full") return fail("All the spots are taken.", 409);
  }
  // Also on "resend": covers an approval that was cut off before the grant.
  if (workspaceId) await grantApprovedPilot(prisma, { email: row.email, workspaceId });

  const now = await prisma.pilotApplication.findUniqueOrThrow({ where: { id }, select: { endsAt: true } });
  const base = (env.APP_URL ?? "https://mykavo.app").replace(/\/+$/, "");
  const mail = pilotApprovedEmail({
    name: displayPersonName(row.name, row.email),
    email: row.email,
    endsOn: now.endsAt ? dayFormat.format(now.endsAt) : null,
    url: now.endsAt ? `${base}/dashboard?from=email:free-pro` : `${base}/signup?from=email:free-pro`,
  });
  const sent = await sendEmail({ to: [row.email], ...mail });
  if (sent.ok) await prisma.pilotApplication.update({ where: { id }, data: { approvalEmailSentAt: new Date() } });
  else logger.error("free Pro offer: approval email failed", { applicationId: id, error: sent.error });
  logger.info("free Pro offer: approved", { applicationId: id, started: now.endsAt !== null, emailSent: sent.ok });
  return NextResponse.json({ status: "APPROVED", started: now.endsAt !== null, emailSent: sent.ok });
}

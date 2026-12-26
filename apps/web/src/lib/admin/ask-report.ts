import { isInternalEmail, prisma } from "@mykavo/database";
import { PILOT_SOURCE } from "@mykavo/shared/pilot";
import { ASK_FEATURE } from "@/lib/ask/limits";
import { buildAskReport, sourceLabel, type AskReport } from "./ask-report-core";

/**
 * Loads the Ask Kavo report. Everything but the thumbs was already stored
 * for limits and billing. Our own accounts are left out.
 */
export async function loadAskReport(now = new Date()): Promise<AskReport> {
  const [days, free] = await Promise.all([
    prisma.$queryRaw<{ workspaceId: string; day: string; questions: number }[]>`
      SELECT "workspaceId", to_char("createdAt", 'YYYY-MM-DD') AS day, count(*)::int AS questions
      FROM ask_question_log GROUP BY 1, 2`,
    prisma.workspaceTrial.findMany({ where: { source: PILOT_SOURCE }, select: { workspaceId: true, endsAt: true } }),
  ]);
  const ids = [...new Set([...days.map((d) => d.workspaceId), ...free.map((f) => f.workspaceId)])];
  if (ids.length === 0) return buildAskReport({ now, workspaces: [], days: [], ratings: [], fixes: [], costs: [] });

  const where = { workspaceId: { in: ids } };
  const [workspaces, ratings, fixes, costs] = await Promise.all([
    prisma.workspace.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        owner: { select: { id: true, name: true, email: true } },
        subscription: { select: { planId: true, status: true, dodoSubscriptionId: true } },
      },
    }),
    prisma.askFeedback.groupBy({ by: ["workspaceId", "helpful"], where, _count: true }),
    prisma.askProposal.groupBy({
      by: ["workspaceId"],
      where: { ...where, kind: { notIn: ["blog_post", "customer_check"] }, approvedById: { not: null }, status: { in: ["applied", "merged"] } },
      _count: true,
    }),
    prisma.aiUsage.groupBy({ by: ["workspaceId"], where: { ...where, feature: ASK_FEATURE }, _sum: { costMicroUsd: true } }),
  ]);
  const customers = workspaces.filter((w) => !isInternalEmail(w.owner.email));
  const sources = await prisma.signupAttribution.findMany({
    where: { userId: { in: customers.map((w) => w.owner.id) } },
    select: { userId: true, utmSource: true, referrer: true, landing: true },
  });

  return buildAskReport({
    now,
    workspaces: customers.map((w) => ({
      id: w.id,
      ownerName: w.owner.name,
      ownerEmail: w.owner.email,
      source: sourceLabel(sources.find((s) => s.userId === w.owner.id)),
      paying: w.subscription?.status === "active" && w.subscription.planId !== "free" && w.subscription.dodoSubscriptionId !== null,
      freeProEndsAt: free.find((f) => f.workspaceId === w.id)?.endsAt ?? null,
    })),
    days,
    ratings: ratings.map((r) => ({ workspaceId: r.workspaceId, helpful: r.helpful, count: r._count })),
    fixes: fixes.map((f) => ({ workspaceId: f.workspaceId, count: f._count })),
    costs: costs.map((c) => ({ workspaceId: c.workspaceId, microUsd: c._sum.costMicroUsd ?? 0 })),
  });
}

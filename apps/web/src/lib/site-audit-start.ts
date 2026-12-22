import { prisma } from "@mykavo/database";
import { formatLimit, nextPlanUp, type Plan } from "@/config/plans";
import { getWorkspacePlan } from "@/lib/limits";
import { logger } from "@/lib/logger";
import { enqueueSiteAudit } from "@/lib/queue";

/**
 * Starting a Site Audit: the one place it happens, for the dashboard button,
 * the SEO Engineer in Ask Kavo and Kavo itself. The caller has checked who is
 * asking; this checks the website is theirs and the plan has an audit left.
 */

export type StartAuditResult =
  | { ok: true; auditId: string }
  | { ok: false; code: "not_found" | "quota" | "running" | "failed"; error: string; auditId?: string };

/** A job that died never blocks new audits for longer than this. */
export const AUDIT_STALE_MS = 20 * 60 * 1000;

export function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function quotaMessage(plan: Plan): string {
  const n = plan.limits.siteAuditsPerDay;
  const next = nextPlanUp(plan.id);
  const upsell = next
    ? ` Upgrade to ${next.name} for ${next.limits.siteAuditsPerDay} audits a day and ${formatLimit(next.limits.siteAuditPages)}-page crawls.`
    : "";
  return `You've used all ${n} site audit${n === 1 ? "" : "s"} for today (resets at midnight UTC).${upsell}`;
}

export async function startSiteAudit(params: { workspaceId: string; websiteId: string }): Promise<StartAuditResult> {
  const { workspaceId } = params;
  const website = await prisma.website.findFirst({ where: { id: params.websiteId, workspaceId }, select: { id: true } });
  if (!website) return { ok: false, code: "not_found", error: "Not found" };
  const plan = await getWorkspacePlan(workspaceId);

  // One audit at a time per website, and the daily quota checked and used
  // under one workspace lock, so parallel requests cannot both pass it. Use is
  // recorded in scan_quota_use, which has no link to the website, so deleting
  // a website never gives its audits back. The siteAudit count covers audits
  // started before that record existed.
  const created = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"site-audit-quota:" + workspaceId})::int8)`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"site-audit:" + website.id})::int8)`;
    const active = await tx.siteAudit.findFirst({
      where: {
        websiteId: website.id,
        status: { in: ["QUEUED", "RUNNING"] },
        createdAt: { gte: new Date(Date.now() - AUDIT_STALE_MS) },
      },
      select: { id: true },
    });
    if (active) return { runningId: active.id };
    if ((await auditsUsedToday(workspaceId, tx)) >= plan.limits.siteAuditsPerDay) return { overQuota: true as const };
    const audit = await tx.siteAudit.create({ data: { websiteId: website.id } });
    await tx.scanQuotaUse.create({ data: { workspaceId, kind: "site_audit" } });
    return { auditId: audit.id };
  });
  if ("overQuota" in created) return { ok: false, code: "quota", error: quotaMessage(plan) };
  if ("runningId" in created) {
    return { ok: false, code: "running", error: "An audit is already running for this website.", auditId: created.runningId };
  }

  const { auditId } = created;
  try {
    await enqueueSiteAudit({ siteAuditId: auditId, maxPages: plan.limits.siteAuditPages });
  } catch (err) {
    await prisma.siteAudit.update({ where: { id: auditId }, data: { status: "FAILED", errorMessage: "Could not queue the audit." } });
    logger.error("failed to enqueue site audit", { auditId, websiteId: website.id }, err);
    return { ok: false, code: "failed", error: "Could not queue the audit. Please try again." };
  }
  logger.info("site audit queued", { auditId, websiteId: website.id, workspaceId, maxPages: plan.limits.siteAuditPages });
  return { ok: true, auditId };
}

export async function auditsUsedToday(
  workspaceId: string,
  db: Pick<typeof prisma, "scanQuotaUse" | "siteAudit"> = prisma,
): Promise<number> {
  const since = startOfUtcDay();
  const [recorded, existing] = await Promise.all([
    db.scanQuotaUse.count({ where: { workspaceId, kind: "site_audit", createdAt: { gte: since } } }),
    db.siteAudit.count({ where: { website: { workspaceId }, createdAt: { gte: since } } }),
  ]);
  return Math.max(recorded, existing);
}

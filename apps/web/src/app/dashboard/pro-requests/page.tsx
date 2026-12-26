import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@mykavo/database";
import { displayPersonName } from "@mykavo/shared";
import { PILOT_DAYS, PILOT_SPOTS, pilotSpotsLeft, type PilotStatus } from "@mykavo/shared/pilot";
import { requireSession } from "@/lib/session";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { ProRequestsTable, type ProRequestRow } from "@/components/dashboard/pro-requests-table";

export const metadata: Metadata = { title: "Free Pro requests", robots: { index: false } };

const RANK: Record<string, number> = { PENDING: 0, APPROVED: 1, DECLINED: 2 };

/** Who applied for the free Pro month (docs/FREE_PRO_OFFER.md). Admin only. */
export default async function ProRequestsPage() {
  const session = await requireSession();
  if (!isPlatformAdmin(session.user)) notFound();

  const [pending, decided, approved] = await Promise.all([
    prisma.pilotApplication.findMany({ where: { status: "PENDING" }, orderBy: { requestedAt: "desc" }, take: 200 }),
    prisma.pilotApplication.findMany({ where: { status: { not: "PENDING" } }, orderBy: { decidedAt: "desc" }, take: 100 }),
    prisma.pilotApplication.count({ where: { status: "APPROVED" } }),
  ]);
  const all = [...pending, ...decided].sort((a, b) => (RANK[a.status] ?? 3) - (RANK[b.status] ?? 3));
  const accounts = all.length
    ? await prisma.user.findMany({ where: { email: { in: all.map((r) => r.email), mode: "insensitive" } }, select: { email: true } })
    : [];
  const known = new Set(accounts.map((a) => a.email.toLowerCase()));
  const rows: ProRequestRow[] = all.map((r) => ({
    id: r.id,
    name: displayPersonName(r.name, r.email),
    email: r.email,
    website: r.website,
    note: r.note,
    status: r.status as PilotStatus,
    requestedAt: r.requestedAt.toISOString(),
    endsAt: r.endsAt?.toISOString() ?? null,
    emailSent: r.approvalEmailSentAt !== null,
    hasAccount: known.has(r.email),
  }));

  return (
    <div className="max-w-3xl">
      <ProRequestsTable rows={rows} spotsLeft={pilotSpotsLeft(approved)} spots={PILOT_SPOTS} days={PILOT_DAYS} />
    </div>
  );
}

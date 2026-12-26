/**
 * The two usage figures that cost money as they grow and that the operator
 * watches most: AI spend (Anthropic) and database egress (Supabase).
 *
 * AI spend is exact: every call's price is booked in the ai_usage ledger
 * (lib/ai/client.ts), which keeps it when a website is deleted. Egress is an estimate from the database server's own
 * bytes-sent counter, sampled hourly by the worker, less Supabase's own internal
 * traffic (countedEgress); Supabase meters egress its own way, so the page says "estimated" and links nothing it cannot back up.
 */

import { prisma } from "@mykavo/database";
import {
  EGRESS_METRIC,
  billingCycleEnd,
  billingCycleStart,
  countedEgress,
  projectCycleUsage,
  type CounterReading,
} from "@mykavo/shared";
import { aiConfigured, budgetPoolOf, monthlyBudgetMicroUsd, startOfUtcMonth } from "@/lib/ai/client";
import { AI_SPEND } from "@/lib/ask/limits";
import { env } from "@/lib/env";

const DAY_MS = 86_400_000;

export interface AiSpend {
  configured: boolean;
  monthUsd: number;
  budgetUsd: number;
  allTimeUsd: number;
  last24hUsd: number;
  explanations: number;
  weeklyNotes: number;
  wastedCalls: number;
  /** Average cost of one explanation this month, null before the first. */
  perExplanationUsd: number | null;
  topWorkspaces: { name: string; usd: number; calls: number }[];
}

const usd = (micro: number | null | undefined) => (micro ?? 0) / 1_000_000;

export async function collectAiSpend(now: Date): Promise<AiSpend> {
  const monthStart = startOfUtcMonth(now);
  const [byFeature, allTime, last24h, byWorkspace] = await Promise.all([
    prisma.aiUsage.groupBy({
      by: ["feature", "outcome"],
      where: { ...AI_SPEND, createdAt: { gte: monthStart } },
      _count: { _all: true },
      _sum: { costMicroUsd: true },
    }),
    prisma.aiUsage.aggregate({ where: AI_SPEND, _sum: { costMicroUsd: true } }),
    prisma.aiUsage.aggregate({
      where: { ...AI_SPEND, createdAt: { gte: new Date(now.getTime() - DAY_MS) } },
      _sum: { costMicroUsd: true },
    }),
    prisma.aiUsage.groupBy({
      by: ["workspaceId"],
      where: { ...AI_SPEND, createdAt: { gte: monthStart } },
      _count: { _all: true },
      _sum: { costMicroUsd: true },
      orderBy: { _sum: { costMicroUsd: "desc" } },
      take: 5,
    }),
  ]);

  const used = (feature: string) => byFeature.find((r) => r.feature === feature && r.outcome === "ok");
  const names = await prisma.workspace.findMany({
    where: { id: { in: byWorkspace.map((w) => w.workspaceId) } },
    select: { id: true, name: true },
  });
  const explanations = used("change_explanation");

  return {
    configured: aiConfigured(),
    // Measured against the core cap, so only the core pool counts here; the
    // agent pool has its own cap, shown in the AI controls card.
    monthUsd: usd(byFeature.filter((r) => budgetPoolOf(r.feature) === "core").reduce((s, r) => s + (r._sum.costMicroUsd ?? 0), 0)),
    budgetUsd: usd(monthlyBudgetMicroUsd()),
    allTimeUsd: usd(allTime._sum.costMicroUsd),
    last24hUsd: usd(last24h._sum.costMicroUsd),
    explanations: explanations?._count._all ?? 0,
    weeklyNotes: used("weekly_summary")?._count._all ?? 0,
    wastedCalls: byFeature.filter((r) => r.outcome !== "ok").reduce((n, r) => n + r._count._all, 0),
    perExplanationUsd:
      explanations && explanations._count._all > 0
        ? usd(explanations._sum.costMicroUsd) / explanations._count._all
        : null,
    topWorkspaces: byWorkspace.map((w) => ({
      name: names.find((n) => n.id === w.workspaceId)?.name ?? "Deleted workspace",
      usd: usd(w._sum.costMicroUsd),
      calls: w._count._all,
    })),
  };
}

export interface Egress {
  /** False until the worker has stored a reading (no SUPABASE_METRICS_KEY yet). */
  sampling: boolean;
  cycleStart: Date;
  cycleEnd: Date;
  cycleBytes: number;
  last24hBytes: number | null;
  projectedBytes: number | null;
  /** First reading this cycle came well after it began: the figure is a floor. */
  partial: boolean;
  /** When the newest reading was taken. */
  lastReadingAt: Date | null;
  /** Average per day over the last 7 days of readings (or as many as there are, at least a day). */
  dailyAverageBytes: number | null;
  /** Cycle usage including an estimate for any unmeasured start of the cycle. */
  estimatedCycleBytes: number;
}

/** The day of the month the Supabase cycle renews (Supabase shows it under Billing). This project renews on the 15th. */
function cycleDay(): number {
  const n = Number(env.SUPABASE_BILLING_CYCLE_DAY ?? "15");
  return Number.isFinite(n) ? n : 15;
}

export async function collectEgress(now: Date): Promise<Egress> {
  const cycleStart = billingCycleStart(now, cycleDay());
  const cycleEnd = billingCycleEnd(cycleStart);
  const rows = await prisma.usageSample.findMany({
    where: { metric: EGRESS_METRIC, sampledAt: { gte: cycleStart } },
    orderBy: { sampledAt: "asc" },
    select: { value: true, sampledAt: true },
  });
  const readings: CounterReading[] = rows.map((r) => ({ value: r.value, at: r.sampledAt }));

  if (readings.length === 0) {
    const ever = await prisma.usageSample.findFirst({
      where: { metric: EGRESS_METRIC },
      orderBy: { sampledAt: "desc" },
      select: { sampledAt: true },
    });
    return {
      sampling: ever !== null,
      cycleStart,
      cycleEnd,
      cycleBytes: 0,
      last24hBytes: null,
      projectedBytes: null,
      partial: ever !== null,
      lastReadingAt: ever?.sampledAt ?? null,
      dailyAverageBytes: null,
      estimatedCycleBytes: 0,
    };
  }

  const cycleBytes = countedEgress(readings);
  const dayAgo = now.getTime() - DAY_MS;
  const lastDay = readings.filter((r) => r.at.getTime() >= dayAgo);
  const first = readings[0]!;
  const partial = first.at.getTime() - cycleStart.getTime() > 2 * 3_600_000;
  const projected = projectCycleUsage({ used: cycleBytes, measuredFrom: first.at, now, cycleEnd });
  // Readings began after the cycle did: add the unmeasured start at the same rate.
  const elapsed = now.getTime() - first.at.getTime();
  const unmeasured = partial && elapsed > 0 ? (cycleBytes / elapsed) * (first.at.getTime() - cycleStart.getTime()) : 0;

  const weekAgo = now.getTime() - 7 * DAY_MS;
  const lastWeek = readings.filter((r) => r.at.getTime() >= weekAgo);
  const weekSpan = lastWeek.length >= 2 ? lastWeek[lastWeek.length - 1]!.at.getTime() - lastWeek[0]!.at.getTime() : 0;

  return {
    sampling: true,
    cycleStart,
    cycleEnd,
    cycleBytes,
    last24hBytes: lastDay.length >= 2 ? countedEgress(lastDay) : null,
    projectedBytes: projected === null ? null : projected + unmeasured,
    partial,
    lastReadingAt: readings[readings.length - 1]!.at,
    dailyAverageBytes: weekSpan >= DAY_MS ? (countedEgress(lastWeek) / weekSpan) * DAY_MS : null,
    estimatedCycleBytes: cycleBytes + unmeasured,
  };
}

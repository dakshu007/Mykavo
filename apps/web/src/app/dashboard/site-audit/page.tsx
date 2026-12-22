import type { Metadata } from "next";
import { IntentLink as Link } from "@/components/dashboard/intent-link";
import { SearchCheck } from "lucide-react";
import { prisma } from "@mykavo/database";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/dashboard/empty-state";
import { formatLimit, planLabel } from "@/config/plans";
import { getWorkspacePlan } from "@/lib/limits";
import { requireSession, getCurrentWorkspace } from "@/lib/session";
import { LiveRefresh } from "@/components/dashboard/live-refresh";
import { RunAuditButton } from "./run-audit-button";
import { healthTone, isAuditRunning } from "./report-ui";
import { AskKavoAuditCta } from "./ask-kavo-cta";
import { auditFixHref } from "@/lib/ask/audit-prompt";

export const metadata: Metadata = { title: "Site Audit - MyKavo" };

/**
 * Site Audit home: every website with its latest audit - health score,
 * issue counts, crawl size - and a run button. The agency answer to
 * "which client site needs technical SEO work this week?"
 */
export default async function SiteAuditPage() {
  const session = await requireSession();
  const workspace = await getCurrentWorkspace(session.user.id, session.user.name);
  const [plan, websites] = await Promise.all([
    getWorkspacePlan(workspace.id),
    prisma.website.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      url: true,
      // Summary columns only: the full row carries the issues JSON (up to
      // 100 URLs per check), which this page never shows.
      siteAudits: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          createdAt: true,
          completedAt: true,
          pagesCrawled: true,
          healthScore: true,
          errorCount: true,
          warningCount: true,
          noticeCount: true,
          errorMessage: true,
        },
      },
    },
    }),
  ]);

  if (websites.length === 0) {
    return (
      <EmptyState
        icon={SearchCheck}
        title="No websites yet"
        description="Add a website first - then run a technical SEO audit against it: crawlability, titles, links, security, and 70+ more checks."
      />
    );
  }

  // The site whose latest audit found the most errors (then warnings) is the
  // one the Ask Kavo call to action opens on.
  const worst = websites
    .filter((w) => {
      const a = w.siteAudits[0];
      return a?.status === "COMPLETED" && a.errorCount + a.warningCount + a.noticeCount > 0;
    })
    .sort(
      (a, b) =>
        b.siteAudits[0]!.errorCount - a.siteAudits[0]!.errorCount ||
        b.siteAudits[0]!.warningCount - a.siteAudits[0]!.warningCount,
    )[0];

  const runningAudits = websites
    .map((w) => w.siteAudits[0])
    .filter((a) => a !== undefined && isAuditRunning(a));

  return (
    <div className="space-y-6">
      {/* Re-renders when a running audit finishes - never meta refresh:
          Chrome fires a scheduled meta refresh even after client-side
          navigation, yanking the user back here from anywhere. */}
      {runningAudits.length > 0 && (
        <LiveRefresh
          query={`audits=${runningAudits.map((a) => a.id).join(",")}`}
          initial={runningAudits.map((a) => ({ status: a.status, progress: a.pagesCrawled }))}
        />
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Site Audit</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Technical SEO crawl - up to {formatLimit(plan.limits.siteAuditPages)} pages per
            audit on your {planLabel(plan)},{" "}
            {plan.limits.siteAuditsPerDay === Infinity ? "as many a day as you like" : `${plan.limits.siteAuditsPerDay}/day`}.
          </p>
        </div>
      </div>

      <AskKavoAuditCta
        site={worst?.url ?? null}
        heading={worst ? "Then let Ask Kavo fix what the audit found" : "Run the audit, then let Ask Kavo fix it"}
        body="Run the audit, connect your deployment, and Kavo works through the issues most important first: it finds the cause and, on Pro and Agency, prepares the fixes as a pull request. Nothing ships until you approve it and the checks and deploy preview pass."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {websites.map((website) => {
          const audit = website.siteAudits[0];
          const running = audit && isAuditRunning(audit);
          const timedOut =
            audit && !running && ["QUEUED", "RUNNING"].includes(audit.status);
          const hostname = (() => {
            try {
              return new URL(website.url).hostname;
            } catch {
              return website.url;
            }
          })();
          return (
            <Card key={website.id}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-ink">{website.name}</p>
                  <p className="truncate font-mono text-xs text-ink-faint">{hostname}</p>
                </div>
                {audit?.status === "COMPLETED" && audit.healthScore !== null ? (
                  <p className={`text-3xl font-semibold tabular-nums tracking-tight ${healthTone(audit.healthScore)}`}>
                    {audit.healthScore}
                    <span className="ml-0.5 text-sm font-normal text-ink-faint">%</span>
                  </p>
                ) : null}
              </div>

              {audit ? (
                running ? (
                  <p className="mt-4 inline-flex items-center gap-2 text-sm text-ink-secondary">
                    <span aria-hidden className="size-2 animate-pulse rounded-full bg-primary" />
                    Audit in progress - crawling up to {formatLimit(plan.limits.siteAuditPages)} pages…
                  </p>
                ) : audit.status === "FAILED" || timedOut ? (
                  <p className="mt-4 text-sm text-critical-strong">
                    {timedOut
                      ? "Last audit timed out - run it again."
                      : `Last audit failed${audit.errorMessage ? `: ${audit.errorMessage}` : "."}`}
                  </p>
                ) : (
                  <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px]">
                    <span className="font-medium text-critical-strong">{audit.errorCount} errors</span>
                    <span className="font-medium text-warning-strong">{audit.warningCount} warnings</span>
                    <span className="text-ink-secondary">{audit.noticeCount} notices</span>
                    <span className="text-ink-faint">
                      {audit.pagesCrawled} pages ·{" "}
                      {audit.completedAt?.toLocaleDateString("en-US", { dateStyle: "medium" })}
                    </span>
                  </div>
                )
              ) : (
                <p className="mt-4 text-sm text-ink-secondary">
                  Never audited - run the first crawl to get a health score.
                </p>
              )}

              <div className="mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
                {audit && audit.status === "COMPLETED" ? (
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <Link
                      href={`/dashboard/site-audit/${audit.id}`}
                      className="text-[13px] font-medium text-accent hover:underline"
                    >
                      View full report →
                    </Link>
                    {audit.errorCount + audit.warningCount + audit.noticeCount > 0 && (
                      <Link
                        href={auditFixHref(website.url)}
                        prefetch={false}
                        className="text-[13px] font-medium text-ink-secondary hover:text-ink hover:underline"
                      >
                        Fix with Ask Kavo →
                      </Link>
                    )}
                  </span>
                ) : (
                  <span />
                )}
                {!running && <RunAuditButton websiteId={website.id} small={Boolean(audit)} />}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

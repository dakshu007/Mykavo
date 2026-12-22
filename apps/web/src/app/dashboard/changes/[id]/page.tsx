import { IntentLink as Link } from "@/components/dashboard/intent-link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, BellOff, ExternalLink } from "lucide-react";
import { KavoMark } from "@/components/ask/kavo-mark";
import { prisma } from "@mykavo/database";
import { freePlanGapNote } from "@mykavo/email";
import { changeLocation, groupedPages, learnedOf, learnedSentence } from "@mykavo/shared/change-groups";
import { canUpdateBaseline as baselineUpdatable } from "@/lib/mobile/mapping";
import { getWorkspacePlan } from "@/lib/limits";
import { requireSession, getCurrentMembership } from "@/lib/session";
import { Card, CardHeader } from "@/components/ui/card";
import {
  ChangeCategoryChip,
  ChangeSeverityBadge,
  ChangeStatusBadge,
} from "@/components/dashboard/change-badges";
import { ChangeActions } from "@/components/dashboard/change-actions";
import { KeepAlertingButton } from "@/components/dashboard/keep-alerting-button";
import {
  ChangeNoteForm,
  ChangeNoteDeleteButton,
} from "@/components/dashboard/change-notes";
import { ScreenshotCompare } from "@/components/dashboard/screenshot-compare";
import { defaultCompareMode } from "@/lib/screenshot-compare";
import { ChangeExplanationCard } from "@/components/dashboard/change-explanation";
import { aiConfigured } from "@/lib/ai/client";
import { findChangeExplanation } from "@/lib/ai/explain-change";
import { trackAfterResponse } from "@/lib/product-events";
import { minutesBetween } from "@mykavo/shared/product-events";

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

interface BrokenLinkRow {
  url: string;
  /** Terminal HTTP status; 0 means unreachable. */
  status: number;
  /** Monitored pages linking to this URL. */
  pages: number;
}

/** Defensive parse of metadata.brokenLinks written by the comparison worker. */
function parseBrokenLinks(metadata: unknown): BrokenLinkRow[] {
  if (typeof metadata !== "object" || metadata === null) return [];
  const list = (metadata as { brokenLinks?: unknown }).brokenLinks;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (entry): entry is BrokenLinkRow =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as BrokenLinkRow).url === "string" &&
      typeof (entry as BrokenLinkRow).status === "number" &&
      typeof (entry as BrokenLinkRow).pages === "number",
  );
}

interface TextDiffView {
  removed: string[];
  added: string[];
  removedCount: number;
  addedCount: number;
  reordered: boolean;
}

/** Defensive parse of metadata.textDiff ("exact text changes", compare-scan.ts). */
function parseTextDiff(metadata: unknown): TextDiffView | null {
  if (typeof metadata !== "object" || metadata === null) return null;
  const raw = (metadata as { textDiff?: unknown }).textDiff;
  if (typeof raw !== "object" || raw === null) return null;
  const d = raw as Partial<TextDiffView>;
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
  if (!strings(d.removed) || !strings(d.added)) return null;
  if (typeof d.removedCount !== "number" || typeof d.addedCount !== "number") return null;
  return {
    removed: d.removed,
    added: d.added,
    removedCount: d.removedCount,
    addedCount: d.addedCount,
    reordered: d.reordered === true,
  };
}

/** Compact "2h ago"-style date for the notes thread. */
function relativeDate(d: Date): string {
  const mins = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString("en-US", { dateStyle: "medium" });
}

export default async function ChangeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { workspace, role } = await getCurrentMembership(session.user.id, session.user.name);
  const { id } = await params;

  const change = await prisma.changeEvent.findFirst({
    where: { id, website: { workspaceId: workspace.id } },
    include: {
      website: { select: { id: true, name: true, url: true } },
      monitoredPage: { select: { id: true, url: true, websiteId: true } },
      previousSnapshot: { select: { id: true, screenshotStorageKey: true, createdAt: true } },
      currentSnapshot: {
        select: { id: true, screenshotStorageKey: true, createdAt: true, errorCode: true },
      },
      notes: {
        include: { author: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!change) notFound();

  // Mixpanel: every view counts (after the page is sent); the key only guards retries.
  const viewedAt = new Date();
  trackAfterResponse(workspace.id, () => [
    {
      event: "change_viewed",
      dedupeKey: `${change.id}:${session.user.id}:${viewedAt.getTime()}`,
      time: viewedAt,
      build: () => ({
        alert_severity: change.severity.toLowerCase(),
        change_category: change.category.toLowerCase(),
        change_status: change.status.toLowerCase(),
        ai_explanation_available: aiConfigured(),
        time_since_detected_minutes: minutesBetween(change.detectedAt, viewedAt),
        viewer_role: role.toLowerCase(),
      }),
    },
  ]);

  // Free plan: how long before this scan MyKavo last checked the site. The
  // change happened somewhere in that gap - the honest case for daily checks.
  const plan = await getWorkspacePlan(workspace.id);
  let gapNote: string | null = null;
  if (plan.id === "free" && change.scanId) {
    const scan = await prisma.scan.findUnique({ where: { id: change.scanId }, select: { createdAt: true } });
    const previous = scan
      ? await prisma.scan.findFirst({
          where: {
            websiteId: change.websiteId,
            id: { not: change.scanId },
            status: { in: ["COMPLETED", "PARTIAL"] },
            completedAt: { lt: scan.createdAt },
          },
          orderBy: { completedAt: "desc" },
          select: { completedAt: true },
        })
      : null;
    if (scan && previous?.completedAt) {
      gapNote = freePlanGapNote({
        days: Math.round((scan.createdAt.getTime() - previous.completedAt.getTime()) / 86_400_000),
      });
    }
  }

  const showAi = aiConfigured();
  const explanation = showAi ? await findChangeExplanation(change.id) : null;

  // Notes are mutations - viewers read the thread but cannot write to it.
  const canWriteNotes = role === "OWNER" || role === "ADMIN" || role === "MEMBER";
  const canModerateNotes = role === "OWNER" || role === "ADMIN";

  const canUpdateBaseline = baselineUpdatable(change);
  const pages = groupedPages(change.metadata);
  const learned = learnedOf(change.metadata);
  const brokenLinks = parseBrokenLinks(change.metadata);
  const textDiff = parseTextDiff(change.metadata);
  const hasDiff =
    typeof change.metadata === "object" &&
    change.metadata !== null &&
    typeof (change.metadata as Record<string, unknown>).diffStorageKey === "string";

  const beforeSrc = change.previousSnapshot?.screenshotStorageKey
    ? `/api/snapshots/${change.previousSnapshot.id}/screenshot`
    : null;
  const afterSrc = change.currentSnapshot?.screenshotStorageKey
    ? `/api/snapshots/${change.currentSnapshot.id}/screenshot`
    : null;
  const diffSrc = hasDiff ? `/api/changes/${change.id}/diff` : null;
  // Storage cleanup released this change's images (an old superseded
  // baseline, or an account inactive for 60 days): say so, rather than
  // silently dropping the comparison a visual change is about.
  const diffReleased =
    typeof change.metadata === "object" &&
    change.metadata !== null &&
    (change.metadata as Record<string, unknown>).diffReleased === true;
  const imagesReleased =
    diffReleased ||
    (change.category === "VISUAL" &&
      ((change.previousSnapshot !== null && !change.previousSnapshot.screenshotStorageKey) ||
        (change.currentSnapshot !== null && !change.currentSnapshot.screenshotStorageKey)));
  const shotDate = (d: Date | undefined) =>
    d?.toLocaleDateString("en-US", { dateStyle: "medium" }) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/dashboard/changes?website=${change.websiteId}`}
          className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="size-3.5" aria-hidden /> Changes
        </Link>
        <div className="flex flex-wrap items-center gap-2.5">
          <ChangeSeverityBadge severity={change.severity} />
          <ChangeCategoryChip category={change.category} />
          <ChangeStatusBadge status={change.status} />
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink">{change.title}</h1>
        <p className="mt-1 font-mono text-[13px] text-ink-faint">
          {new URL(change.website.url).hostname}
          {change.monitoredPage ? "" : " · "}
          {changeLocation({ pageUrl: change.monitoredPage?.url ?? null, metadata: change.metadata })} ·{" "}
          {change.detectedAt.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" })}
        </p>
      </div>

      {gapNote && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-primary-soft px-5 py-4">
          <p className="max-w-2xl text-[13.5px] leading-6 text-ink">{gapNote}</p>
          <Link
            href="/dashboard/billing?from=change:gap"
            className="inline-flex h-9 shrink-0 items-center rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-contrast hover:bg-primary-hover"
          >
            Get daily checks
          </Link>
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-xl text-[15px] leading-7 text-ink">{change.description}</p>
          <ChangeActions
            changeId={change.id}
            status={change.status}
            canUpdateBaseline={canUpdateBaseline}
            pageCount={pages.length || 1}
          />
        </div>
        {learned && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-tile bg-surface px-4 py-3">
            <p className="flex min-w-0 max-w-xl items-start gap-2.5 text-[13.5px] leading-6 text-ink-secondary">
              <BellOff className="mt-1 size-4 shrink-0" aria-hidden />
              {learnedSentence(learned)}
            </p>
            {role !== "VIEWER" && <KeepAlertingButton changeId={change.id} />}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-[#151515] px-4 py-3 text-[13.5px] text-white">
          <KavoMark size={24} className="ring-1 ring-white/15 rounded-lg" />
          <span className="min-w-0 flex-1">Not sure what this means or how to fix it? Kavo can explain the cause and write the fix.</span>
          <Link
            href={`/ask?q=${encodeURIComponent(
              `Explain this change MyKavo detected on ${new URL(change.website.url).hostname}${change.monitoredPage ? pathOf(change.monitoredPage.url) : ""}: "${change.title}" (change id ${change.id}). What caused it, does it matter, and how do I fix it?`,
            )}`}
            prefetch={false}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#FFD400] px-3.5 py-1.5 text-[13px] font-semibold text-[#151515]"
          >
            Ask Kavo about this <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
        <p className="mt-4 border-t border-line pt-3 text-[13px] text-ink-secondary">
          No developer on hand?{" "}
          <Link
            href={`/services?change=${encodeURIComponent(change.id)}#request`}
            className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
          >
            Need help fixing this? <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </p>
      </Card>

      {showAi && (
        <ChangeExplanationCard changeId={change.id} initial={explanation} />
      )}

      {/* Notes thread */}
      <Card>
        <CardHeader title="Notes" />
        {change.notes.length === 0 ? (
          <p className="text-sm text-ink-secondary">
            No notes yet.
            {canWriteNotes ? " Leave context for your team - root cause, next steps, who's on it." : ""}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {change.notes.map((note) => (
              <li key={note.id} className="flex gap-3 py-3.5 first:pt-0">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[13px] font-semibold text-accent"
                >
                  {note.author.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px]">
                    <span className="font-medium text-ink">{note.author.name}</span>{" "}
                    <span className="text-ink-faint">· {relativeDate(note.createdAt)}</span>
                  </p>
                  <p className="mt-1 text-sm leading-6 whitespace-pre-wrap break-words text-ink">
                    {note.body}
                  </p>
                </div>
                {(note.author.id === session.user.id || canModerateNotes) && (
                  <ChangeNoteDeleteButton changeId={change.id} noteId={note.id} />
                )}
              </li>
            ))}
          </ul>
        )}
        {canWriteNotes && <ChangeNoteForm changeId={change.id} />}
      </Card>

      {/* Before / after values */}
      {(change.previousValue || change.currentValue) && (
        <Card>
          <CardHeader title="What changed" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="label-micro mb-2">Baseline</p>
              <div className="rounded-tile bg-success-soft px-4 py-3 font-mono text-[13px] break-words text-success-strong">
                {change.previousValue ?? (pages.length > 0 ? "Different on each page, listed below" : "-")}
              </div>
            </div>
            <div>
              <p className="label-micro mb-2">Current</p>
              <div className="rounded-tile bg-critical-soft px-4 py-3 font-mono text-[13px] break-words text-critical-strong">
                {change.currentValue ?? (pages.length > 0 ? "Different on each page, listed below" : "-")}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* The same change on several pages: each page with its own values */}
      {pages.length > 0 && (
        <Card>
          <CardHeader title={`Pages (${pages.length})`} />
          <ul className="divide-y divide-line">
            {pages.map((p) => {
              // Shown once above when every page has the same values.
              const before = change.previousValue === null ? p.previous : null;
              const after = change.currentValue === null ? p.current : null;
              return (
                <li key={p.pageId} className="py-3 first:pt-0 last:pb-0">
                  <Link
                    href={`/dashboard/websites/${change.websiteId}/pages/${p.pageId}`}
                    className="font-mono text-[13px] font-medium break-all text-ink hover:text-accent"
                  >
                    {pathOf(p.url)}
                  </Link>
                  {p.note && <p className="mt-1 text-[13px] leading-5 break-words text-ink-secondary">{p.note}</p>}
                  {(before || after) && (
                    <p className="mt-1 text-[13px] leading-5 break-words text-ink-secondary">
                      {before && (
                        <>
                          <span className="sr-only">Before: </span>
                          {before}
                        </>
                      )}
                      {before && after && <ArrowRight className="mx-1.5 inline size-3.5 text-ink-faint" aria-hidden />}
                      {after && (
                        <span className="text-ink">
                          <span className="sr-only">Now: </span>
                          {after}
                        </span>
                      )}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* Exact text changes: the lines removed and added since the baseline */}
      {textDiff && (
        <Card>
          <CardHeader title="Text changes" className="mb-1" />
          <p className="mb-4 text-sm text-ink-secondary">
            {textDiff.removedCount + textDiff.addedCount === 0
              ? "The same lines are on the page, in a different order."
              : `${textDiff.removedCount} ${textDiff.removedCount === 1 ? "line" : "lines"} removed, ${textDiff.addedCount} added since the baseline.`}
          </p>
          {textDiff.removedCount + textDiff.addedCount > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="label-micro mb-2">Removed</p>
                {textDiff.removed.length === 0 ? (
                  <p className="text-sm text-ink-faint">Nothing removed.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {textDiff.removed.map((line, i) => (
                      <li
                        key={`r${i}`}
                        className="rounded-tile bg-critical-soft px-3 py-2 text-[13px] leading-5 break-words text-critical-strong"
                      >
                        <span aria-hidden className="mr-1.5 font-mono">-</span>
                        <span className="sr-only">Removed: </span>
                        {line}
                      </li>
                    ))}
                  </ul>
                )}
                {textDiff.removedCount > textDiff.removed.length && (
                  <p className="mt-2 text-xs text-ink-faint">
                    and {textDiff.removedCount - textDiff.removed.length} more
                  </p>
                )}
              </div>
              <div>
                <p className="label-micro mb-2">Added</p>
                {textDiff.added.length === 0 ? (
                  <p className="text-sm text-ink-faint">Nothing added.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {textDiff.added.map((line, i) => (
                      <li
                        key={`a${i}`}
                        className="rounded-tile bg-success-soft px-3 py-2 text-[13px] leading-5 break-words text-success-strong"
                      >
                        <span aria-hidden className="mr-1.5 font-mono">+</span>
                        <span className="sr-only">Added: </span>
                        {line}
                      </li>
                    ))}
                  </ul>
                )}
                {textDiff.addedCount > textDiff.added.length && (
                  <p className="mt-2 text-xs text-ink-faint">
                    and {textDiff.addedCount - textDiff.added.length} more
                  </p>
                )}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Broken internal links (site-wide LINKS events carry the full list) */}
      {brokenLinks.length > 0 && (
        <Card>
          <CardHeader title={`Broken links (${brokenLinks.length})`} />
          <ul className="divide-y divide-line">
            {brokenLinks.map((link) => (
              <li
                key={link.url}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 first:pt-0 last:pb-0"
              >
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 max-w-full truncate font-mono text-[13px] font-medium text-ink hover:text-accent"
                >
                  {pathOf(link.url)}
                </a>
                <span className="rounded-full bg-critical-soft px-2.5 py-0.5 text-[12px] font-semibold text-critical-strong">
                  {link.status === 0 ? "Unreachable" : `HTTP ${link.status}`}
                </span>
                <span className="text-[13px] text-ink-secondary">
                  linked from {link.pages} page{link.pages === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Screenshots (visual changes carry a diff too) */}
      {(beforeSrc || afterSrc || imagesReleased) && (
        <Card>
          <CardHeader title="Before and after" />
          {imagesReleased && (
            <p className="mb-3 text-[13px] leading-5 text-ink-secondary">
              Some images for this change are no longer stored. MyKavo keeps screenshots for the current and the previous
              baseline and clears older ones to keep storage small; the text details below are kept.
            </p>
          )}
          <ScreenshotCompare
            missingLabel="Screenshot no longer stored"
            beforeSrc={beforeSrc}
            afterSrc={afterSrc}
            diffSrc={diffSrc}
            beforeLabel={shotDate(change.previousSnapshot?.createdAt)}
            afterLabel={shotDate(change.currentSnapshot?.createdAt)}
            initialMode={defaultCompareMode(
              { hasBefore: !!beforeSrc, hasAfter: !!afterSrc, hasDiff },
              change.category === "VISUAL",
            )}
          />
        </Card>
      )}

      {/* Technical metadata */}
      <Card>
        <CardHeader
          title="Details"
          action={
            change.monitoredPage ? (
              <Link
                href={`/dashboard/websites/${change.monitoredPage.websiteId}/pages/${change.monitoredPage.id}`}
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent hover:underline"
              >
                View page baseline <ExternalLink className="size-3.5" aria-hidden />
              </Link>
            ) : undefined
          }
        />
        <dl className="divide-y divide-line">
          {[
            ["Change type", change.changeType],
            ["Category", change.category],
            ["Severity", change.severity],
            ["Website", change.website.name],
            ["Detected", change.detectedAt.toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" })],
          ].map(([k, v]) => (
            <div key={k} className="flex gap-4 py-2.5">
              <dt className="w-32 shrink-0 text-[13px] font-medium text-ink-secondary">{k}</dt>
              <dd className="min-w-0 break-words font-mono text-[13px] text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}

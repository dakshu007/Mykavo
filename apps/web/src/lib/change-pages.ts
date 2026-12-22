import type { BaselineTarget } from "@mykavo/database";
import { groupedPages } from "@mykavo/shared/change-groups";

/**
 * The page snapshots "Update baseline" on this change would promote: its own
 * page, or every page of a change found on several. Empty for a site-wide
 * change (robots.txt, sitemap), which has no baseline.
 */
export function baselineTargets(change: {
  monitoredPageId: string | null;
  currentSnapshotId: string | null;
  metadata: unknown;
}): BaselineTarget[] {
  if (change.monitoredPageId) {
    return change.currentSnapshotId
      ? [{ monitoredPageId: change.monitoredPageId, pageSnapshotId: change.currentSnapshotId }]
      : [];
  }
  return groupedPages(change.metadata)
    .filter((p) => typeof p.snapshot === "string")
    .map((p) => ({ monitoredPageId: p.pageId, pageSnapshotId: p.snapshot }));
}

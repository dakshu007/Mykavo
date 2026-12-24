/**
 * Which analytics tags each page is expected to have: the ones its approved
 * baseline had. The scanner looks a little longer for exactly these when they
 * are missing (delayed-tags.ts in @mykavo/scanner).
 */

import { prisma } from "@mykavo/database";
import { identifyScriptService, isAnalyticsScriptService } from "@mykavo/shared";
import type { ArtifactStorage } from "@mykavo/scanner";
import { logger } from "./logger";
import { loadSnapshotHistory } from "./scan-history-store";

/**
 * One small query for the whole scan; each page's script list is read from
 * object storage only when that page's turn comes. Any failure means "none
 * expected": the page is then scanned exactly as without this.
 */
export async function expectedTagsLoader(args: {
  scanId: string;
  websiteId: string;
  workspaceId: string;
  storage: ArtifactStorage;
}): Promise<(monitoredPageId: string) => Promise<string[]>> {
  const { scanId, websiteId, workspaceId, storage } = args;
  const warn = (err: unknown, monitoredPageId?: string) =>
    logger.warn("expected analytics tags not loaded", {
      scanId,
      websiteId,
      workspaceId,
      monitoredPageId,
      error: err instanceof Error ? err.message : String(err),
    });

  const baselines = await prisma.baseline
    .findMany({
      where: { websiteId, status: "ACTIVE" },
      select: {
        monitoredPageId: true,
        pageSnapshot: { select: { id: true, scanId: true, monitoredPageId: true, linkCount: true } },
      },
    })
    .catch((err: unknown) => {
      warn(err);
      return [];
    });
  const snapshots = new Map(baselines.map((b) => [b.monitoredPageId, b.pageSnapshot]));

  return async (monitoredPageId) => {
    const snapshot = snapshots.get(monitoredPageId);
    if (!snapshot) return [];
    try {
      const { scripts } = await loadSnapshotHistory(storage, workspaceId, snapshot);
      const services = scripts.map((s) => identifyScriptService(s.src));
      return [...new Set(services.filter((s): s is string => isAnalyticsScriptService(s)))];
    } catch (err) {
      warn(err, monitoredPageId);
      return [];
    }
  };
}

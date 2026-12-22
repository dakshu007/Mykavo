import { prisma, type AccountDeletion } from "@mykavo/database";
import { logger } from "@/lib/logger";

export interface Deletions {
  total: number;
  rows: (Omit<AccountDeletion, "createdAt"> & { createdAt: string })[];
}

/** The latest deleted accounts and why, for Tracking. Holds nothing that says who. */
export async function loadDeletions(): Promise<Deletions> {
  try {
    const [total, rows] = await Promise.all([
      prisma.accountDeletion.count(),
      prisma.accountDeletion.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    ]);
    return { total, rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
  } catch (err) {
    // Before the migration has run: Tracking itself must still open.
    logger.warn("deleted accounts could not be read", { error: err instanceof Error ? err.message : String(err) });
    return { total: 0, rows: [] };
  }
}

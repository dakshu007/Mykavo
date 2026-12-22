/** Search Console rows as Ask Kavo reads them. Pure, so it is tested without a server. */

export interface SearchRow {
  dimension: string;
  period: string;
  key: string;
  clicks: number;
  impressions: number;
  position: number;
}

/** The rows of one kind with the most clicks now, each with its clicks in the 28 days before. */
export function topRows(rows: readonly SearchRow[], dimension: string, max: number) {
  const mine = rows.filter((r) => r.dimension === dimension);
  const before = new Map(mine.filter((r) => r.period === "PREVIOUS").map((r) => [r.key, r.clicks]));
  return mine
    .filter((r) => r.period === "CURRENT")
    .slice(0, max)
    .map((r) => ({
      name: r.key,
      clicks: r.clicks,
      clicksBefore: before.get(r.key) ?? 0,
      impressions: r.impressions,
      position: Math.round(r.position * 10) / 10,
    }));
}

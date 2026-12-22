import { describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));

import { topRows } from "./tools";

describe("top searches from Search Console", () => {
  const row = (period: string, key: string, clicks: number, dimension = "QUERY") => ({ dimension, period, key, clicks, impressions: clicks * 10, position: 4.26 });

  it("lists the current period with the clicks from the one before", () => {
    const rows = [row("CURRENT", "shoes", 40), row("PREVIOUS", "shoes", 55), row("CURRENT", "boots", 10), row("CURRENT", "/x", 9, "PAGE")];
    expect(topRows(rows, "QUERY", 5)).toEqual([
      { name: "shoes", clicks: 40, clicksBefore: 55, impressions: 400, position: 4.3 },
      { name: "boots", clicks: 10, clicksBefore: 0, impressions: 100, position: 4.3 },
    ]);
    expect(topRows(rows, "QUERY", 1)).toHaveLength(1);
    expect(topRows(rows, "PAGE", 5)[0]!.name).toBe("/x");
  });
});

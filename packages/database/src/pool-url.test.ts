import { describe, expect, it } from "vitest";
import { withParallelQueries } from "./pool-url";

describe("withParallelQueries", () => {
  it("lets a pooled serverless connection run queries side by side", () => {
    expect(withParallelQueries("postgresql://u:p%40ss@pool.test:6543/db?pgbouncer=true&connection_limit=1")).toBe(
      "postgresql://u:p%40ss@pool.test:6543/db?pgbouncer=true&connection_limit=5",
    );
    expect(withParallelQueries("postgresql://u:p@pool.test/db?connection_limit=1&pgbouncer=true")).toBe(
      "postgresql://u:p@pool.test/db?connection_limit=5&pgbouncer=true",
    );
  });
  it.each([
    [undefined],
    ["not a url"],
    ["postgresql://u:p@h/db"],
    ["postgresql://u:p@h/db?connection_limit=1"],
    ["postgresql://u:p@h/db?pgbouncer=true&connection_limit=10"],
    ["postgresql://u:p@h:5432/db?connection_limit=5"],
  ])("leaves %s exactly as configured", (url) => {
    expect(withParallelQueries(url)).toBeUndefined();
  });
});

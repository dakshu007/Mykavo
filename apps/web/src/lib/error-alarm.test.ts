import { afterEach, describe, expect, it, vi } from "vitest";
import { isExpectedRequestError } from "./error-alarm";
import { logger, setErrorSink } from "./logger";

afterEach(() => {
  setErrorSink(() => undefined);
  vi.restoreAllMocks();
});

describe("error alarm", () => {
  it("hears every logged error, and nothing milder", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sink = vi.fn();
    setErrorSink(sink);
    const err = new Error("boom");
    logger.warn("careful");
    logger.error("x failed", { scanId: "s1" }, err);
    logger.child({ workspaceId: "w1" }).error("y failed");
    expect(sink.mock.calls).toEqual([
      ["x failed", { scanId: "s1" }, err],
      ["y failed", { workspaceId: "w1" }, undefined],
    ]);
  });

  it("skips visitors who left and actions of an older release", () => {
    expect(isExpectedRequestError(new Error("aborted"))).toBe(true);
    expect(isExpectedRequestError(Object.assign(new Error("read"), { code: "ECONNRESET" }))).toBe(true);
    expect(isExpectedRequestError(new Error('Failed to find Server Action "x"'))).toBe(true);
    expect(isExpectedRequestError(new Error("Transaction aborted by the database"))).toBe(false);
    expect(isExpectedRequestError(null)).toBe(false);
  });
});

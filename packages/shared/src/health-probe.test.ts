import { describe, expect, it, vi } from "vitest";
import { UnsafeUrlError } from "./ssrf";
import { oncePerAddress, probeUptime } from "./health-probe";

const quiet = new Date("2026-12-22T10:20:00Z");
const topOfHour = new Date("2026-12-22T10:01:00Z");
const answer = (status: number) => ({ status, responseTimeMs: 40 });

describe("probeUptime", () => {
  it("asks for headers only when the site is healthy", async () => {
    const fetcher = vi.fn(async () => answer(200));
    expect(await probeUptime("https://a.test/", quiet, fetcher)).toEqual({ up: true, httpStatus: 200, responseTimeMs: 40, errorCode: null });
    expect(fetcher.mock.calls).toEqual([["https://a.test/", "HEAD"]]);
  });

  it.each([405, 501, 403, 404, 500])("never calls a site down on a HEAD answer of %i alone", async (status) => {
    const fetcher = vi.fn(async (_url: string, method: string) => answer(method === "HEAD" ? status : 200));
    expect((await probeUptime("https://a.test/", quiet, fetcher)).up).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("falls back to GET when HEAD hangs up", async () => {
    const fetcher = vi.fn(async (_url: string, method: string) => {
      if (method === "HEAD") throw new UnsafeUrlError("FETCH_FAILED", "closed");
      return answer(200);
    });
    expect((await probeUptime("https://a.test/", quiet, fetcher)).up).toBe(true);
  });

  it("reports a real outage with the GET's status", async () => {
    const result = await probeUptime("https://a.test/", quiet, async () => answer(503));
    expect(result).toMatchObject({ up: false, httpStatus: 503, errorCode: "HTTP_503" });
  });

  it("reports timeouts and blocked addresses as before", async () => {
    const fail = (code: "TIMEOUT" | "BLOCKED_IP") => async () => {
      throw new UnsafeUrlError(code, "x");
    };
    expect((await probeUptime("https://a.test/", quiet, fail("TIMEOUT"))).errorCode).toBe("TIMEOUT");
    expect((await probeUptime("https://a.test/", quiet, fail("BLOCKED_IP"))).errorCode).toBe("BLOCKED_ADDRESS");
  });

  it("asks for the page itself once an hour, catching a site only GET shows broken", async () => {
    const fetcher = vi.fn(async (_url: string, method: string) => answer(method === "HEAD" ? 200 : 500));
    expect((await probeUptime("https://a.test/", topOfHour, fetcher)).up).toBe(false);
    expect(fetcher.mock.calls).toEqual([["https://a.test/", "GET"]]);
  });
});

describe("oncePerAddress", () => {
  it("shares one check between workspaces watching the same site", async () => {
    const check = vi.fn(async (url: string) => url.length);
    const once = oncePerAddress(check);
    await Promise.all([once("https://a.test/"), once("https://a.test/"), once("https://b.test/")]);
    expect(check).toHaveBeenCalledTimes(2);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/lib/logger";
import { POST } from "./route";

const post = (body: unknown, ip = "203.0.113.1") =>
  POST(
    new Request("https://mykavo.app/api/client-error", {
      method: "POST",
      headers: { "content-type": "application/json", "x-nf-client-connection-ip": ip },
      body: JSON.stringify(body),
    }),
  );

describe("POST /api/client-error", () => {
  const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
  beforeEach(() => error.mockClear());

  it("reports a browser error without personal data", async () => {
    const res = await post({ kind: "error", name: "TypeError", message: "no cart for dana@example.com", stack: "x\n    at a (https://mykavo.app/a.js:1:2)", path: "/dashboard?token=abc" });
    expect(res.status).toBe(204);
    expect(error).toHaveBeenCalledTimes(1);
    const [title, context, err] = error.mock.calls[0]!;
    expect(title).toBe("browser error: no cart for [email]");
    expect(err).toMatchObject({ name: "TypeError", message: "no cart for [email]" });
    expect(JSON.stringify([context, String((err as Error).stack)])).not.toMatch(/dana|token/);
  });

  it("ignores noise and anything malformed, always with 204", async () => {
    for (const body of [null, {}, { kind: "other", message: "x" }, { kind: "error", message: "ResizeObserver loop limit exceeded" }, { kind: "error", message: "x".repeat(5_000) }]) {
      expect((await post(body, "203.0.113.2")).status).toBe(204);
    }
    expect(error).not.toHaveBeenCalled();
  });

  it("stops listening to one visitor who floods it", async () => {
    for (let i = 0; i < 40; i++) await post({ kind: "error", message: `boom ${i}` }, "203.0.113.3");
    expect(error).toHaveBeenCalledTimes(20);
  });
});

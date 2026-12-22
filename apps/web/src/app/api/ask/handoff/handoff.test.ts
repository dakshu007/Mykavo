import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), generate: vi.fn(), verify: vi.fn(), member: vi.fn(), jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (n: string) => (mocks.jar.has(n) ? { value: mocks.jar.get(n) } : undefined) }),
}));
vi.mock("@/lib/session", () => ({ getSession: mocks.getSession }));
vi.mock("@/lib/auth", () => ({ auth: { api: { generateOneTimeToken: mocks.generate, verifyOneTimeToken: mocks.verify } } }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@mykavo/database", () => ({ prisma: { workspaceMember: { findFirst: mocks.member } } }));

import { POST as issue } from "./route";
import { POST as redeem } from "../session/route";

const TOKEN = "t".repeat(32);
const ask = (origin: string | null) =>
  new Request("https://mykavo.app/api/ask/handoff", { method: "POST", headers: origin ? { origin } : {} });
const swap = (body: unknown, h: Record<string, string> = {}) =>
  new Request("https://ask.mykavo.app/api/ask/session", {
    method: "POST",
    headers: { host: "ask.mykavo.app", origin: "https://ask.mykavo.app", ...h },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.jar.clear();
  mocks.getSession.mockResolvedValue({ user: { id: "u1" } });
  mocks.generate.mockResolvedValue({ token: TOKEN });
  mocks.verify.mockResolvedValue({
    headers: new Headers([["set-cookie", "__Secure-better-auth.session_token=abc; HttpOnly; Secure; SameSite=Lax; Path=/"]]),
    response: { user: { id: "u1" } },
  });
});

describe("handing a sign-in to ask.mykavo.app", () => {
  it("gives a token to ask.mykavo.app and to no other origin", async () => {
    for (const origin of [null, "https://evil.example", "https://mykavo.app", "https://ask.mykavo.app.evil.example", "null"]) {
      expect((await issue(ask(origin))).status, String(origin)).toBe(403);
    }
    expect(mocks.generate).not.toHaveBeenCalled();
    mocks.jar.set("mykavo-workspace", "ws_1").set("mk_consent", "essential");
    const res = await issue(ask("https://ask.mykavo.app"));
    expect(res.headers.get("access-control-allow-origin")).toBe("https://ask.mykavo.app");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ token: TOKEN, workspaceId: "ws_1", consent: "essential" });
  });

  it("says nothing to someone who is not signed in", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await issue(ask("https://ask.mykavo.app"))).status).toBe(204);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("swaps the token only on ask.mykavo.app, from its own page", async () => {
    expect((await redeem(swap({ token: TOKEN }, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await redeem(swap({ token: TOKEN }, { host: "mykavo.app" }))).status).toBe(403);
    expect((await redeem(swap({ token: "short" }))).status).toBe(400);
    expect(mocks.verify).not.toHaveBeenCalled();
    const res = await redeem(swap({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).toContain("session_token=abc");
  });

  it("sets the workspace only when the person belongs to it", async () => {
    mocks.member.mockResolvedValue(null);
    expect((await redeem(swap({ token: TOKEN, workspaceId: "ws_other" }))).headers.getSetCookie().join()).not.toContain("mykavo-workspace");
    mocks.member.mockResolvedValue({ workspaceId: "ws_1" });
    const both = (await redeem(swap({ token: TOKEN, workspaceId: "ws_1" }))).headers.getSetCookie().join();
    expect(both).toContain("mykavo-workspace=ws_1");
    expect(both).toContain("session_token=abc");
    expect(mocks.member).toHaveBeenLastCalledWith(expect.objectContaining({ where: { workspaceId: "ws_1", userId: "u1" } }));
  });

  it("refuses a used or expired token", async () => {
    mocks.verify.mockRejectedValue(new Error("Invalid token"));
    const res = await redeem(swap({ token: TOKEN }));
    expect(res.status).toBe(401);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});

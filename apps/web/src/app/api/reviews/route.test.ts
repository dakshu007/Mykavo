import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: null as null | { id: string; name: string; email: string; emailVerified: boolean; createdAt: Date },
  saved: [] as Record<string, unknown>[],
  mails: [] as { subject: string; replyTo?: string }[],
  again: false,
  mailFails: false,
}));
vi.mock("@/lib/session", () => ({
  getSession: async () => (state.user ? { user: state.user } : null),
  resolveCurrentMembership: async () => ({ workspace: { id: "w1" }, role: "OWNER" }),
}));
vi.mock("@/lib/limits", () => ({ getWorkspacePlan: async () => ({ id: "free", name: "Free" }) }));
vi.mock("@/lib/env", () => ({ env: { APP_URL: "https://mykavo.app" } }));
vi.mock("@/lib/security/rate-limit", () => ({ rateLimit: () => ({ allowed: true }) }));
vi.mock("@mykavo/database", () => ({
  prisma: {},
  isInternalEmail: () => false,
  platformAdminEmails: () => ["admin@example.com"],
  submitReview: async (_db: unknown, input: Record<string, unknown>) => {
    if (state.again) return { ok: false, reason: "already" };
    state.saved.push(input);
    return { ok: true, id: "r1", credits: 25 };
  },
}));
vi.mock("@mykavo/email", () => ({
  lowReviewEmail: (d: { rating: number }) => ({ subject: `${d.rating} stars`, html: "", text: "" }),
  sendEmail: async (m: { subject: string }) => {
    if (state.mailFails) throw new Error("mail down");
    state.mails.push(m);
    return { ok: true };
  },
}));

import { POST } from "./route";

const send = (body: unknown) => POST(new Request("https://mykavo.app/api/reviews", { method: "POST", body: JSON.stringify(body) }));
const good = { rating: 5, text: "  ", canPublish: false, source: "ask" };

beforeEach(() => {
  state.user = { id: "u1", name: "Alex", email: "alex@example.com", emailVerified: true, createdAt: new Date("2026-01-01") };
  state.saved = [];
  state.mails = [];
  state.again = false;
  state.mailFails = false;
});

describe("POST /api/reviews", () => {
  it("saves it for the signed-in person's own workspace, whatever the body says", async () => {
    const res = await send({ ...good, userId: "someone", workspaceId: "other", credits: 9999 });
    expect(await res.json()).toEqual({ ok: true, credits: 25 });
    expect(state.saved).toEqual([{ userId: "u1", workspaceId: "w1", plan: "free", rating: 5, text: null, canPublish: false, source: "ask" }]);
  });

  it("emails the admin for 1 to 3 stars only, and gives the same credits", async () => {
    for (const rating of [1, 2, 3, 4, 5]) expect((await (await send({ ...good, rating })).json()).credits).toBe(25);
    expect(state.mails.map((m) => m.subject)).toEqual(["1 stars", "2 stars", "3 stars"]);
    expect(state.mails[0]?.replyTo).toBe("alex@example.com");
  });

  it("keeps the review when the email fails", async () => {
    state.mailFails = true;
    expect((await send({ ...good, rating: 1 })).status).toBe(200);
  });

  it("refuses strangers, new accounts, a second review and bad input", async () => {
    for (const rating of [0, 6, 4.5, "5"]) expect((await send({ ...good, rating })).status).toBe(400);
    expect((await send({ ...good, text: "x".repeat(1001) })).status).toBe(400);
    state.again = true;
    expect((await send(good)).status).toBe(409);
    state.user = { ...state.user!, createdAt: new Date() };
    expect((await send(good)).status).toBe(403);
    state.user = null;
    expect((await send(good)).status).toBe(401);
    expect(state.saved).toEqual([]);
  });
});

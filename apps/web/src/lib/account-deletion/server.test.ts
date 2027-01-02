import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  plan: vi.fn(),
  rows: vi.fn(),
  cancel: vi.fn(),
  purge: vi.fn(),
  storage: vi.fn(),
  contact: vi.fn(),
  person: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@mykavo/database", () => ({
  prisma: { user: { findUnique: m.findUnique }, accountDeletion: { create: m.create } },
  planAccountDeletion: m.plan,
  deleteAccountRows: m.rows,
}));
vi.mock("@mykavo/email", () => ({
  accountDeletedEmail: () => ({ subject: "s", html: "h", text: "t" }),
  brevoConfigured: () => true,
  brevoDeleteContact: m.contact,
  customerIoPeopleConfigured: () => true,
  customerIoDeletePerson: m.person,
  sendEmail: m.send,
}));
vi.mock("@mykavo/scanner/storage", () => ({ getDefaultStorage: () => ({ delete: m.storage }) }));
vi.mock("@/lib/queue", () => ({ enqueueArtifactPurge: m.purge }));
vi.mock("@/lib/billing/dodo-api", () => ({ cancelSubscriptionNow: m.cancel }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { deleteAccount } from "./server";

const plan = {
  user: { id: "u1", name: "Sam", email: "sam@example.com", image: `/api/avatars/${"a".repeat(32)}.png`, createdAt: new Date() },
  workspaces: [{ id: "w1", name: "W", websites: 1, brandLogoUrl: null }],
  teammates: 0,
  websites: 1,
  plan: "pro",
  dodoSubscriptionIds: ["sub_1", "sub_2"],
  shopifyBilledShops: [] as string[],
};
const input = { userId: "u1", source: "self", reason: "other", feedback: "bye", notify: true } as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ADMIN_EMAILS", "boss@example.com");
  m.findUnique.mockResolvedValue({ email: "sam@example.com", emailVerified: true });
  m.plan.mockResolvedValue(plan);
  m.rows.mockResolvedValue({ filesQueued: 3 });
  m.send.mockResolvedValue({ ok: true });
});

describe("deleteAccount", () => {
  it("cancels every subscription before deleting anything", async () => {
    expect(await deleteAccount(input)).toEqual({ ok: true, emailed: true });
    expect(m.cancel.mock.calls.map((c) => c[0])).toEqual(["sub_1", "sub_2"]);
    expect(m.cancel.mock.invocationCallOrder[1]!).toBeLessThan(m.rows.mock.invocationCallOrder[0]!);
    expect(m.purge).toHaveBeenCalledWith({ workspaceId: "w1" });
    expect(m.storage).toHaveBeenCalledWith(`avatars/${"a".repeat(32)}.png`);
    expect(m.contact).toHaveBeenCalledWith("sam@example.com");
    expect(m.person).toHaveBeenCalledWith("sam@example.com");
  });

  it("deletes nothing when billing cannot be stopped", async () => {
    m.cancel.mockRejectedValueOnce(new Error("Dodo is down"));
    expect(await deleteAccount(input)).toMatchObject({ ok: false, code: "billing" });
    expect(m.rows).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });

  it("refuses a MyKavo admin and a store billed by Shopify", async () => {
    m.findUnique.mockResolvedValueOnce({ email: "boss@example.com", emailVerified: true });
    expect(await deleteAccount(input)).toMatchObject({ ok: false, code: "admin" });
    m.plan.mockResolvedValueOnce({ ...plan, shopifyBilledShops: ["a.myshopify.com"] });
    expect(await deleteAccount(input)).toMatchObject({ ok: false, code: "shopify" });
    expect(m.cancel).not.toHaveBeenCalled();
    expect(m.rows).not.toHaveBeenCalled();
  });

  it("stores the reason without anything that says who it was", async () => {
    await deleteAccount(input);
    const { data } = m.create.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(data).toMatchObject({ source: "self", reason: "other", feedback: "bye", plan: "pro", websites: 1 });
    expect(JSON.stringify(data)).not.toMatch(/sam|u1|w1/i);
  });

  it("still succeeds when a follow-up step fails", async () => {
    m.contact.mockRejectedValueOnce(new Error("Brevo"));
    m.person.mockRejectedValueOnce(new Error("Customer.io"));
    m.create.mockRejectedValueOnce(new Error("no table"));
    m.send.mockResolvedValueOnce({ ok: false, error: "bounced" });
    expect(await deleteAccount(input)).toEqual({ ok: true, emailed: false });
  });

  it("sends no email when the admin chose not to", async () => {
    expect(await deleteAccount({ ...input, source: "admin", notify: false })).toEqual({ ok: true, emailed: false });
    expect(m.send).not.toHaveBeenCalled();
  });
});

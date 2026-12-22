import { describe, expect, it, vi } from "vitest";

const changeSubscriptionPlan = vi.fn<(id: string, args: { productId: string; direction: string }) => Promise<void>>(
  async () => undefined,
);
let planId = "pro";

vi.mock("@/lib/api-auth", () => ({
  getApiContext: async () => ({ workspace: { id: "ws1" } }),
  requireRole: () => null,
}));
vi.mock("@/lib/billing/subscription", () => ({
  getWorkspaceSubscription: async () => ({
    planId,
    billedBy: "dodo",
    dodoSubscriptionId: "sub_1",
    billingInterval: "month",
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
  }),
}));
vi.mock("@/lib/billing/dodo-api", () => ({ changeSubscriptionPlan, dodoApiConfigured: () => true }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { POST } = await import("./route");
const { productIdForPlan } = await import("@/lib/billing/config");

const change = (plan: string) =>
  POST(new Request("https://app.test/api/billing/change-plan", { method: "POST", body: JSON.stringify({ plan }) }));

describe("POST /api/billing/change-plan", () => {
  it("refuses a move to the retired Starter plan", async () => {
    const res = await change("starter");
    expect(res.status).toBe(400);
    expect(changeSubscriptionPlan).not.toHaveBeenCalled();
  });

  it("still upgrades a leftover Starter subscription to Pro", async () => {
    planId = "starter";
    const res = await change("pro");
    expect(res.status).toBe(200);
    expect(changeSubscriptionPlan).toHaveBeenCalledWith("sub_1", { productId: productIdForPlan("pro"), direction: "upgrade" });
  });
});

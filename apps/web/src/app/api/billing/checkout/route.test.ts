import { beforeEach, describe, expect, it, vi } from "vitest";

const createCheckoutIntent = vi.fn(async () => undefined);
const createCheckoutSession = vi.fn<(args: { productId: string; metadata: Record<string, string> }) => Promise<string>>(
  async () => "https://checkout.test/session",
);

vi.mock("@mykavo/database", () => ({ prisma: {}, createCheckoutIntent }));
vi.mock("@/lib/session", () => ({
  requireSession: async () => ({ user: { id: "u1", name: "A", email: "a@b.test" } }),
  getCurrentMembership: async () => ({ workspace: { id: "ws1" }, role: "OWNER" }),
}));
vi.mock("@/lib/team", () => ({ canManageBilling: () => true }));
vi.mock("@/lib/billing/subscription", () => ({ getWorkspaceSubscription: async () => null }));
vi.mock("@/lib/billing/dodo-api", () => ({ createCheckoutSession, dodoApiConfigured: () => true }));
vi.mock("@/lib/billing/campaign-server", () => ({ getLiveCampaign: async () => null }));
vi.mock("@/lib/app-url", () => ({ appBaseUrl: () => "https://app.test" }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { GET } = await import("./route");
const { productIdForPlan } = await import("@/lib/billing/config");

const checkout = (query: string) => GET(new Request(`https://app.test/api/billing/checkout${query}`));

describe("GET /api/billing/checkout", () => {
  beforeEach(() => {
    createCheckoutIntent.mockClear();
    createCheckoutSession.mockClear();
  });

  it("sends an old Starter link to Billing without starting any checkout", async () => {
    for (const query of ["?plan=starter", "?plan=starter&interval=year"]) {
      const res = await checkout(query);
      expect(res.headers.get("location")).toBe("https://app.test/dashboard/billing");
    }
    expect(createCheckoutIntent).not.toHaveBeenCalled();
    expect(createCheckoutSession).not.toHaveBeenCalled();
  });

  it("still sells Pro and Agency on their own products", async () => {
    for (const [query, plan] of [["", "pro"], ["?plan=agency", "agency"]] as const) {
      const res = await checkout(query);
      expect(res.headers.get("location")).toBe("https://checkout.test/session");
      expect(createCheckoutSession.mock.lastCall?.[0]).toMatchObject({
        productId: productIdForPlan(plan),
        metadata: { kind: plan },
      });
    }
  });
});

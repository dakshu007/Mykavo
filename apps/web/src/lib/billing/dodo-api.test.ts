import { afterEach, describe, expect, it, vi } from "vitest";
import { cancelSubscriptionNow, createCheckoutSession } from "./dodo-api";

function mockFetch() {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    new Response(JSON.stringify({ checkout_url: "https://checkout.dodopayments.com/session/x" }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof mockFetch>): Record<string, unknown> {
  return JSON.parse(String(fetchMock.mock.calls[0]![1].body)) as Record<string, unknown>;
}

const base = {
  productId: "pdt_pro",
  email: "sam@example.com",
  metadata: { checkoutToken: "t", kind: "pro" },
  returnUrl: "https://mykavo.app/dashboard/billing?checkout=success",
};

afterEach(() => vi.unstubAllGlobals());

describe("createCheckoutSession", () => {
  it("pre-applies a campaign code and hides the code box so codes can't stack", async () => {
    const fetchMock = mockFetch();
    await createCheckoutSession({ ...base, discountCodes: ["SPOOKY30"] });
    const body = sentBody(fetchMock);
    expect(body.discount_codes).toEqual(["SPOOKY30"]);
    expect(body.feature_flags).toEqual({ allow_discount_code: false });
  });

  it("leaves the code box alone without a campaign", async () => {
    const fetchMock = mockFetch();
    await createCheckoutSession(base);
    const body = sentBody(fetchMock);
    expect(body).not.toHaveProperty("discount_codes");
    expect(body).not.toHaveProperty("feature_flags");
  });
});

describe("cancelSubscriptionNow", () => {
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it("ends the subscription immediately, not at the end of the period", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => reply(200, {}));
    vi.stubGlobal("fetch", fetchMock);
    await cancelSubscriptionNow("sub_1");
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/subscriptions\/sub_1$/);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1].body))).toMatchObject({ status: "cancelled" });
  });

  it("is fine with one that had already ended, and throws while it could still charge", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(409, {})).mockResolvedValueOnce(reply(200, { status: "cancelled" })));
    await expect(cancelSubscriptionNow("sub_1")).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(500, {})).mockResolvedValueOnce(reply(200, { status: "active" })));
    await expect(cancelSubscriptionNow("sub_1")).rejects.toThrow("Dodo cancel failed 500");
  });
});

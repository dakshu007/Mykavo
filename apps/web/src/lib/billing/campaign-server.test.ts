import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./config", () => ({
  DODO_API_KEY: "test-key",
  DODO_PRODUCT_ID: "pdt_pro",
  dodoApiBase: () => "https://test.dodopayments.com",
  productIdForPlan: (plan: string, interval: string) => products[`${plan}-${interval}`] ?? null,
}));
let products: Record<string, string> = {};
/** app_setting: a second create of the same key throws, as the database does. */
const settings = new Set<string>();
vi.mock("@mykavo/database", () => ({
  prisma: {
    appSetting: {
      create: vi.fn(async ({ data }: { data: { key: string } }) => {
        if (settings.has(data.key)) throw new Error("P2002");
        settings.add(data.key);
      }),
      delete: vi.fn(async ({ where }: { where: { key: string } }) => void settings.delete(where.key)),
    },
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { discountFor, getLiveCampaign, isLastYearsCode, judgeDiscount, clearCampaignCache } = await import("./campaign-server");
const { campaignsForYear } = await import("@/config/campaign");

const now = new Date("2026-10-25T12:00:00Z");
const halloween = campaignsForYear(2026)[0]!;
const good = {
  code: "SPOOKY30",
  type: "percentage",
  amount: 3000,
  starts_at: "2026-10-19T18:30:00Z",
  expires_at: "2026-11-05T18:30:00Z",
  restricted_to: ["pdt_pro", "pdt_agency"],
};

function dodoReturns(status: number, body: unknown = {}) {
  const f = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", f);
  return f;
}

beforeEach(() => {
  clearCampaignCache();
  settings.clear();
  products = { "pro-month": "pdt_pro", "agency-month": "pdt_agency" };
});
afterEach(() => vi.unstubAllGlobals());

describe("judgeDiscount", () => {
  it("accepts the code as created in Dodo", () => {
    expect(judgeDiscount(halloween, good, now)).toMatchObject({ live: true });
  });

  it("refuses a different percent, an expired or future code, or one not on Pro", () => {
    expect(judgeDiscount(halloween, { ...good, amount: 2000 }, now).live).toBe(false);
    expect(judgeDiscount(halloween, { ...good, expires_at: "2026-10-24T00:00:00Z" }, now).live).toBe(false);
    expect(judgeDiscount(halloween, { ...good, starts_at: "2026-10-26T00:00:00Z" }, now).live).toBe(false);
    expect(judgeDiscount(halloween, { ...good, restricted_to: ["pdt_other"] }, now).live).toBe(false);
  });
});

describe("getLiveCampaign", () => {
  it("is null outside the calendar window without asking Dodo", async () => {
    const f = dodoReturns(200, good);
    expect(await getLiveCampaign(new Date("2027-11-10T00:00:00Z"))).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("ends at the code's expiry when that comes first", async () => {
    dodoReturns(200, { ...good, expires_at: "2026-10-28T00:00:00Z" });
    const c = await getLiveCampaign(now);
    expect(c?.endsAt.toISOString()).toBe("2026-10-28T00:00:00.000Z");
  });

  it("hides the offer when Dodo says the code isn't active yet", async () => {
    dodoReturns(422, { code: "DISCOUNT_NOT_YET_ACTIVE", message: "Discount code 'X' is not yet active" });
    expect(await getLiveCampaign(now)).toBeNull();
  });

  it("trusts the calendar on any other 422", async () => {
    dodoReturns(422, { code: "SOMETHING_ELSE" });
    expect(await getLiveCampaign(now)).not.toBeNull();
  });

  it("hides the offer when the code doesn't exist in Dodo", async () => {
    dodoReturns(404);
    expect(await getLiveCampaign(now)).toBeNull();
  });

  it("trusts the calendar when Dodo can't be asked", async () => {
    dodoReturns(403);
    expect((await getLiveCampaign(now))?.code).toBe("SPOOKY30");
  });

  it("asks Dodo once per five minutes", async () => {
    const f = dodoReturns(200, good);
    await getLiveCampaign(now);
    await getLiveCampaign(new Date(now.getTime() + 60_000));
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("Christmas comes back by itself", () => {
  const nextYear = new Date("2027-12-18T12:00:00Z");
  const christmas = campaignsForYear(2027).find((c) => c.theme === "christmas")!;
  const last = {
    discount_id: "dsc_1",
    code: "XMAS30",
    type: "percentage",
    amount: 3000,
    starts_at: null,
    expires_at: "2026-12-26T23:59:59Z",
    restricted_to: ["pdt_pro"],
  };

  /** Dodo with an expired XMAS30 (or whatever `items` holds). */
  function dodo(items: unknown[], patchStatus = 200) {
    const calls: { method: string; url: string; body?: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.includes("/discounts/code/")) return new Response(JSON.stringify({ code: "DISCOUNT_EXPIRED" }), { status: 422 });
        if (init?.method === "PATCH") return new Response("{}", { status: patchStatus });
        return new Response(JSON.stringify({ items }), { status: 200 });
      }),
    );
    return calls;
  }

  it("gives last year's code this year's end date and shows the offer", async () => {
    const calls = dodo([{ ...last, discount_id: "dsc_other", code: "XMAS30VIP" }, last]);
    const live = await getLiveCampaign(nextYear);
    expect(live?.id).toBe("christmas-2027");
    expect(live?.endsAt).toEqual(christmas.endsAt);
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([
      { method: "PATCH", url: "https://test.dodopayments.com/discounts/dsc_1", body: { expires_at: christmas.endsAt.toISOString() } },
    ]);
  });

  it("leaves a code alone that was deleted, changed, or ended this season", async () => {
    for (const items of [[], [{ ...last, amount: 1000 }], [{ ...last, expires_at: "2027-12-17T00:00:00Z" }]]) {
      clearCampaignCache();
      const calls = dodo(items);
      expect(await getLiveCampaign(nextYear)).toBeNull();
      expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    }
  });

  it("shows no offer when Dodo refuses the renewal", async () => {
    dodo([last], 403);
    expect(await getLiveCampaign(nextYear)).toBeNull();
  });

  it("never renews an offer that isn't marked for it", async () => {
    const newYear = campaignsForYear(2027).find((c) => c.theme === "new-year")!;
    expect(isLastYearsCode(newYear, { ...last, code: "NEWYEAR40", amount: 4000, expires_at: "2027-01-05T23:59:59Z" })).toBe(false);
    products = {};
    const calls = dodo([]);
    expect(await getLiveCampaign(new Date("2027-12-29T00:00:00Z"))).toBeNull();
    expect(calls).toHaveLength(1);
  });
});

describe("a campaign that makes its own code", () => {
  const during = new Date("2026-12-28T06:00:00Z");
  const newYear = campaignsForYear(2026).find((c) => c.theme === "new-year")!;

  /** Dodo without the code: GET is 404; POST answers `status`. */
  function dodoWithout(status: number) {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return new Response("{}", { status: 404 });
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(body);
      return new Response(JSON.stringify(status === 200 ? { discount_id: "dsc_ny", starts_at: null, ...body } : {}), { status });
    }));
    return posts;
  }

  it("creates NEWYEAR40 exactly as advertised, and the offer goes live", async () => {
    const posts = dodoWithout(200);
    expect(await getLiveCampaign(during)).toMatchObject({ id: newYear.id, code: "NEWYEAR40", percent: 40 });
    expect(posts).toEqual([
      {
        type: "percentage",
        amount: 4000,
        code: "NEWYEAR40",
        name: expect.stringContaining("New Year"),
        subscription_cycles: 3,
        restricted_to: ["pdt_pro", "pdt_agency"],
        expires_at: newYear.endsAt.toISOString(),
      },
    ]);
  });

  it("never makes it twice: a code deleted in Dodo stays deleted", async () => {
    const posts = dodoWithout(200);
    await getLiveCampaign(during);
    clearCampaignCache();
    expect(await getLiveCampaign(during)).toBeNull();
    expect(posts).toHaveLength(1);
  });

  it("hides the offer and tries again later when Dodo refuses", async () => {
    const posts = dodoWithout(403);
    expect(await getLiveCampaign(during)).toBeNull();
    clearCampaignCache();
    expect(await getLiveCampaign(during)).toBeNull();
    expect(posts).toHaveLength(2);
  });

  it("never makes a code for every product because an id is missing", () => {
    products = { "pro-month": "pdt_pro" };
    expect(discountFor(newYear)).toBeNull();
  });

  it("leaves campaigns alone that are not marked for it", async () => {
    const posts = dodoWithout(200);
    expect(await getLiveCampaign(now)).toBeNull();
    expect(posts).toHaveLength(0);
  });
});

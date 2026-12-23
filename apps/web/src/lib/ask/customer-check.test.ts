import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomerCheckPayload } from "@mykavo/shared/customer-check";

type Row = { id: string; workspaceId: string; conversationId: string | null; kind: string; status: string; title: string; summary: string; payload: CustomerCheckPayload; createdAt: Date; resultUrl: null; error: null };

const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  messages: [] as unknown[],
  role: "OWNER" as string | null,
  left: 100,
  allowed: true,
  queued: vi.fn(),
  start: vi.fn(),
  finish: vi.fn(),
  elements: [] as unknown[],
  results: [] as unknown[],
  page: null as { id: string; enabled: boolean } | null,
  baseline: null as { pageSnapshotId: string } | null,
  pageLimit: vi.fn(),
  viewer: null as unknown,
}));
const rows = () => state.rows as Row[];

vi.mock("@mykavo/database", () => {
  const prisma = {
    website: {
      findMany: async () => [{ id: "w1", name: "Shop", url: "https://example.com/" }],
      findFirst: async (a: { where: { id: string; workspaceId: string } }) => (a.where.id === "w1" && a.where.workspaceId === "ws" ? { id: "w1", url: "https://example.com/" } : null),
    },
    workspaceMember: { findFirst: async () => (state.role ? { role: state.role } : null) },
    askMessage: {
      findMany: async () => state.messages,
      findFirst: async () => ({ createdAt: new Date(Date.now() - 1_000) }),
    },
    askProposal: {
      create: async (a: { data: object }) => {
        const row = { id: `c${state.rows.length + 1}`, createdAt: new Date(), resultUrl: null, error: null, ...a.data };
        state.rows.push(row);
        return row;
      },
      findFirst: async (a: { where: { id: string; workspaceId: string } }) => rows().find((r) => r.id === a.where.id && r.workspaceId === a.where.workspaceId) ?? null,
      findMany: async () => rows(),
      findUnique: async (a: { where: { id: string } }) => rows().find((r) => r.id === a.where.id) ?? null,
      findUniqueOrThrow: async (a: { where: { id: string } }) => rows().find((r) => r.id === a.where.id)!,
      update: async (a: { where: { id: string }; data: object }) => Object.assign(rows().find((r) => r.id === a.where.id)!, a.data),
    },
    monitoredPage: {
      findFirst: async () => state.page,
      count: async () => 5,
      upsert: async () => ({ id: "p-new", enabled: true }),
      update: vi.fn(),
    },
    monitoredElement: {
      findMany: async () => state.elements,
      create: async (a: { data: object }) => {
        state.elements.push(a.data);
        return { id: `e${state.elements.length}` };
      },
    },
    monitoredElementResult: { create: async (a: { data: object }) => void state.results.push(a.data) },
    baseline: { findFirst: async () => state.baseline },
    $queryRaw: async () => [],
    $transaction: async (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma, startCustomerCheck: state.start, finishCustomerCheck: state.finish, expireCustomerCheck: async () => false };
});
vi.mock("@/lib/env", () => ({ env: {} }));
vi.mock("@/lib/security/rate-limit", () => ({ rateLimit: () => ({ allowed: state.allowed }) }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/ask/credits", () => ({ askCreditsLeft: async () => state.left }));
vi.mock("@/lib/queue", () => ({ enqueueCustomerCheck: (j: unknown) => state.queued(j) }));
vi.mock("@/lib/ask/server", () => ({
  getAskViewer: async () => state.viewer,
  jsonError: (error: string, status: number, code: string) => Response.json({ error, code }, { status }),
}));
vi.mock("@/lib/limits", () => {
  class LimitError extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { LimitError, assertPageLimit: (...a: unknown[]) => state.pageLimit(...a) };
});

import { LimitError } from "@/lib/limits";
import { authorizeCheck, checkAgain, customerCheckView, keepWatching, runCustomerCheckTool, unconfirmedValue } from "@/lib/ask/customer-check";

const events: { type: string; credits?: number; proposal?: { check?: { unlocked: boolean }; status: string } }[] = [];
const ctx = (over: object = {}) => ({ workspaceId: "ws", conversationId: "chat", userId: "u", planId: "pro", phone: false, emit: (e: unknown) => void events.push(e as never), ...over });
const PRO29 = { type: "text_visible", text: "$29", near: "Pro" };
const ask = (over: object = {}, who: object = {}) => runCustomerCheckTool({ website: "w1", page: "/pricing", checks: [PRO29], ...over }, ctx(who));
const said = (text: string) => (state.messages = [{ role: "user", fromPerson: true, content: [{ type: "text", text }] }]);

/** What the worker does: finish the run that was queued. */
const worker = (verdict: "pass" | "fail" | "unknown") =>
  state.queued.mockImplementation(async (job: { checkId: string }) => {
    const row = rows().find((r) => r.id === job.checkId)!;
    row.status = "checked";
    row.payload = {
      ...row.payload,
      results: [{ type: "text_visible", verdict, label: "Pro: shows \"$29\"", expected: "$29 next to Pro", actual: verdict === "fail" ? "Pro shows $290" : "$29" }],
      overall: verdict,
      credits: verdict === "unknown" ? 0 : 5,
      checkedAt: new Date().toISOString(),
      screenshotKey: "ws/ws/shot/a.jpg",
      watch: verdict === "pass" ? [{ check: 0, selector: "#pro > p:nth-of-type(1)", text: "$29", href: null }] : [],
    };
    return "job";
  });

beforeEach(() => {
  Object.assign(state, { rows: [], messages: [], role: "OWNER", left: 100, allowed: true, elements: [], results: [], page: null, baseline: null, viewer: null });
  events.length = 0;
  for (const f of [state.queued, state.start, state.finish, state.pageLimit]) f.mockReset();
  said("Open my pricing page and check that Pro shows $29 and the button goes to signup");
  state.start.mockImplementation(async (_db: unknown, input: { checkId?: string; payload?: object }) => {
    let row = rows().find((r) => r.id === input.checkId);
    if (!row) {
      row = { ...(input as object), id: `c${state.rows.length + 1}`, kind: "customer_check", status: "checking", createdAt: new Date(), resultUrl: null, error: null, payload: { ...input.payload, run: 1, startedAt: new Date().toISOString() } } as Row;
      state.rows.push(row);
    } else Object.assign(row, { status: "checking", payload: { ...row.payload, run: row.payload.run + 1, results: undefined } });
    return { ok: true, row: { ...row }, run: row.payload.run };
  });
  worker("pass");
});

describe("check_customer_view", () => {
  it("starts the check, shows its card and reports the result as decided", async () => {
    worker("fail");
    const r = await ask();
    expect(state.queued).toHaveBeenCalledWith({ checkId: "c1", run: 1 });
    expect(rows()[0]!.payload.url).toBe("https://example.com/pricing");
    expect(JSON.parse(r.content)).toMatchObject({ overall: "fail", credits_charged_for_the_check: 5, results: [{ result: "fail", actual: "Pro shows $290" }] });
    expect(events.map((e) => e.type)).toEqual(["proposal", "usage"]);
  });

  it("could not check is said as such and uses no credits", async () => {
    worker("unknown");
    const r = JSON.parse((await ask()).content);
    expect(r).toMatchObject({ overall: "could not check", credits_charged_for_the_check: 0 });
    expect(events.some((e) => e.type === "usage")).toBe(false);
  });

  it("is locked on Free and Starter: nothing runs, the card offers the upgrade", async () => {
    for (const planId of ["free", "starter"]) {
      const r = await ask({}, { planId });
      expect(JSON.parse(r.content).locked).toBe(true);
    }
    expect(state.queued).not.toHaveBeenCalled();
    expect(state.start).not.toHaveBeenCalled();
    expect(events[0]!.proposal).toMatchObject({ status: "locked", check: { unlocked: false } });
  });

  it.each(["https://other.com/pricing", "http://169.254.169.254/latest", "https://user:pw@example.com/", "https://example.com.evil.test/", "javascript:alert(1)"])(
    "never opens %s",
    async (page) => {
      expect((await ask({ page })).isError).toBe(true);
      expect(state.queued).not.toHaveBeenCalled();
    },
  );

  it("only knows the websites of this workspace", async () => {
    expect((await ask({ website: "someone-elses.com" })).content).toContain("No website in this workspace matches");
    expect(state.start).not.toHaveBeenCalled();
  });

  it("does not run for viewers, or without enough credits", async () => {
    state.role = "VIEWER";
    expect((await ask()).content).toContain("read-only");
    state.role = "OWNER";
    state.left = 4;
    expect((await ask()).content).toContain("Not enough AI credits");
    expect(state.start).not.toHaveBeenCalled();
  });

  it("stops at too many checks in a short time", async () => {
    state.allowed = false;
    expect((await ask()).content).toContain("wait a few minutes");
    expect(state.start).not.toHaveBeenCalled();
  });

  it("gives back the same check when Kavo repeats its step after a dropped connection", async () => {
    await ask();
    await ask();
    expect(state.queued).toHaveBeenCalledTimes(1);
    await ask({ checks: [{ ...PRO29, near: undefined }] });
    expect(state.queued).toHaveBeenCalledTimes(2);
  });

  it("says so when the queue is down, and frees the workspace", async () => {
    state.queued.mockRejectedValue(new Error("down"));
    expect((await ask()).isError).toBe(true);
    expect(state.finish).toHaveBeenCalledTimes(1);
  });

  it("does not send the phone app a card it cannot show", async () => {
    const r = await ask({}, { phone: true });
    expect(events.filter((e) => e.type === "proposal")).toEqual([]);
    expect(r.content).toContain("give every result in your answer");
  });

  it("refuses more than 5 checks and unknown types", async () => {
    expect((await ask({ checks: Array(6).fill(PRO29) })).isError).toBe(true);
    expect((await ask({ checks: [{ type: "click", text: "Buy" }] })).isError).toBe(true);
  });

  it("never lets Kavo bring its own expected value", async () => {
    said("Check my pricing page");
    const r = await ask();
    expect(r.isError).toBe(true);
    expect(r.content).toContain("Ask them");
    expect(state.start).not.toHaveBeenCalled();
  });
});

describe("where an expected value comes from", () => {
  const ok = (check: object, words: string) => unconfirmedValue([{ type: "text_visible", ...check } as never], words) === null;
  it("accepts what was said, however it was written", () => {
    expect(ok({ text: "$29" }, "Pro should be 29 dollars.")).toBe(true);
    expect(ok({ text: "$29.00" }, "it costs $29, right?")).toBe(true);
    expect(ok({ text: "$1,299" }, "1299 usd")).toBe(true);
    expect(ok({ text: "Free trial" }, "is the trial there")).toBe(true);
    expect(ok({ text: "Buy", goes_to: "https://example.com/sign-up" }, "the button goes to sign up")).toBe(true);
    expect(ok({ text: "Buy", goes_to: "/" }, "it goes home")).toBe(true);
  });
  it("refuses a number or a destination nobody said", () => {
    expect(ok({ text: "$39" }, "Pro should be $29")).toBe(false);
    expect(ok({ text: "$29.99" }, "Pro should be $29")).toBe(false);
    expect(ok({ text: "Buy", goes_to: "/checkout" }, "check the buy button")).toBe(false);
  });
});

describe("the card", () => {
  const viewer = (over: object = {}) => ({ userId: "u", workspaceId: "ws", planId: "pro", canManage: true, canWrite: true, ...over });
  const made = async () => {
    await ask();
    return rows()[0]! as never;
  };

  it("offers to watch what passed, and says when that adds a page", async () => {
    const view = await customerCheckView(await made(), "pro");
    expect(view.check).toMatchObject({ overall: "pass", price: 5, credits: 5, screenshot: true, watch: { newPage: true, saved: null } });
    expect(view.check!.watch.labels).toHaveLength(1);
  });

  it("another workspace, a viewer or a Free plan cannot act on it", async () => {
    await made();
    const code = async (v: unknown) => {
      state.viewer = v;
      const r = await authorizeCheck("c1");
      return r.ok ? 200 : r.response.status;
    };
    expect(await code(null)).toBe(401);
    expect(await code(viewer({ workspaceId: "other" }))).toBe(404);
    expect(await code(viewer({ planId: "free" }))).toBe(402);
    expect(await code(viewer({ canWrite: false }))).toBe(403);
    expect(await code(viewer())).toBe(200);
  });

  it("saves ordinary monitored elements, compared from the next scan", async () => {
    const row = await made();
    state.page = { id: "p1", enabled: true };
    state.baseline = { pageSnapshotId: "snap" };
    expect((await keepWatching(row, viewer() as never)).ok).toBe(true);
    expect(state.elements).toEqual([expect.objectContaining({ monitoredPageId: "p1", selector: "#pro > p:nth-of-type(1)", expectedExistence: true, name: "Pro: $29", importance: "CRITICAL" })]);
    expect(state.results).toEqual([expect.objectContaining({ pageSnapshotId: "snap", exists: true, text: "$29" })]);
    // Pressed twice: still one.
    await keepWatching(rows()[0]! as never, viewer() as never);
    expect(state.elements).toHaveLength(1);
  });

  it("respects the plan's page limit when the page is not monitored yet", async () => {
    state.pageLimit.mockRejectedValue(new LimitError("PAGE_LIMIT", "Your plan monitors up to 5 pages."));
    expect(await keepWatching(await made(), viewer() as never)).toMatchObject({ ok: false, status: 403 });
    expect(state.elements).toEqual([]);
  });

  it("checks again as a new run, and not without credits", async () => {
    const row = await made();
    expect(await checkAgain(row, viewer() as never)).toMatchObject({ ok: true });
    expect(state.queued).toHaveBeenLastCalledWith({ checkId: "c1", run: 2 });
    state.left = 0;
    expect(await checkAgain(row, viewer() as never)).toMatchObject({ ok: false, status: 402 });
  });
});

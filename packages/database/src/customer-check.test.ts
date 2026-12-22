/**
 * Integration tests for stored "Check what customers see" runs: charged once
 * per run, free when it could not check, one at a time per workspace, and an
 * old job can never overwrite a newer run.
 */

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { CUSTOMER_CHECK_CREDITS, CUSTOMER_CHECK_STALE_MS, parseCustomerCheck, type Verdict } from "@mykavo/shared/customer-check";
import { expireCustomerCheck, finishCustomerCheck, startCustomerCheck } from "./customer-check";

const prisma = new PrismaClient();
const NAME = `test-customer-check-${process.pid}`;
let workspaceId: string;
let otherId: string;

const NEW = () => ({
  workspaceId,
  conversationId: null,
  title: "Check",
  summary: "Pro shows $29",
  payload: { websiteId: "site1", host: "example.com", url: "https://example.com/pricing", checks: [{ type: "text_visible" as const, text: "$29" }] },
});
const result = (verdict: Verdict) => ({
  results: [{ type: "text_visible" as const, verdict, label: "l", expected: "e", actual: "a" }],
  finalUrl: null,
  screenshotKey: null,
  watch: [],
});
const charges = () => prisma.aiUsage.findMany({ where: { workspaceId } });
const start = async () => {
  const s = await startCustomerCheck(prisma, NEW());
  if (!s.ok) throw new Error("not started");
  return s;
};

const clean = async () => {
  const old = await prisma.workspace.findMany({ where: { name: NAME }, select: { id: true } });
  await prisma.aiUsage.deleteMany({ where: { workspaceId: { in: old.map((w) => w.id) } } });
  await prisma.workspace.deleteMany({ where: { name: NAME } });
};

beforeEach(async () => {
  await clean();
  const user = await prisma.user.upsert({
    where: { email: `${NAME}@test.local` },
    update: {},
    create: { id: NAME, name: NAME, email: `${NAME}@test.local` },
  });
  const make = async () => (await prisma.workspace.create({ data: { name: NAME, ownerId: user.id } })).id;
  workspaceId = await make();
  otherId = await make();
});
afterAll(async () => {
  await clean();
  await prisma.user.deleteMany({ where: { email: `${NAME}@test.local` } });
  await prisma.$disconnect();
});

describe("customer check runs", () => {
  it("charges a finished run once, however often the job reports", async () => {
    const { row, run } = await start();
    const all = await Promise.all([1, 2, 3].map(() => finishCustomerCheck(prisma, row.id, run, result("fail"), "pro")));
    expect(all.filter((c) => c !== null)).toEqual([CUSTOMER_CHECK_CREDITS]);
    const rows = await charges();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ costMicroUsd: CUSTOMER_CHECK_CREDITS * 10_000, websiteId: "site1", plan: "pro" });
  });

  it("charges nothing when it could not check", async () => {
    const { row, run } = await start();
    expect(await finishCustomerCheck(prisma, row.id, run, result("unknown"), "pro")).toBe(0);
    expect(await charges()).toEqual([]);
    const saved = await prisma.askProposal.findUniqueOrThrow({ where: { id: row.id } });
    expect(parseCustomerCheck(saved.payload)).toMatchObject({ overall: "unknown", credits: 0 });
  });

  it("runs one check at a time, also for clicks at the same moment", async () => {
    const all = await Promise.all([1, 2, 3].map(() => startCustomerCheck(prisma, NEW())));
    expect(all.filter((s) => s.ok)).toHaveLength(1);
    expect(all.filter((s) => !s.ok && s.reason === "busy")).toHaveLength(2);
    // Another workspace is not held up.
    expect((await startCustomerCheck(prisma, { ...NEW(), workspaceId: otherId })).ok).toBe(true);
  });

  it("checks again as a new run with its own charge; the old job is ignored", async () => {
    const first = await start();
    await finishCustomerCheck(prisma, first.row.id, 1, result("fail"), "pro");
    const again = await startCustomerCheck(prisma, { workspaceId, checkId: first.row.id });
    expect(again).toMatchObject({ ok: true, run: 2 });
    expect(await finishCustomerCheck(prisma, first.row.id, 1, result("fail"), "pro")).toBeNull();
    expect(await finishCustomerCheck(prisma, first.row.id, 2, result("pass"), "pro")).toBe(CUSTOMER_CHECK_CREDITS);
    expect(await charges()).toHaveLength(2);
  });

  it("never starts another workspace's check", async () => {
    const { row } = await start();
    expect(await startCustomerCheck(prisma, { workspaceId: otherId, checkId: row.id })).toEqual({ ok: false, reason: "gone" });
  });

  it("ends a run that never reported as could not check, for free, and frees the workspace", async () => {
    const { row, run } = await start();
    expect(await expireCustomerCheck(prisma, row)).toBe(false);
    const later = new Date(Date.now() + CUSTOMER_CHECK_STALE_MS + 1_000);
    expect(await expireCustomerCheck(prisma, row, later)).toBe(true);
    expect(await charges()).toEqual([]);
    expect(await finishCustomerCheck(prisma, row.id, run, result("pass"), "pro")).toBeNull();
    expect((await startCustomerCheck(prisma, NEW())).ok).toBe(true);
  });
});

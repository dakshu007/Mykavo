import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PILOT_SPOTS, PLAN_WEBSITE_LIMITS, websiteLimitFor } from "@mykavo/shared";
import { PrismaClient } from "@prisma/client";
import { approvePilot, grantApprovedPilot, pilotApprovedCount } from "./pilot";
import { getWorkspaceEntitlement } from "./subscription";

const prisma = new PrismaClient();
const RUN = `pilot-test-${process.pid}`;
const mail = (n: string | number) => `${RUN}-${n}@example.com`;
let workspaceId = "";
let userId = "";

const apply = (n: string | number) =>
  prisma.pilotApplication.create({ data: { name: "Alex", email: mail(n), website: "https://example.com" }, select: { id: true } });
const clean = () => prisma.pilotApplication.deleteMany({ where: { email: { startsWith: RUN } } });

beforeAll(async () => {
  const user = await prisma.user.create({ data: { id: RUN, name: "Alex", email: mail("me"), emailVerified: true } });
  userId = user.id;
  workspaceId = (await prisma.workspace.create({ data: { name: RUN, ownerId: userId } })).id;
});
beforeEach(async () => {
  await clean();
  await prisma.workspaceTrial.deleteMany({ where: { workspaceId } });
});
afterAll(async () => {
  await clean();
  await prisma.workspaceTrial.deleteMany({ where: { workspaceId } });
  await prisma.workspace.delete({ where: { id: workspaceId } });
  await prisma.user.delete({ where: { id: userId } });
});

describe("free Pro offer", () => {
  it("applying grants nothing until it is approved", async () => {
    await apply("me");
    expect(await grantApprovedPilot(prisma, { email: mail("me"), workspaceId })).toBeNull();
    expect((await getWorkspaceEntitlement(prisma, workspaceId))?.planId ?? "free").toBe("free");
  });

  it("an approval gives full Pro for 30 days, once, then Free again", async () => {
    const { id } = await apply("me");
    expect(await approvePilot(prisma, id, userId)).toBe("approved");
    expect(await approvePilot(prisma, id, userId)).toBe("already");
    const now = new Date();
    const grant = await grantApprovedPilot(prisma, { email: mail("me").toUpperCase(), workspaceId, now });
    expect(grant?.endsAt.getTime()).toBe(now.getTime() + 30 * 86_400_000);
    const ent = await getWorkspaceEntitlement(prisma, workspaceId);
    expect(ent).toMatchObject({ planId: "pro", billedBy: "trial", pilot: true });
    expect(websiteLimitFor(ent!)).toBe(PLAN_WEBSITE_LIMITS.pro);

    expect(await grantApprovedPilot(prisma, { email: mail("me"), workspaceId })).toBeNull();
    await prisma.workspaceTrial.update({ where: { workspaceId }, data: { endsAt: new Date(Date.now() - 1000) } });
    expect((await getWorkspaceEntitlement(prisma, workspaceId))?.planId ?? "free").toBe("free");
  });

  it("works for an account whose old trial already ended", async () => {
    const past = new Date(Date.now() - 86_400_000);
    await prisma.workspaceTrial.create({
      data: { workspaceId, planId: "pro", startedAt: past, endsAt: past, endedAt: past, reminderSentAt: past, endedEmailAt: past, source: "signup" },
    });
    const { id } = await apply("me");
    await approvePilot(prisma, id, userId);
    await grantApprovedPilot(prisma, { email: mail("me"), workspaceId });
    expect(await prisma.workspaceTrial.findUnique({ where: { workspaceId } })).toMatchObject({
      source: "pilot",
      endedAt: null,
      reminderSentAt: null,
      endedEmailAt: null,
    });
  });

  it("never approves more than the spots, even all at once", async () => {
    const before = await pilotApprovedCount(prisma);
    const rows = await Promise.all(Array.from({ length: PILOT_SPOTS + 2 }, (_, i) => apply(i)));
    const results: string[] = [];
    for (let i = 0; i < rows.length; i += 4) {
      results.push(...(await Promise.all(rows.slice(i, i + 4).map((r) => approvePilot(prisma, r.id, userId)))));
    }
    expect(results.filter((r) => r === "approved")).toHaveLength(PILOT_SPOTS - before);
    expect(await pilotApprovedCount(prisma)).toBe(PILOT_SPOTS);
    expect(await approvePilot(prisma, "nope", userId)).toBe("missing");
  });
});

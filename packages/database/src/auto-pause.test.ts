import type { PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { autoPauseReasons, autoPauseWebsites, markDormantCleared, resumeAutoPaused } from "./auto-pause";

type Status = "PENDING" | "DISCOVERING" | "BASELINING" | "ACTIVE" | "PAUSED" | "ERROR";

/**
 * A stand-in for the few Prisma calls auto-pause makes, so the pause and
 * resume rules run without a database (CI has none).
 */
function fakeDb(websites: Array<{ id: string; status: Status; hasBaseline?: boolean }>) {
  const sites = new Map(websites.map((w) => [w.id, { ...w, name: `Site ${w.id}`, nextScanAt: null as Date | null }]));
  const pauses = new Map<string, { websiteId: string; workspaceId: string; reason: string; pausedAt: Date }>();
  const db = {
    website: {
      updateMany: async ({ where, data }: { where: { id: string; status: { in: Status[] } }; data: { status: Status } }) => {
        const site = sites.get(where.id);
        if (!site || !where.status.in.includes(site.status)) return { count: 0 };
        site.status = data.status;
        return { count: 1 };
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const site = sites.get(where.id);
        return site ? { id: site.id, name: site.name, status: site.status } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: { status: Status; nextScanAt: Date } }) => {
        const site = sites.get(where.id)!;
        site.status = data.status;
        site.nextScanAt = data.nextScanAt;
        return site;
      },
    },
    baseline: {
      findFirst: async ({ where }: { where: { websiteId: string } }) =>
        sites.get(where.websiteId)?.hasBaseline ? { id: `b-${where.websiteId}` } : null,
    },
    websiteAutoPause: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { websiteId: string };
        create: { websiteId: string; workspaceId: string; reason: string; pausedAt: Date };
        update: { reason: string; pausedAt: Date };
      }) => {
        const prev = pauses.get(where.websiteId);
        const row = prev ? { ...prev, ...update } : create;
        pauses.set(where.websiteId, row);
        return row;
      },
      findUnique: async ({ where }: { where: { websiteId: string } }) => pauses.get(where.websiteId) ?? null,
      findMany: async ({
        where,
      }: {
        where: { workspaceId?: string; websiteId?: { in: string[] }; reason?: { in: string[] } };
      }) =>
        [...pauses.values()]
          .filter(
            (p) =>
              (where.workspaceId === undefined || p.workspaceId === where.workspaceId) &&
              (where.websiteId === undefined || where.websiteId.in.includes(p.websiteId)) &&
              (where.reason === undefined || where.reason.in.includes(p.reason)),
          )
          .sort((a, b) => a.pausedAt.getTime() - b.pausedAt.getTime())
          .map((p) => ({ websiteId: p.websiteId, reason: p.reason })),
      update: async ({ where, data }: { where: { websiteId: string }; data: { reason: string; pausedAt: Date } }) => {
        const row = { ...pauses.get(where.websiteId)!, ...data };
        pauses.set(where.websiteId, row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { workspaceId: string; reason: string }; data: { reason: string } }) => {
        let count = 0;
        for (const p of pauses.values()) {
          if (p.workspaceId === where.workspaceId && p.reason === where.reason) {
            p.reason = data.reason;
            count++;
          }
        }
        return { count };
      },
      delete: async ({ where }: { where: { websiteId: string } }) => {
        const row = pauses.get(where.websiteId);
        pauses.delete(where.websiteId);
        return row;
      },
    },
  };
  return { db: db as unknown as PrismaClient, sites, pauses };
}

const NOW = new Date("2026-10-15T12:00:00Z");
const ws = "ws_1";

describe("autoPauseWebsites", () => {
  it("OVER_LIMIT pauses websites still being set up, not only monitored ones", async () => {
    const { db, sites, pauses } = fakeDb([
      { id: "active", status: "ACTIVE" },
      { id: "error", status: "ERROR" },
      { id: "pending", status: "PENDING" },
      { id: "discovering", status: "DISCOVERING" },
      { id: "baselining", status: "BASELINING" },
    ]);
    const paused = await autoPauseWebsites(
      db,
      [...sites.keys()].map((id) => ({ id, workspaceId: ws })),
      "OVER_LIMIT",
      NOW,
    );
    expect(paused).toEqual(["active", "error", "pending", "discovering", "baselining"]);
    expect([...sites.values()].every((s) => s.status === "PAUSED")).toBe(true);
    expect([...pauses.values()].every((p) => p.reason === "OVER_LIMIT")).toBe(true);
  });

  it("DORMANT pauses only websites being scanned", async () => {
    const { db, sites, pauses } = fakeDb([
      { id: "active", status: "ACTIVE" },
      { id: "error", status: "ERROR" },
      { id: "pending", status: "PENDING" },
      { id: "baselining", status: "BASELINING" },
    ]);
    const paused = await autoPauseWebsites(
      db,
      [...sites.keys()].map((id) => ({ id, workspaceId: ws })),
      "DORMANT",
      NOW,
    );
    expect(paused).toEqual(["active", "error"]);
    expect(sites.get("pending")?.status).toBe("PENDING");
    expect(sites.get("baselining")?.status).toBe("BASELINING");
    expect([...pauses.keys()]).toEqual(["active", "error"]);
  });

  it("never records a pause for a website the owner already paused", async () => {
    const { db, sites, pauses } = fakeDb([{ id: "mine", status: "PAUSED" }]);
    const paused = await autoPauseWebsites(db, [{ id: "mine", workspaceId: ws }], "OVER_LIMIT", NOW);
    expect(paused).toEqual([]);
    expect(sites.get("mine")?.status).toBe("PAUSED");
    expect(pauses.size).toBe(0);
  });
});

describe("resumeAutoPaused", () => {
  it("brings a site paused mid-setup back as PENDING and a baselined one back to ACTIVE", async () => {
    const { db, sites, pauses } = fakeDb([
      { id: "baselined", status: "ACTIVE", hasBaseline: true },
      { id: "setup", status: "DISCOVERING" },
    ]);
    await autoPauseWebsites(
      db,
      [
        { id: "baselined", workspaceId: ws },
        { id: "setup", workspaceId: ws },
      ],
      "OVER_LIMIT",
      NOW,
    );

    const resumed = await resumeAutoPaused(db, ws, ["OVER_LIMIT", "DORMANT"], { now: NOW });

    expect(resumed.map((r) => r.id).sort()).toEqual(["baselined", "setup"]);
    expect(sites.get("baselined")?.status).toBe("ACTIVE");
    expect(sites.get("setup")?.status).toBe("PENDING");
    expect(pauses.size).toBe(0);
  });

  it("leaves a website that is no longer paused alone but clears its pause record", async () => {
    const { db, sites, pauses } = fakeDb([{ id: "site", status: "PENDING" }]);
    await autoPauseWebsites(db, [{ id: "site", workspaceId: ws }], "OVER_LIMIT", NOW);
    // Something set it going again in the meantime.
    sites.get("site")!.status = "BASELINING";

    const resumed = await resumeAutoPaused(db, ws, ["OVER_LIMIT"], { now: NOW });

    expect(resumed).toEqual([]);
    expect(sites.get("site")?.status).toBe("BASELINING");
    expect(pauses.size).toBe(0);
  });
});

describe("screenshots cleared while dormant", () => {
  it("resuming a cleared site asks for a fresh baseline and keeps a REBASELINE row", async () => {
    const { db, sites, pauses } = fakeDb([
      { id: "cleared", status: "ACTIVE", hasBaseline: true },
      { id: "other", status: "ACTIVE", hasBaseline: true },
    ]);
    await autoPauseWebsites(db, [{ id: "cleared", workspaceId: ws }], "DORMANT", NOW);
    await autoPauseWebsites(db, [{ id: "other", workspaceId: "ws_2" }], "DORMANT", NOW);
    expect(await markDormantCleared(db, ws)).toBe(1);
    expect(pauses.get("cleared")?.reason).toBe("DORMANT_CLEARED");
    expect(pauses.get("other")?.reason).toBe("DORMANT");

    // Still reported as an ordinary dormant pause to the apps.
    expect((await autoPauseReasons(db, ["cleared"])).get("cleared")).toBe("DORMANT");

    const resumed = await resumeAutoPaused(db, ws, ["DORMANT"], { now: NOW });
    expect(resumed).toEqual([{ id: "cleared", name: "Site cleared", rebaseline: true }]);
    expect(sites.get("cleared")?.status).toBe("ACTIVE");
    expect(pauses.get("cleared")?.reason).toBe("REBASELINE");
    // A REBASELINE row is not a pause.
    expect((await autoPauseReasons(db, ["cleared"])).has("cleared")).toBe(false);
    // And resuming again does not touch it.
    expect(await resumeAutoPaused(db, ws, ["DORMANT"], { now: NOW })).toEqual([]);
    expect(pauses.get("cleared")?.reason).toBe("REBASELINE");
  });

  it("a cleared site paused again before its new baseline stays marked as cleared", async () => {
    const { db, pauses } = fakeDb([{ id: "s", status: "ACTIVE", hasBaseline: true }]);
    await autoPauseWebsites(db, [{ id: "s", workspaceId: ws }], "DORMANT", NOW);
    await markDormantCleared(db, ws);
    await resumeAutoPaused(db, ws, ["DORMANT"], { now: NOW });
    await autoPauseWebsites(db, [{ id: "s", workspaceId: ws }], "DORMANT", NOW);
    expect(pauses.get("s")?.reason).toBe("DORMANT_CLEARED");
  });
});

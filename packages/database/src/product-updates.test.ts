/** Who uses the Android app, and on which version (needs DATABASE_URL, like the other database suites). */

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { loadAndroidAppUsers } from "./product-updates";

const prisma = new PrismaClient();
const tag = `appver-${randomUUID().slice(0, 8)}`;
const people = [`${tag}-a`, `${tag}-b`];

beforeAll(async () => {
  for (const id of people) {
    await prisma.user.create({ data: { id, name: id, email: `${id}@example.com` } });
    await prisma.workspace.create({ data: { name: id, ownerId: id, members: { create: { userId: id, role: "OWNER" } } } });
    await prisma.userActivityDay.create({ data: { userId: id, channel: "android", day: new Date() } });
  }
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const event = (userId: string, minutes: number, meta: object, channel = "android") =>
    prisma.activityEvent.create({ data: { userId, channel, type: "screen", createdAt: ago(minutes), meta } });
  await event(people[0], 90, { version: "1.0.2" });
  await event(people[0], 60, { version: "1.0.5" });
  // Newer, but without a usable version: the last one reported still counts.
  await event(people[0], 5, { screen: "home" });
  await event(people[0], 4, { version: "" });
  await event(people[0], 3, { version: 7 });
  await event(people[0], 2, { version: "9.9.9" }, "web");
});

afterAll(async () => {
  await prisma.activityEvent.deleteMany({ where: { userId: { in: people } } });
  await prisma.userActivityDay.deleteMany({ where: { userId: { in: people } } });
  await prisma.workspace.deleteMany({ where: { ownerId: { in: people } } });
  await prisma.user.deleteMany({ where: { id: { in: people } } });
  await prisma.$disconnect();
});

describe("loadAndroidAppUsers", () => {
  it("reports the last version each person's app sent, or null", async () => {
    const rows = await loadAndroidAppUsers(prisma);
    const version = (id: string) => rows.find((r) => r.userId === id)?.version;
    expect(version(people[0])).toBe("1.0.5");
    expect(version(people[1])).toBeNull();
  });
});

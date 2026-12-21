import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, type Prisma } from "@mykavo/database";
import { STORAGE_REQUEST_SETTING } from "@mykavo/shared";
import { adminRequest, readJson } from "@/lib/automations-api";
import { enqueueStorageAudit } from "@/lib/queue";
import { loadStoragePanel } from "@/lib/usage/storage";
import { logger } from "@/lib/logger";

/**
 * Admin > All usage > Storage. Platform admins only (404 for anyone else,
 * like every admin route).
 *
 * GET: the Storage panel's figures, for polling while a run is going.
 * POST { action: "preview" }: the worker walks the bucket and records a dry
 *   run of the cleanup (nothing is deleted).
 * POST { action: "cleanup", confirm: true }: the worker carries the cleanup
 *   out. `confirm` is required here, not only in the UI, so a stray request
 *   can never start deletes.
 */

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview") }),
  z.object({ action: z.literal("cleanup"), confirm: z.literal(true) }),
]);

export async function GET() {
  const admin = await adminRequest("storage-read", 30);
  if (!admin.ok) return admin.response;
  try {
    return NextResponse.json(await loadStoragePanel(), { headers: { "cache-control": "no-store" } });
  } catch (err) {
    logger.error("storage panel could not load", {
      userId: admin.userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Could not load the storage figures." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await adminRequest("storage-run", 4);
  if (!admin.ok) return admin.response;

  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Send { "action": "preview" } or { "action": "cleanup", "confirm": true }.' },
      { status: 400 },
    );
  }
  const mode = parsed.data.action === "cleanup" ? "cleanup" : "measure";
  const requestedAt = new Date().toISOString();

  try {
    await enqueueStorageAudit({ mode, requestedBy: admin.email });
  } catch (err) {
    logger.error("storage run not queued", {
      userId: admin.userId,
      mode,
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json({ error: "Could not reach the job queue. Try again in a minute." }, { status: 503 });
  }

  const value = { mode, requestedAt, requestedBy: admin.email } satisfies Prisma.InputJsonValue;
  await prisma.appSetting
    .upsert({
      where: { key: STORAGE_REQUEST_SETTING },
      create: { key: STORAGE_REQUEST_SETTING, value, updatedBy: admin.email },
      update: { value, updatedBy: admin.email },
    })
    .catch((err: unknown) =>
      logger.warn("storage request not recorded", { error: err instanceof Error ? err.message : String(err) }),
    );
  logger.warn(mode === "cleanup" ? "storage cleanup requested by admin" : "storage preview requested by admin", {
    userId: admin.userId,
  });
  return NextResponse.json({ ok: true, mode, requestedAt });
}

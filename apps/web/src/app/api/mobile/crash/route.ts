import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, type Prisma } from "@mykavo/database";
import { logger } from "@/lib/logger";
import { DAILY_CAPS, overDailyCap } from "@/lib/security/daily-cap";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

/**
 * Crash reports from the MyKavo Android app.
 *
 * The app records a fatal error (or a launch that died before it settled, or
 * a screen that hit its error boundary) on the phone and sends it here the
 * next time it can. It is stored in mobile_crash_report (and logged as
 * "mobile crash") so a crash on someone's phone can be read and fixed. No
 * account, cookie or personal data is read, logged or stored.
 */

const bodySchema = z.object({
  /** native: the app died while open, with no JS error (a native crash). */
  kind: z.enum(["fatal", "interrupted", "render", "native"]),
  message: z.string().max(400).default(""),
  stack: z.string().max(4_000).default(""),
  at: z.string().max(40).optional(),
  /** The screen (route) the app was on, when known. */
  screen: z.string().max(120).optional(),
  appVersion: z.string().max(32).optional(),
  os: z.string().max(40).optional(),
  /** The last screens and actions before it happened, oldest first. */
  trail: z.array(z.string().max(160)).max(30).optional(),
});

export async function POST(request: Request) {
  const limit = rateLimit(`mobile-crash:${clientKey(request)}`, { limit: 20, windowMs: 60 * 60_000 });
  if (!limit.allowed) return new NextResponse(null, { status: 204 });

  let input: z.infer<typeof bodySchema>;
  try {
    input = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid crash report." }, { status: 400 });
  }

  const occurred = input.at ? new Date(input.at) : null;
  try {
    if (await overDailyCap(DAILY_CAPS.crashReports, (since) => prisma.mobileCrashReport.count({ where: { createdAt: { gte: since } } }))) {
      return new NextResponse(null, { status: 204 });
    }
    await prisma.mobileCrashReport.create({
      data: {
        kind: input.kind,
        message: input.message,
        stack: input.stack,
        screen: input.screen ?? null,
        appVersion: input.appVersion ?? null,
        os: input.os ?? null,
        trail: input.trail ? (input.trail as Prisma.InputJsonValue) : undefined,
        occurredAt: occurred && !Number.isNaN(occurred.getTime()) ? occurred : null,
      },
    });
  } catch (err) {
    logger.warn("mobile crash: could not store", { error: err instanceof Error ? err.message : String(err) });
  }

  const crash = new Error(input.message || "No message");
  crash.name = input.kind;
  crash.stack = input.stack;
  logger.error("mobile crash", {
    app: "android",
    kind: input.kind,
    at: input.at,
    screen: input.screen,
    appVersion: input.appVersion,
    os: input.os,
    trail: input.trail?.join(" > "),
    client: request.headers.get("x-mykavo-client")?.slice(0, 40),
  }, crash);
  return new NextResponse(null, { status: 204 });
}

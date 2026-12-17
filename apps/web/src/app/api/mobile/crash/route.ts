import { NextResponse } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

/**
 * Crash reports from the MyKavo Android app.
 *
 * The app records a fatal error (or a launch that died before it settled, or
 * a screen that hit its error boundary) on the phone and sends it here the
 * next time it can. Nothing is stored: the report goes to the structured log
 * as "mobile crash", which is enough to see what broke and on which build.
 * No account, cookie or personal data is read or logged.
 */

const bodySchema = z.object({
  kind: z.enum(["fatal", "interrupted", "render"]),
  message: z.string().max(400).default(""),
  stack: z.string().max(4_000).default(""),
  at: z.string().max(40).optional(),
  /** The screen (route) the app was on, when known. */
  screen: z.string().max(120).optional(),
  appVersion: z.string().max(32).optional(),
  os: z.string().max(40).optional(),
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

  logger.error("mobile crash", {
    kind: input.kind,
    message: input.message,
    stack: input.stack,
    at: input.at,
    screen: input.screen,
    appVersion: input.appVersion,
    os: input.os,
    client: request.headers.get("x-mykavo-client")?.slice(0, 40),
  });
  return new NextResponse(null, { status: 204 });
}

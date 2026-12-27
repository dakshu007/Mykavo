import { NextResponse } from "next/server";
import { z } from "zod";
import { cleanStack, isBrowserNoise, scrubText } from "@mykavo/shared/error-report";
import { normalizePagePath } from "@/lib/activity/core";
import { logger } from "@/lib/logger";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

/**
 * Errors from the dashboard and Ask Kavo in someone's browser. Signed in or
 * not (Ask Kavo opens without an account), so it is limited per visitor and
 * the alarm limits it again (createThrottle). No account, cookie or page
 * content is read; the text is cleaned before it leaves for the alarm.
 */
const bodySchema = z.object({
  kind: z.enum(["error", "promise", "page", "kavo"]),
  name: z.string().max(80).default(""),
  message: z.string().min(1).max(1_000),
  stack: z.string().max(6_000).default(""),
  path: z.string().max(300).default(""),
});

const TITLES = {
  error: "browser error",
  promise: "browser error: unhandled promise",
  page: "browser error: page could not be shown",
  kavo: "ask kavo: answer stopped",
} as const;

export async function POST(request: Request) {
  const done = new NextResponse(null, { status: 204 });
  if (!rateLimit(`client-error:${clientKey(request)}`, { limit: 20, windowMs: 60 * 60_000 }).allowed) return done;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return done;
  const { kind, name, message, stack, path } = parsed.data;
  if (isBrowserNoise(message, stack)) return done;

  // Cleaned here as well, so our own logs never hold what a page was showing.
  const text = scrubText(message);
  const error = new Error(text);
  if (name) error.name = name;
  error.stack = cleanStack(stack) ?? undefined;
  // Grouped by what went wrong, not all under one "browser error".
  logger.error(`${TITLES[kind]}: ${text.slice(0, 80)}`, { app: "browser", route: normalizePagePath(path) ?? "other" }, error);
  return done;
}

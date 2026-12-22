import { NextResponse } from "next/server";
import { deleteOwnAccountSchema, deletionScreen } from "@/lib/account-deletion/core";
import { deleteAccount, loadDeletionSummary } from "@/lib/account-deletion/server";
import { readJson } from "@/lib/automations-api";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSession } from "@/lib/session";

/** A site with a year of history takes a while to remove. */
export const maxDuration = 60;

/** What deleting would remove, for the warning in the app. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const summary = await loadDeletionSummary(session.user.id);
  if (!summary) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(deletionScreen(summary, "your"), { headers: { "cache-control": "no-store" } });
}

/** Delete the signed-in person's own account. There is no way to name another one. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = rateLimit(`account-delete:${session.user.id}`, { limit: 5, windowMs: 10 * 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many tries. Please wait a few minutes." },
      { status: 429, headers: { "retry-after": String(rl.retryAfterSeconds) } },
    );
  }

  const parsed = deleteOwnAccountSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Type "delete" to confirm.' }, { status: 400 });
  }

  try {
    const { reason, feedback } = parsed.data;
    const result = await deleteAccount({ userId: session.user.id, source: "self", reason, feedback, notify: true });
    if (!result.ok) return NextResponse.json({ error: result.error, code: result.code }, { status: 409 });
  } catch (err) {
    logger.error("account deletion failed", { userId: session.user.id }, err);
    return NextResponse.json(
      { error: "Not everything could be deleted yet. Please press delete again to finish." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}

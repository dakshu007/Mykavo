import { NextResponse } from "next/server";
import { adminDeleteAccountSchema, deletionScreen } from "@/lib/account-deletion/core";
import { deleteAccount, loadDeletionSummary } from "@/lib/account-deletion/server";
import { adminRequest, readJson } from "@/lib/automations-api";
import { logger } from "@/lib/logger";

export const maxDuration = 60;

type Params = { params: Promise<{ userId: string }> };

const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });
const validId = (id: string) => /^[A-Za-z0-9_-]{1,64}$/.test(id);

/** What deleting this person would remove. Platform admins only. */
export async function GET(_request: Request, { params }: Params) {
  const gate = await adminRequest("delete-user-summary", 30);
  if (!gate.ok) return gate.response;
  const { userId } = await params;
  const summary = validId(userId) ? await loadDeletionSummary(userId) : null;
  if (!summary) return notFound();
  return NextResponse.json(deletionScreen(summary, "their"), { headers: { "cache-control": "no-store" } });
}

/** Delete someone's account because they asked for it. Platform admins only. */
export async function POST(request: Request, { params }: Params) {
  const gate = await adminRequest("delete-user", 10);
  if (!gate.ok) return gate.response;
  const { userId } = await params;
  if (!validId(userId)) return notFound();

  const parsed = adminDeleteAccountSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Type "delete" to confirm.' }, { status: 400 });
  }

  try {
    const result = await deleteAccount({ userId, source: "admin", ...parsed.data });
    if (!result.ok) {
      return NextResponse.json({ error: result.error, code: result.code }, { status: result.code === "not_found" ? 404 : 409 });
    }
    logger.info("account deleted by an admin", { adminId: gate.userId, userId });
    return NextResponse.json({ ok: true, emailed: result.emailed });
  } catch (err) {
    logger.error("admin account deletion failed", { adminId: gate.userId, userId }, err);
    return NextResponse.json(
      { error: "Not everything could be deleted yet. Press delete again to finish." },
      { status: 500 },
    );
  }
}

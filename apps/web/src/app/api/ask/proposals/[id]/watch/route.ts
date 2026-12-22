import { NextResponse } from "next/server";
import { authorizeCheck, keepWatching, customerCheckView } from "@/lib/ask/customer-check";
import { jsonError } from "@/lib/ask/server";
import { logger } from "@/lib/logger";

type Params = { params: Promise<{ id: string }> };

export const maxDuration = 30;

/** "Keep watching this", once the person approved it: saves what passed as monitored elements. */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeCheck(id);
  if (!auth.ok) return auth.response;
  try {
    const done = await keepWatching(auth.row, auth.viewer);
    if (!done.ok) return jsonError(done.error, done.status, done.code);
    return NextResponse.json({ proposal: await customerCheckView(done.row, auth.viewer.planId) });
  } catch (err) {
    logger.error("ask: customer check watch failed", { checkId: id, error: err instanceof Error ? err.message : String(err) });
    return jsonError("That didn't work. Please try again in a minute.", 500, "failed");
  }
}

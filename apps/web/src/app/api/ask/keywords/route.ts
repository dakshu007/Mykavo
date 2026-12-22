import { NextResponse } from "next/server";
import { loadKeywordBoard } from "@/lib/ask/keyword-data";
import { getAskViewer, jsonError } from "@/lib/ask/server";
import { gscConfigured } from "@/lib/gsc";
import { rateLimit } from "@/lib/security/rate-limit";

/** The keyword board for one website (?website=), from stored Search Console data. No AI. */
export async function GET(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  if (!rateLimit(`ask-keywords:${viewer.userId}`, { limit: 30, windowMs: 60_000 }).allowed) {
    return jsonError("Slow down a moment.", 429, "rate");
  }
  const websiteId = new URL(request.url).searchParams.get("website");
  const board = await loadKeywordBoard({
    workspaceId: viewer.workspaceId,
    planId: viewer.planId,
    canConnect: viewer.canManage && gscConfigured(),
    websiteId: websiteId && /^[A-Za-z0-9_-]{1,64}$/.test(websiteId) ? websiteId : null,
  });
  return NextResponse.json(board, { headers: { "cache-control": "no-store" } });
}

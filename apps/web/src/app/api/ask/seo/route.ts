import { NextResponse } from "next/server";
import { loadSeoBoard } from "@/lib/ask/seo-data";
import { getAskViewer, jsonError } from "@/lib/ask/server";
import { rateLimit } from "@/lib/security/rate-limit";

/** The SEO Engineer's plan for one website (?website=), from its Site Audits. No AI. */
export async function GET(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  // The panel looks again every few seconds while an audit runs.
  if (!rateLimit(`ask-seo:${viewer.userId}`, { limit: 40, windowMs: 60_000 }).allowed) {
    return jsonError("Slow down a moment.", 429, "rate");
  }
  const websiteId = new URL(request.url).searchParams.get("website");
  const board = await loadSeoBoard({
    workspaceId: viewer.workspaceId,
    canRun: viewer.canWrite,
    websiteId: websiteId && /^[A-Za-z0-9_-]{1,64}$/.test(websiteId) ? websiteId : null,
  });
  return NextResponse.json(board, { headers: { "cache-control": "no-store" } });
}

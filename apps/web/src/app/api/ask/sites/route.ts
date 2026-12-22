import { NextResponse } from "next/server";
import { loadSearchSites } from "@/lib/ask/keyword-data";
import { getAskViewer, jsonError } from "@/lib/ask/server";
import { gscConfigured } from "@/lib/gsc";

/** The workspace's websites, for the picker under the box, and whether each has Search Console. No AI. */
export async function GET() {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const sites = await loadSearchSites(viewer.workspaceId);
  return NextResponse.json(
    {
      sites: sites.map((s) => ({ id: s.id, host: s.host, search: s.state })),
      searchConsole: gscConfigured(),
      canConnect: viewer.canManage && gscConfigured(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

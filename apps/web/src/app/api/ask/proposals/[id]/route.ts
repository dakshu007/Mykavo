import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { toView } from "@/lib/ask/proposals";
import { getAskViewer, jsonError } from "@/lib/ask/server";

type Params = { params: Promise<{ id: string }> };

/** A proposal's current state, for the chat card (also after a reload). */
export async function GET(_request: Request, { params }: Params) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in.", 401, "signin");
  const { id } = await params;
  const row = await prisma.askProposal.findFirst({ where: { id, workspaceId: viewer.workspaceId } });
  if (!row) return jsonError("Not found.", 404, "not_found");
  return NextResponse.json({ proposal: toView(row) }, { headers: { "cache-control": "no-store" } });
}

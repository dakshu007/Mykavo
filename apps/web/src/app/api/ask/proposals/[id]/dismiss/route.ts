import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { claim, authorizeProposal } from "@/lib/ask/proposal-server";
import { toView } from "@/lib/ask/proposals";
import { jsonError } from "@/lib/ask/server";

type Params = { params: Promise<{ id: string }> };

/** Dismiss a proposal that hasn't run. */
export async function POST(_request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await authorizeProposal(id, { blogPosts: true });
  if (!auth.ok) return auth.response;
  if (!(await claim(id, "pending", "dismissed"))) return jsonError("This can no longer be dismissed.", 409, "conflict");
  const row = await prisma.askProposal.findUniqueOrThrow({ where: { id } });
  return NextResponse.json({ proposal: toView(row) });
}

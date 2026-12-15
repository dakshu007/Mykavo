import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { questionsLeft } from "@/lib/ask/agent";
import { askQuotaFor } from "@/lib/ask/limits";
import { getAskViewer, jsonError } from "@/lib/ask/server";

/** The sidebar: this user's conversations, newest first, and how many questions are left. */
export async function GET() {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const [conversations, left] = await Promise.all([
    prisma.askConversation.findMany({
      where: { userId: viewer.userId, workspaceId: viewer.workspaceId },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: { id: true, title: true, siteUrl: true, updatedAt: true },
    }),
    questionsLeft(viewer.workspaceId, viewer.planId),
  ]);
  return NextResponse.json(
    { conversations, plan: viewer.planId, quota: askQuotaFor(viewer.planId), questionsLeft: left },
    { headers: { "cache-control": "no-store" } },
  );
}

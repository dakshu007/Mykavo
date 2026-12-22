import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { toChatMessages } from "@/lib/ask/display";
import { findOwnConversation, getAskViewer, jsonError } from "@/lib/ask/server";
import { openToolUseIds } from "@/lib/ask/turns";

type Params = { params: Promise<{ id: string }> };

/** One conversation as the chat shows it: questions and answers, no tool plumbing. */
export async function GET(_request: Request, { params }: Params) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const { id } = await params;
  const conversation = await findOwnConversation(viewer, id);
  if (!conversation) return jsonError("That conversation was not found.", 404, "not_found");
  const rows = await prisma.askMessage.findMany({
    where: { conversationId: conversation.id },
    orderBy: { createdAt: "asc" },
    select: { role: true, content: true, fromPerson: true },
  });
  const last = rows[rows.length - 1];
  return NextResponse.json(
    {
      conversation: {
        id: conversation.id,
        title: conversation.title,
        siteUrl: conversation.siteUrl,
        model: conversation.model,
      },
      messages: toChatMessages(rows),
      // A question still being worked on (the browser was closed mid-answer).
      pending: last ? last.role === "user" || openToolUseIds(last.content).length > 0 : false,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

/** Delete a conversation and its messages. */
export async function DELETE(_request: Request, { params }: Params) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const { id } = await params;
  const conversation = await findOwnConversation(viewer, id);
  if (!conversation) return jsonError("That conversation was not found.", 404, "not_found");
  await prisma.askConversation.delete({ where: { id: conversation.id } });
  return NextResponse.json({ ok: true });
}

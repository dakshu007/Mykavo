import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@mykavo/database";
import { getAskViewer, jsonError } from "@/lib/ask/server";
import { shouldAskForReview } from "@/lib/reviews";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSession } from "@/lib/session";

/**
 * Thumbs up or down on an Ask Kavo answer. Records which answer and which
 * way, never what was asked or said. Pressing the same thumb again clears it.
 *
 * After a thumbs up the answer also says whether this is a good moment to ask
 * for a review (docs/REVIEWS.md).
 */
const schema = z.object({
  conversationId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  /** The answer's place in the conversation. */
  answer: z.number().int().min(0).max(1000),
  value: z.enum(["up", "down"]).nullable(),
  /** This screen can show the review question. */
  canReview: z.boolean().optional(),
});

export async function POST(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  if (!rateLimit(`ask-feedback:${viewer.userId}`, { limit: 30, windowMs: 60_000 }).allowed) {
    return jsonError("Slow down a moment.", 429, "rate");
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Could not save that.", 400);
  const { conversationId, answer, value, canReview } = parsed.data;
  const { userId, workspaceId } = viewer;

  // The server's copy of a chat lasts 24 hours, so a missing one is normal.
  // One that exists must be this person's, and says which workspace it is in.
  const chat = await prisma.askConversation.findUnique({ where: { id: conversationId }, select: { userId: true, workspaceId: true } });
  if (chat && chat.userId !== userId) return jsonError("Not found", 404);

  if (value === null) {
    await prisma.askFeedback.deleteMany({ where: { userId, conversationId, answer } });
  } else {
    const helpful = value === "up";
    await prisma.askFeedback.upsert({
      where: { userId_conversationId_answer: { userId, conversationId, answer } },
      create: { userId, conversationId, answer, helpful, workspaceId: chat?.workspaceId ?? workspaceId },
      update: { helpful },
    });
  }
  const session = value === "up" && canReview ? await getSession() : null;
  return NextResponse.json({ ok: true, askReview: session ? await shouldAskForReview(session.user, workspaceId, "ask") : false });
}

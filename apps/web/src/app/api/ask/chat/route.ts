import { z } from "zod";
import { prisma } from "@mykavo/database";
import { rateLimit } from "@/lib/security/rate-limit";
import { AskError, addQuestion, assertCanAsk, runRounds } from "@/lib/ask/agent";
import { allowedModels, conversationTitle, findSiteUrl, MAX_QUESTION_CHARS } from "@/lib/ask/limits";
import { findOwnConversation, getAskViewer, jsonError, ndjsonStream } from "@/lib/ask/server";

/** Ask Kavo a question: a new conversation, or the next question in one. Streams the answer. */
export const maxDuration = 60;

const bodySchema = z.object({
  conversationId: z.string().trim().min(1).max(64).optional(),
  question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
  /** The model picked in the chat; must be one the plan allows. */
  model: z.string().trim().max(64).optional(),
});

export async function POST(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");

  const limit = rateLimit(`ask:${viewer.userId}`, { limit: 12, windowMs: 60_000 });
  if (!limit.allowed) return jsonError("You're asking a little fast. Give Kavo a moment.", 429, "rate");

  let input: z.infer<typeof bodySchema>;
  try {
    input = bodySchema.parse(await request.json());
  } catch {
    return jsonError("Please type a question.", 400, "invalid");
  }

  try {
    await assertCanAsk(viewer.workspaceId, viewer.planId);
  } catch (err) {
    if (err instanceof AskError) return jsonError(err.message, err.code === "quota" ? 402 : 503, err.code);
    return jsonError("Something went wrong. Please try again.", 500, "failed");
  }

  // Opus is a Pro and Agency feature: refuse it plainly rather than quietly
  // answering with another model.
  if (input.model && !(allowedModels(viewer.planId) as string[]).includes(input.model)) {
    return jsonError("Opus 5.5 is available on the Pro and Agency plans.", 402, "model_locked");
  }

  let conversation;
  if (input.conversationId) {
    conversation = await findOwnConversation(viewer, input.conversationId);
    if (!conversation) return jsonError("That conversation was not found.", 404, "not_found");
    if (input.model && input.model !== conversation.model) {
      conversation = await prisma.askConversation.update({
        where: { id: conversation.id },
        data: { model: input.model },
      });
    }
  } else {
    conversation = await prisma.askConversation.create({
      data: {
        workspaceId: viewer.workspaceId,
        userId: viewer.userId,
        title: conversationTitle(input.question),
        siteUrl: findSiteUrl(input.question),
        model: input.model ?? null,
      },
    });
  }

  await addQuestion(conversation.id, input.question);
  const conversationId = conversation.id;
  const model = conversation.model;
  return ndjsonStream(
    request,
    (emit, signal) =>
      runRounds({ conversationId, workspaceId: viewer.workspaceId, plan: viewer.planId, model, emit, signal }),
    { type: "conversation", id: conversation.id, title: conversation.title },
  );
}

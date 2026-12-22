import { z } from "zod";
import { rateLimit } from "@/lib/security/rate-limit";
import { runRounds } from "@/lib/ask/agent";
import { findOwnConversation, getAskViewer, jsonError, ndjsonStream } from "@/lib/ask/server";

/**
 * Picks up an answer where the last request stopped. Functions end at 60s,
 * so a long answer arrives over several requests; each run is stored, so
 * this simply carries on from the conversation as saved.
 */
export const maxDuration = 60;

const bodySchema = z.object({
  conversationId: z.string().trim().min(1).max(64),
  /** Requests in a row that ended with the round cut short (the browser counts them). */
  slow: z.number().int().min(0).max(10).optional(),
});

export async function POST(request: Request) {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");

  const limit = rateLimit(`ask-continue:${viewer.userId}`, { limit: 30, windowMs: 60_000 });
  if (!limit.allowed) return jsonError("Please wait a moment.", 429, "rate");

  let input: z.infer<typeof bodySchema>;
  try {
    input = bodySchema.parse(await request.json());
  } catch {
    return jsonError("Missing conversation.", 400, "invalid");
  }
  const conversation = await findOwnConversation(viewer, input.conversationId);
  if (!conversation) return jsonError("That conversation was not found.", 404, "not_found");

  return ndjsonStream(request, (emit, signal) =>
    runRounds({
      conversationId: conversation.id,
      workspaceId: viewer.workspaceId,
      userId: viewer.userId,
      plan: viewer.planId,
      model: conversation.model,
      emit,
      signal,
      slow: input.slow,
    }),
  );
}

import { z } from "zod";
import { rateLimit } from "@/lib/security/rate-limit";
import { logger } from "@/lib/logger";
import { requestStart, runRounds } from "@/lib/ask/agent";
import { bodyTooLarge, imagesSchema } from "@/lib/ask/image-input";
import { findOwnConversation, getAskViewer, isPhoneApp, jsonError, ndjsonStream } from "@/lib/ask/server";

/**
 * Picks up an answer where the last request stopped. Requests end at 30s,
 * so a long answer arrives over several requests; each run is stored, so
 * this simply carries on from the conversation as saved.
 */
export const maxDuration = 60; // The host really stops at 30s: see REQUEST_LIMIT_MS in lib/ask/agent.ts.

const bodySchema = z.object({
  conversationId: z.string().trim().min(1).max(64),
  /** Requests in a row that ended with the round cut short (the browser counts them). */
  slow: z.number().int().min(0).max(10).optional(),
  /** Connections in a row that dropped before this request. */
  drops: z.number().int().min(0).max(20).optional(),
  /** The conversation's latest pictures, from the browser. Used now, never stored. */
  images: imagesSchema.optional(),
});

export async function POST(request: Request) {
  const startedAt = requestStart();
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");

  const limit = rateLimit(`ask-continue:${viewer.userId}`, { limit: 30, windowMs: 60_000 });
  if (!limit.allowed) return jsonError("Please wait a moment.", 429, "rate");

  if (bodyTooLarge(request)) return jsonError("Those pictures are too big to send.", 413, "too_large");
  let input: z.infer<typeof bodySchema>;
  try {
    input = bodySchema.parse(await request.json());
  } catch {
    return jsonError("Missing conversation.", 400, "invalid");
  }
  const conversation = await findOwnConversation(viewer, input.conversationId);
  if (!conversation) return jsonError("That conversation was not found.", 404, "not_found");

  // The browser is the only one who sees a drop, so it is logged here.
  if (input.drops) logger.warn("ask: resumed after a dropped connection", { conversationId: conversation.id, drops: input.drops });

  return ndjsonStream(request, (emit, signal) =>
    runRounds({
      conversationId: conversation.id,
      workspaceId: viewer.workspaceId,
      userId: viewer.userId,
      plan: viewer.planId,
      model: conversation.model,
      emit,
      signal,
      startedAt,
      phone: isPhoneApp(request),
      images: input.images,
      // A step that keeps dropping is also worth thinking less about.
      slow: Math.max(input.slow ?? 0, Math.min(input.drops ?? 0, 3)),
    }),
  );
}

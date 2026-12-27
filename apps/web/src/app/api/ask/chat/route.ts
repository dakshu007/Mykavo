import { z } from "zod";
import { prisma } from "@mykavo/database";
import { rateLimit } from "@/lib/security/rate-limit";
import { AskError, addQuestion, assertCanAsk, purgeExpiredConversations, requestStart, runRounds } from "@/lib/ask/agent";
import {
  allowedModels,
  currentModelId,
  ASK_MODELS,
  conversationTitle,
  earlierTranscript,
  findSiteUrl,
  MAX_HISTORY_MESSAGES,
  MAX_QUESTION_CHARS,
} from "@/lib/ask/limits";
import { ANSWER_STYLES } from "@/lib/ask/answer-style";
import { hostOf } from "@/lib/ask/briefing";
import { bodyTooLarge, imagesSchema } from "@/lib/ask/image-input";
import { IMAGE_ID, MAX_IMAGES } from "@/lib/ask/images";
import { logger } from "@/lib/logger";
import { closeOpenToolCalls, discardLastTurn } from "@/lib/ask/turns";
import { findOwnConversation, getAskViewer, isPhoneApp, jsonError, ndjsonStream } from "@/lib/ask/server";

/** Ask Kavo a question: a new conversation, or the next question in one. Streams the answer. */
export const maxDuration = 60; // The host really stops at 30s: see REQUEST_LIMIT_MS in lib/ask/agent.ts.

const bodySchema = z.object({
  conversationId: z.string().trim().min(1).max(64).optional(),
  question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
  /** The model picked in the chat; must be one the plan allows. */
  model: z.string().trim().max(64).optional(),
  /**
   * The conversation so far as the browser keeps it: used only when the
   * server's 24-hour copy is gone, to carry the context into a new one.
   */
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(20_000) }))
    .max(MAX_HISTORY_MESSAGES * 2)
    .optional(),
  /** Retry or a sent edit: drop the last question and its answer first. */
  replaceLastTurn: z.boolean().optional(),
  /** How the person wants the answer written. */
  style: z.enum(ANSWER_STYLES).optional(),
  /** The website picked under the box. */
  websiteId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
  /** Pictures from the browser: this question's, and the conversation's latest. Used now, never stored. */
  images: imagesSchema.optional(),
  /** Which of them belong to this question. */
  attached: z.array(z.string().regex(IMAGE_ID)).max(MAX_IMAGES).optional(),
});

export async function POST(request: Request) {
  const startedAt = requestStart();
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");

  const limit = rateLimit(`ask:${viewer.userId}`, { limit: 12, windowMs: 60_000 });
  if (!limit.allowed) return jsonError("You're asking a little fast. Give Kavo a moment.", 429, "rate");

  if (bodyTooLarge(request)) return jsonError("Those pictures are too big to send. Remove one and try again.", 413, "too_large");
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
    logger.error("ask: could not check the allowance", { workspaceId: viewer.workspaceId }, err);
    return jsonError("Something went wrong. Please try again.", 500, "failed");
  }

  // An open tab or an older app may still name a model by its previous version.
  if (input.model) input.model = currentModelId(input.model);
  // Kavo Pro and Kavo Max come with Pro and Agency: refuse them plainly rather
  // than quietly answering with another model.
  if (input.model && !(allowedModels(viewer.planId) as string[]).includes(input.model)) {
    const locked = ASK_MODELS.find((m) => m.id === input.model);
    return jsonError(`${locked?.name ?? "That model"} is available on the Pro and Agency plans.`, 402, "model_locked");
  }

  // Server copies are working copies: anything idle for 24 hours goes.
  await purgeExpiredConversations().catch((err: unknown) =>
    logger.warn("ask: purge failed", { error: err instanceof Error ? err.message : String(err) }),
  );

  let conversation = input.conversationId ? await findOwnConversation(viewer, input.conversationId) : null;
  // The browser still has a conversation the server already deleted: start a
  // fresh server copy, seeded below with the browser's transcript.
  const restoring = Boolean(input.conversationId && !conversation);
  if (restoring && !input.history?.length) {
    return jsonError("That conversation has expired. Start a new one.", 404, "not_found");
  }
  if (conversation) {
    if (input.replaceLastTurn) await discardLastTurn(conversation.id);
    // An answer stopped mid-check leaves tool calls without results.
    await closeOpenToolCalls(conversation.id);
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

  // Another workspace's website finds nothing, and the question goes without it.
  const picked = input.websiteId
    ? await prisma.website.findFirst({ where: { id: input.websiteId, workspaceId: viewer.workspaceId }, select: { id: true, url: true } })
    : null;
  await addQuestion({
    conversationId: conversation.id,
    workspaceId: viewer.workspaceId,
    userId: viewer.userId,
    question: input.question,
    style: input.style,
    site: picked ? { id: picked.id, host: hostOf(picked.url) } : null,
    earlier: restoring ? earlierTranscript(input.history) : null,
    // A restored conversation has no notes of its older pictures: they come in with this question.
    images: restoring || !input.conversationId ? input.images : input.images?.filter((i) => input.attached?.includes(i.id)),
  });
  const conversationId = conversation.id;
  const phone = isPhoneApp(request);
  const model = conversation.model;
  return ndjsonStream(
    request,
    (emit, signal) =>
      runRounds({ conversationId, workspaceId: viewer.workspaceId, userId: viewer.userId, plan: viewer.planId, model, emit, signal, startedAt, phone, images: input.images }),
    { type: "conversation", id: conversation.id, title: conversation.title },
  );
}

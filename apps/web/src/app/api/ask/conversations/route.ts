import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { askCredits } from "@/lib/ask/agent";
import { ASK_MODELS, allowedModels, defaultModelFor } from "@/lib/ask/limits";
import { getAskViewer, jsonError } from "@/lib/ask/server";

/**
 * What the chat needs to know about the viewer: plan, AI credits,
 * models, and a key that keeps each person's browser-stored conversations
 * apart on a shared computer. The conversations themselves live in the
 * browser, not here.
 */
export async function GET() {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const credits = await askCredits(viewer.workspaceId, viewer.planId);
  // Phone apps from before credits show a number of questions. One on Haiku
  // takes less than a credit, so this many can be asked.
  const questions = credits.left > 0 ? Math.min(60, Math.max(1, Math.floor(credits.left))) : 0;
  const storageKey = createHash("sha256").update(`ask:${viewer.userId}:${viewer.workspaceId}`).digest("hex").slice(0, 16);
  return NextResponse.json(
    {
      storageKey,
      plan: viewer.planId,
      credits,
      quota: { kind: credits.kind === "monthly" ? "daily" : "lifetime", questions: Math.min(60, credits.total) },
      questionsLeft: questions,
      models: {
        all: ASK_MODELS,
        allowed: allowedModels(viewer.planId),
        default: defaultModelFor(viewer.planId),
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
}

import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { questionsLeft } from "@/lib/ask/agent";
import { ASK_MODELS, allowedModels, askQuotaFor, defaultModelFor } from "@/lib/ask/limits";
import { getAskViewer, jsonError } from "@/lib/ask/server";

/**
 * What the chat needs to know about the viewer: plan, question allowance,
 * models, and a key that keeps each person's browser-stored conversations
 * apart on a shared computer. The conversations themselves live in the
 * browser, not here.
 */
export async function GET() {
  const viewer = await getAskViewer();
  if (!viewer) return jsonError("Please sign in to ask Kavo.", 401, "signin");
  const left = await questionsLeft(viewer.workspaceId, viewer.planId);
  const storageKey = createHash("sha256").update(`ask:${viewer.userId}:${viewer.workspaceId}`).digest("hex").slice(0, 16);
  return NextResponse.json(
    {
      storageKey,
      plan: viewer.planId,
      quota: askQuotaFor(viewer.planId),
      questionsLeft: left,
      models: {
        all: ASK_MODELS,
        allowed: allowedModels(viewer.planId),
        default: defaultModelFor(viewer.planId),
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
}

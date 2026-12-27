import { logger } from "@/lib/logger";
import { NextResponse } from "next/server";
import { prisma } from "@mykavo/database";
import { appClientFrom } from "@/lib/activity/core";
import { getSession, resolveCurrentMembership } from "@/lib/session";
import { getWorkspacePlan } from "@/lib/billing/subscription";
import type { AskEvent, RunOutcome } from "@/lib/ask/agent";

/**
 * Who is asking: the signed-in user, their current workspace and its plan.
 * Every Ask Kavo route starts here; nothing is taken from the request body
 * but the question and a conversation id that must belong to this user.
 */
export interface AskViewer {
  userId: string;
  workspaceId: string;
  planId: string;
  /** OWNER and ADMIN may connect services and approve changes to them. */
  canManage: boolean;
  /** Everyone but read-only viewers: may start a blog post. */
  canWrite: boolean;
}

export async function getAskViewer(): Promise<AskViewer | null> {
  const session = await getSession();
  if (!session) return null;
  const membership = await resolveCurrentMembership(session.user.id);
  if (!membership) return null;
  const plan = await getWorkspacePlan(membership.workspace.id);
  return {
    userId: session.user.id,
    workspaceId: membership.workspace.id,
    planId: plan.id,
    canManage: membership.role === "OWNER" || membership.role === "ADMIN",
    canWrite: membership.role !== "VIEWER",
  };
}

/** A conversation of this user in this workspace, or null (never another person's). */
export async function findOwnConversation(viewer: AskViewer, id: string) {
  return prisma.askConversation.findFirst({
    where: { id, userId: viewer.userId, workspaceId: viewer.workspaceId },
  });
}

export function jsonError(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, code }, { status });
}

/** The MyKavo phone app, which does not know every kind of card. */
export function isPhoneApp(request: Request): boolean {
  return appClientFrom(request.headers.get("user-agent"), request.headers.get("x-mykavo-client")) !== null;
}

/** One event per line, so the browser can read the answer as it is written. */
export type StreamLine =
  | AskEvent
  | { type: "conversation"; id: string; title: string }
  /** More to come: call /api/ask/continue. `slow` when the last round ran out of time. */
  | { type: "continue"; slow?: boolean }
  /** Nothing new: keeps the connection open while Kavo thinks. */
  | { type: "ping" };

/**
 * Hosts and proxies close a response that stays silent, and Kavo can think
 * for a long while without writing a word, so the stream says something
 * at least this often.
 */
export const PING_EVERY_MS = 5_000;

/**
 * Streams newline-delimited JSON. `work` emits events; when it returns
 * "continue" a final {type:"continue"} tells the browser to call
 * /api/ask/continue for the next rounds.
 */
export function ndjsonStream(
  request: Request,
  work: (emit: (line: StreamLine) => void, signal: AbortSignal) => Promise<RunOutcome>,
  first?: StreamLine,
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (line: StreamLine) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        } catch {
          open = false;
        }
      };
      if (first) emit(first);
      const ping = setInterval(() => emit({ type: "ping" }), PING_EVERY_MS);
      try {
        const outcome = await work(emit, request.signal);
        if (outcome === "continue") emit({ type: "continue" });
        else if (outcome === "slow") emit({ type: "continue", slow: true });
      } catch (err) {
        if (!request.signal.aborted) logger.error("ask: answer failed", {}, err);
        emit({ type: "error", code: "failed", message: "Something went wrong. Please try again." });
      } finally {
        clearInterval(ping);
        open = false;
        try {
          controller.close();
        } catch {
          // already closed by a disconnect
        }
      }
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}

import { beforeEach, describe, expect, it, vi } from "vitest";

/** Picking an answer up again: after a drop, a cut-off check, or a deploy that changed the prompt. */

interface Row {
  id: string;
  role: string;
  content: unknown;
  fromPerson: boolean;
}

const h = vi.hoisted(() => ({
  rows: [] as { id: string; role: string; content: unknown; fromPerson: boolean }[],
  calls: [] as Record<string, unknown>[],
  reply: (() => undefined) as () => unknown,
}));

vi.mock("@mykavo/database", () => {
  const prisma = {
    askMessage: {
      findMany: async () => h.rows.map((r) => ({ ...r })),
      findFirst: async () => h.rows[h.rows.length - 1] ?? null,
      create: async ({ data }: { data: Omit<Row, "id"> }) => {
        const row = { ...data, id: `m${h.rows.length + 1}` };
        h.rows.push(row);
        return row;
      },
    },
    askConversation: { update: async () => ({}) },
    aiUsage: { aggregate: async () => ({ _sum: { costMicroUsd: 0 } }), create: async () => ({}) },
    $queryRaw: async () => [],
    $transaction: async (work: unknown) => (typeof work === "function" ? work(prisma) : Promise.all(work as Promise<unknown>[])),
  };
  return { prisma, isAiPaused: async () => false };
});
vi.mock("@/lib/env", () => ({ env: { ANTHROPIC_API_KEY: "test" } }));
vi.mock("@/lib/ask/tools", () => ({
  ASK_TOOLS: [],
  toolActivityLabel: () => "Auditing the page",
  runAskTool: async () => ({ content: "{}", isError: false }),
}));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class Anthropic {
    static APIError = APIError;
    static RateLimitError = class extends APIError {};
    static InternalServerError = class extends APIError {};
    beta = {
      messages: {
        stream: (body: Record<string, unknown>) => {
          h.calls.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
          return { on: () => undefined, currentMessage: undefined, finalMessage: async () => h.reply() };
        },
      },
    };
  }
  return { default: Anthropic };
});

import { runRounds, type AskEvent } from "@/lib/ask/agent";
import { CUT_OFF } from "@/lib/ask/turns";

const usage = { input_tokens: 1, output_tokens: 1 };
const answer = (text: string) => ({ model: "claude-haiku-5-5", stop_reason: "end_turn", usage, content: [{ type: "text", text }] });
const question: Row = { id: "m1", role: "user", content: [{ type: "text", text: "Why?" }], fromPerson: true };
const asking: Row = { id: "m2", role: "assistant", content: [{ type: "tool_use", id: "t1", name: "audit_page", input: {} }], fromPerson: false };

async function run() {
  const events: AskEvent[] = [];
  const outcome = await runRounds({
    conversationId: "c1",
    workspaceId: "w1",
    userId: "u1",
    plan: "pro",
    model: "claude-haiku-5-5",
    emit: (e) => events.push(e),
  });
  return { outcome, events, text: events.map((e) => (e.type === "text" ? e.text : "")).join("") };
}

beforeEach(() => {
  h.rows = [];
  h.calls = [];
  h.reply = () => answer("Because.");
});

describe("carrying on with an answer", () => {
  it("lets an older conversation continue after the prompt or tools changed", async () => {
    h.rows = [question];
    await run();
    expect(h.calls[0]).toMatchObject({
      betas: ["thinking-binding-controls-2026-08-01"],
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
    });
  });

  it("sends a finished answer again when the browser missed it", async () => {
    h.rows = [question, { ...asking, content: [{ type: "text", text: "Your title is missing." }] }];
    const { outcome, text } = await run();
    expect(outcome).toBe("done");
    expect(text).toBe("Your title is missing.");
    expect(h.calls).toHaveLength(0);
  });

  it("closes checks the server never finished, then answers", async () => {
    h.rows = [question, asking];
    const { outcome } = await run();
    expect(outcome).toBe("done");
    expect(h.rows[2]).toMatchObject({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: CUT_OFF, is_error: true }] });
    expect(h.rows[3]).toMatchObject({ role: "assistant" });
  });

  it("stops without storing a second copy when another request did the step first", async () => {
    h.rows = [question];
    h.reply = () => {
      h.rows.push({ ...asking, content: [{ type: "text", text: "The other request's answer" }] });
      return answer("Because.");
    };
    const { outcome, events } = await run();
    expect(outcome).toBe("superseded");
    expect(h.rows).toHaveLength(2);
    expect(events.some((e) => e.type === "done" || e.type === "error")).toBe(false);
  });
});

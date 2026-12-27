import { beforeEach, describe, expect, it, vi } from "vitest";

/** Picking an answer up again: after a drop, a cut-off check, or a deploy that changed the prompt. */

interface Row {
  id: string;
  role: string;
  content: unknown;
  fromPerson: boolean;
}

interface LedgerRow {
  id: string;
  outcome: string;
  model: string;
  outputTokens: number;
  costMicroUsd: number;
}

const h = vi.hoisted(() => ({
  ledger: [] as { id: string; outcome: string; model: string; outputTokens: number; costMicroUsd: number }[],
  /** What the workspace had already spent, and calls it already has running. */
  spent: 0,
  running: 0,
  rows: [] as { id: string; role: string; content: unknown; fromPerson: boolean }[],
  calls: [] as Record<string, unknown>[],
  reply: (() => undefined) as () => unknown,
  tools: [] as string[],
  runTool: (async () => ({ content: "{}", isError: false })) as (name: string) => Promise<{ content: string; isError: boolean }>,
  /** Text a stream writes before it is stopped by the clock (null: it finishes at once). */
  writes: null as string | null,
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
    aiUsage: {
      aggregate: async ({ where }: { where: { workspaceId?: string } }) => ({
        _sum: { costMicroUsd: (where.workspaceId ? h.spent : 0) + h.ledger.reduce((n, r) => n + r.costMicroUsd, 0) },
      }),
      count: async () => h.ledger.filter((r) => r.outcome === "running").length + h.running,
      create: async ({ data }: { data: LedgerRow }) => {
        h.ledger.push({ ...data, id: `u${h.ledger.length + 1}` });
        return h.ledger[h.ledger.length - 1];
      },
      updateMany: async ({ where, data }: { where: { id: string }; data: Partial<LedgerRow> }) => {
        Object.assign(h.ledger.find((r) => r.id === where.id)!, data);
        return { count: 1 };
      },
      deleteMany: async ({ where }: { where: { id: string } }) => {
        h.ledger = h.ledger.filter((r) => r.id !== where.id);
        return { count: 1 };
      },
    },
    $queryRaw: async () => [],
    $executeRaw: async () => 1,
    $transaction: async (work: unknown) => (typeof work === "function" ? work(prisma) : Promise.all(work as Promise<unknown>[])),
  };
  return { prisma, isAiPaused: async () => false };
});
vi.mock("@/lib/env", () => ({ env: { ANTHROPIC_API_KEY: "test" } }));
vi.mock("@/lib/ask/tools", () => ({
  ASK_TOOLS: [],
  toolActivityLabel: () => "Auditing the page",
  runAskTool: async (name: string) => {
    h.tools.push(name);
    return h.runTool(name);
  },
}));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class Anthropic {
    static APIError = APIError;
    static RateLimitError = class extends APIError {};
    static InternalServerError = class extends APIError {};
    beta = {
      messages: {
        stream: (body: Record<string, unknown>, options: { signal: AbortSignal }) => {
          h.calls.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
          let write: (delta: string) => void = () => undefined;
          return {
            on: (event: string, fn: (delta: string) => void) => {
              if (event === "text") write = fn;
            },
            currentMessage: undefined,
            finalMessage: () => {
              if (h.writes === null) return Promise.resolve().then(() => h.reply());
              write(h.writes);
              return new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted"))));
            },
          };
        },
      },
    };
  }
  return { default: Anthropic };
});

import { runRounds, type AskEvent } from "@/lib/ask/agent";
import { CARRY_ON, CUT_OFF, keptLength } from "@/lib/ask/turns";
import { toChatMessages } from "@/lib/ask/display";

const usage = { input_tokens: 1, output_tokens: 1 };
const answer = (text: string) => ({ model: "claude-haiku-5-5", stop_reason: "end_turn", usage, content: [{ type: "text", text }] });
const question: Row = { id: "m1", role: "user", content: [{ type: "text", text: "Why?" }], fromPerson: true };
const asking: Row = { id: "m2", role: "assistant", content: [{ type: "tool_use", id: "t1", name: "audit_page", input: {} }], fromPerson: false };

async function run(more: { startedAt?: number; images?: { id: string; name: string; data: string }[] } = {}) {
  const events: AskEvent[] = [];
  const outcome = await runRounds({
    conversationId: "c1",
    workspaceId: "w1",
    userId: "u1",
    plan: "pro",
    model: "claude-haiku-5-5",
    emit: (e) => events.push(e),
    ...more,
  });
  return { outcome, events, text: events.map((e) => (e.type === "text" ? e.text : "")).join("") };
}

beforeEach(() => {
  h.ledger = [];
  h.spent = 0;
  h.running = 0;
  h.rows = [];
  h.calls = [];
  h.reply = () => answer("Because.");
  h.tools = [];
  h.runTool = async () => ({ content: "{}", isError: false });
  h.writes = null;
  vi.useRealTimers();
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

  it("runs the checks the last request did not finish, then answers", async () => {
    h.rows = [question, asking];
    const { outcome } = await run();
    expect(outcome).toBe("done");
    expect(h.tools).toEqual(["audit_page"]);
    expect(h.rows[2]).toMatchObject({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] });
    expect(h.rows[3]).toMatchObject({ role: "assistant" });
  });

  it("never starts an audit, a proposal or a post twice after an interruption", async () => {
    for (const name of ["start_site_audit", "propose_pull_request", "propose_hosting_action"]) {
      h.tools = [];
      h.rows = [question, { ...asking, content: [{ type: "tool_use", id: "t1", name, input: {} }] }];
      await run();
      expect(h.tools).toEqual([]);
      expect(h.rows[2]).toMatchObject({ content: [{ tool_use_id: "t1", content: CUT_OFF, is_error: true }] });
    }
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

describe("attached pictures", () => {
  const DATA = "/9j/PICTURE";
  const withPicture: Row = {
    id: "m1",
    role: "user",
    content: [{ type: "kavo_image", id: "img-00001", name: "error.png" }, { type: "text", text: "What is this?" }],
    fromPerson: true,
  };
  const sent = [{ id: "img-00001", name: "error.png", data: DATA }];
  const seen = (call: number) => JSON.stringify(h.calls[call]!.messages);

  it("reach the model and are never stored", async () => {
    h.rows = [withPicture];
    const { outcome } = await run({ images: sent });
    expect(outcome).toBe("done");
    expect(h.calls[0]).toMatchObject({
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Attached picture (error.png):" },
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: DATA } },
            { type: "text", text: "What is this?" },
          ],
        },
      ],
    });
    expect(JSON.stringify(h.rows)).not.toContain(DATA);
  });

  it("are said to be missing when the browser did not bring them", async () => {
    h.rows = [withPicture];
    await run();
    expect(seen(0)).toContain("did not come with this message");
    expect(seen(0)).not.toContain("kavo_image");
  });

  it("cost no answer when the model cannot open one", async () => {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    h.rows = [withPicture];
    h.reply = () => {
      if (h.calls.length > 1) return answer("I can't see it.");
      throw Object.assign(new (Anthropic.APIError as unknown as new (m: string) => Error)("Could not process image"), { status: 400 });
    };
    const { outcome, text } = await run({ images: sent });
    expect(outcome).toBe("done");
    expect(text).toBe("");
    expect(seen(0)).toContain(DATA);
    expect(seen(1)).not.toContain(DATA);
    expect(h.rows).toHaveLength(2);
  });
});

/**
 * Regression, 2026-12-22: the host cut every request at 30 seconds while
 * answers were planned for 60, so a long answer was cut and started over
 * until Kavo gave up with "The connection dropped".
 */
describe("finishing inside the host's 30 seconds", () => {
  const long = `${"The page lost places because its title no longer says script checker. ".repeat(4)}\n\n## Do this first\n\n1. Change the title.\n2. Link to it from`;

  it("keeps a half-written answer and carries on from there", async () => {
    vi.useFakeTimers();
    h.rows = [question];
    h.writes = long;
    const started = Date.now();
    const first = run();
    await vi.advanceTimersByTimeAsync(29_000);
    const { outcome, events } = await first;
    expect(outcome).toBe("continue");
    expect(Date.now() - started).toBeLessThan(30_000);
    const rewind = events.find((e) => e.type === "rewind");
    expect(rewind).toEqual({ type: "rewind", chars: "2. Link to it from".length });
    expect(h.rows).toHaveLength(3);
    expect(h.rows[2]).toMatchObject({ role: "user", fromPerson: false, content: [{ type: "text", text: CARRY_ON }] });

    h.writes = null;
    h.reply = () => answer("2. Link to it from the blog post.");
    vi.useRealTimers();
    const second = await run();
    expect(second.outcome).toBe("done");
    expect(h.calls[1]).toMatchObject({ output_config: { effort: "low" } });
    const shown = toChatMessages(h.rows);
    expect(shown).toHaveLength(2);
    expect(shown[1]!.text).toContain("1. Change the title.\n2. Link to it from the blog post.");
    expect(shown[1]!.text).not.toContain("ran out of time");
  });

  it("does the round again when nothing was written yet", async () => {
    vi.useFakeTimers();
    h.rows = [question];
    h.writes = "";
    const first = run();
    await vi.advanceTimersByTimeAsync(29_000);
    expect((await first).outcome).toBe("slow");
    expect(h.rows).toHaveLength(1);
  });

  it("stops the round in time when the server was slow to start", async () => {
    vi.useFakeTimers();
    h.rows = [question];
    h.writes = long;
    const started = Date.now();
    const first = run({ startedAt: started - 9_000 });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await first).outcome).toBe("continue");
  });

  it("gives up on a check that hangs instead of dying with it", async () => {
    vi.useFakeTimers();
    h.rows = [question];
    h.reply = () => ({ ...answer(""), stop_reason: "tool_use", content: asking.content });
    h.runTool = () => new Promise(() => undefined);
    const first = run();
    await vi.advanceTimersByTimeAsync(29_000);
    expect((await first).outcome).toBe("continue");
    expect(h.rows[2]).toMatchObject({ content: [{ tool_use_id: "t1", content: CUT_OFF, is_error: true }] });
  });

  it("hands checks to the next request when little time is left", async () => {
    vi.useFakeTimers();
    h.rows = [question];
    h.reply = () => {
      vi.setSystemTime(Date.now() + 21_000);
      return { ...answer(""), stop_reason: "tool_use", content: asking.content };
    };
    expect((await run()).outcome).toBe("continue");
    expect(h.tools).toEqual([]);
    expect(h.rows).toHaveLength(2);
  });
});

describe("keptLength", () => {
  const p = "A finished line that says something useful to the person reading it.\n".repeat(3);
  it("keeps whole lines only, never the inside of a code block", () => {
    expect(keptLength(`${p}half a li`)).toBe(p.length);
    expect(keptLength(`${p}\`\`\`html\n<title>One</title>\n<meta`)).toBe(p.length);
    const block = `${p}\`\`\`html\n<title>One</title>\n\`\`\`\n`;
    expect(keptLength(`${block}and th`)).toBe(block.length);
  });
  it("keeps nothing when there is too little", () => {
    expect(keptLength("Short.\nAnd a h")).toBe(0);
    expect(keptLength("")).toBe(0);
  });
});

describe("the cost of an answer", () => {
  it("is held before the call and settled at what it really used", async () => {
    h.rows = [question];
    let whileRunning: string | undefined;
    h.reply = () => {
      whileRunning = h.ledger[0]?.outcome;
      return answer("Because.");
    };
    await run();
    expect(whileRunning).toBe("running");
    expect(h.ledger).toHaveLength(1);
    expect(h.ledger[0]).toMatchObject({ outcome: "ok", outputTokens: 1 });
  });

  it("stops an answer whose workspace is out of credits, without calling the model", async () => {
    h.rows = [question, asking];
    h.spent = 851 * 10_000; // Pro's 800 credits and the 50 a started answer may go over
    const { outcome, events } = await run();
    expect(outcome).toBe("error");
    expect(events.find((e) => e.type === "error")).toMatchObject({ code: "quota" });
    expect(h.calls).toHaveLength(0);
  });

  it("refuses a pile of calls at once", async () => {
    h.rows = [question];
    h.running = 6;
    expect((await run()).outcome).toBe("error");
    expect(h.calls).toHaveLength(0);
  });

  it("counts what a cut-off round wrote, and never as free", async () => {
    vi.useFakeTimers();
    h.rows = [question];
    h.writes = "A sentence. ".repeat(100);
    const running = run({ startedAt: Date.now() });
    await vi.advanceTimersByTimeAsync(27_000);
    await running;
    expect(h.ledger[0]).toMatchObject({ outcome: "unusable" });
    expect(h.ledger[0]!.outputTokens).toBeGreaterThanOrEqual(342);
  });

  it("gives nothing back to a request the API refused to run", async () => {
    h.rows = [question];
    h.reply = () => {
      throw new Error("bad request");
    };
    await run();
    expect(h.ledger).toHaveLength(0);
  });

  it("stops an answer that has been carried on too many times", async () => {
    const part: Row = { id: "p", role: "assistant", content: [{ type: "text", text: "More." }], fromPerson: false };
    const on: Row = { id: "o", role: "user", content: [{ type: "text", text: CARRY_ON }], fromPerson: false };
    h.rows = [question, ...Array.from({ length: 9 }, () => [part, on]).flat()];
    expect((await run()).outcome).toBe("error");
    expect(h.calls).toHaveLength(0);
  });
});

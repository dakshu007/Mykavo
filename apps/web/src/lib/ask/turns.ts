import { prisma, type Prisma } from "@mykavo/database";

export { CARRY_ON } from "@/lib/ask/turns-text";

/**
 * Keeps a server conversation valid for the next question.
 *
 * - A person can stop an answer (or close the tab) while Kavo's tools run.
 *   The assistant message asking for those tools is already stored, but its
 *   results never are, and the model API refuses a history where a tool call
 *   has no result. `closeOpenToolCalls` answers each open call with a short
 *   "stopped" result.
 * - Retry and Edit replace the last question and its answer in the browser;
 *   `discardLastTurn` does the same on the server so Kavo does not see the
 *   old turn twice.
 */

interface Row {
  id: string;
  role: string;
  content: unknown;
  fromPerson: boolean;
  createdAt: Date;
}

/** tool_use ids in an assistant message's content, if any. */
export function openToolUseIds(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  const ids: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && (block as { type?: unknown }).type === "tool_use") {
      const id = (block as { id?: unknown }).id;
      if (typeof id === "string") ids.push(id);
    }
  }
  return ids;
}

/** The visible text of a stored assistant message. */
export function answerText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((b) => (b && typeof b === "object" && (b as { type?: unknown }).type === "text" ? String((b as { text?: unknown }).text ?? "") : ""))
    .join("");
}

/** What Kavo reads for a check that was cut off (the server stopped), as opposed to stopped by the person. */
export const CUT_OFF = "This check was cut off before it finished. Run it again if it is still needed.";

/** Tool results that close the given calls as stopped. */
export function stoppedResults(ids: string[], content = "Stopped by the person before this check finished."): { type: "tool_result"; tool_use_id: string; content: string; is_error: true }[] {
  return ids.map((id) => ({
    type: "tool_result" as const,
    tool_use_id: id,
    content,
    is_error: true as const,
  }));
}

/** Less than this is not worth keeping: the step is simply done again. */
const MIN_KEPT = 160;

/**
 * How much of a half-written answer to keep: up to the last finished line
 * outside a code block, so what follows joins on cleanly. 0 when there is too little to keep.
 */
export function keptLength(text: string): number {
  let at = 0;
  let safe = 0;
  let fence: string | null = null;
  for (const line of text.split("\n").slice(0, -1)) {
    at += line.length + 1;
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && fence && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
    if (!fence) safe = at;
  }
  return safe >= MIN_KEPT ? safe : 0;
}

async function lastRow(conversationId: string): Promise<Row | null> {
  return prisma.askMessage.findFirst({
    where: { conversationId },
    orderBy: { createdAt: "desc" },
    select: { id: true, role: true, content: true, fromPerson: true, createdAt: true },
  });
}

export async function closeOpenToolCalls(conversationId: string): Promise<void> {
  const last = await lastRow(conversationId);
  if (!last || last.role !== "assistant") return;
  const ids = openToolUseIds(last.content);
  if (ids.length === 0) return;
  await prisma.askMessage.create({
    data: {
      conversationId,
      role: "user",
      content: stoppedResults(ids) as unknown as Prisma.InputJsonValue,
      fromPerson: false,
    },
  });
}

export async function discardLastTurn(conversationId: string): Promise<void> {
  const question = await prisma.askMessage.findFirst({
    where: { conversationId, fromPerson: true },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!question) return;
  await prisma.askMessage.deleteMany({ where: { conversationId, createdAt: { gte: question.createdAt } } });
}

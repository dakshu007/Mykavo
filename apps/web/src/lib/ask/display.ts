/**
 * Turns a stored conversation (raw Anthropic content blocks, including tool
 * calls, tool results and thinking) into what the chat shows: the person's
 * questions and Kavo's answers. One answer can span several stored assistant
 * messages (one per tool round); they are joined into one bubble, with the
 * checks Kavo ran listed alongside. Pure, so it is tested without a database.
 */

import { toolActivityLabel } from "@/lib/ask/tool-labels";
import { STYLE_OPEN } from "@/lib/ask/answer-style";
import { SITE_OPEN } from "@/lib/ask/chosen-site";
import { CARRY_ON } from "@/lib/ask/turns-text";
import { EARLIER_OPEN } from "@/lib/ask/limits";
import { isImageNote, type ImageRef } from "@/lib/ask/images";

export interface StoredMessage {
  role: string;
  content: unknown;
  fromPerson: boolean;
}

export type ChatMessage =
  | { role: "user"; text: string; images?: ImageRef[] }
  | { role: "assistant"; text: string; checks: string[] };

interface Block {
  type?: unknown;
  text?: unknown;
  name?: unknown;
  input?: unknown;
}

function blocks(content: unknown): Block[] {
  return Array.isArray(content) ? (content as Block[]) : [];
}

export function toChatMessages(rows: StoredMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  let current: { role: "assistant"; text: string; checks: string[] } | null = null;
  // The next text finishes a half-written answer, so it joins on with no gap.
  let joins = false;

  for (const row of rows) {
    if (row.role === "user") {
      if (!row.fromPerson) {
        // Tool results and notes to Kavo: not shown.
        joins = blocks(row.content)[0]?.text === CARRY_ON;
        continue;
      }
      current = null;
      joins = false;
      const text = blocks(row.content)
        .filter(
          (b) =>
            b.type === "text" &&
            typeof b.text === "string" &&
            !b.text.startsWith(EARLIER_OPEN) &&
            !b.text.startsWith(STYLE_OPEN) &&
            !b.text.startsWith(SITE_OPEN),
        )
        .map((b) => b.text as string)
        .join("\n");
      const images = blocks(row.content).filter(isImageNote).map(({ id, name }) => ({ id, name }));
      out.push({ role: "user", text, ...(images.length > 0 ? { images } : {}) });
      continue;
    }
    if (!current) {
      current = { role: "assistant", text: "", checks: [] };
      out.push(current);
    }
    for (const b of blocks(row.content)) {
      if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
        current.text = current.text ? `${current.text}${joins ? "" : "\n\n"}${b.text}` : b.text;
        joins = false;
      } else if (b.type === "tool_use" && typeof b.name === "string") {
        current.checks.push(toolActivityLabel(b.name, b.input));
      }
    }
  }
  return out;
}

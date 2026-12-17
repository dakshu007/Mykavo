/**
 * Reading Kavo's streamed answers: the pure half of the web's readStream /
 * continueAnswer (apps/web/src/components/ask/ask-app.tsx), so the rules that
 * keep an answer from ever hanging can be unit-tested.
 *
 * An answer arrives as NDJSON over one or more requests. Each response ends
 * one of three ways:
 *   - settled: a "done" or "error" line arrived. Finished.
 *   - more:    a "continue" line arrived. Ask /api/ask/continue for the rest
 *              straight away ("slow" means the last round ran out of time and
 *              will be redone, so the next request says how many in a row).
 *   - dropped: neither. The connection died mid-answer. The server keeps
 *              every finished step, so the text streamed since the last
 *              status line (the unfinished step) is trimmed, and the answer
 *              is picked up again after a short, growing pause.
 * After too many requests, or too many drops in a row, the answer gives up
 * with a clear message rather than leaving a status spinning forever.
 */

import type { AssistantView, ProposalView, StreamLine } from "./types";

/** Requests one answer may take; each one is a short server call. */
export const MAX_CONTINUES = 14;
/** Dropped connections in a row before Kavo gives up and offers a retry. */
export const MAX_DROPS = 3;
/** Pause before reconnecting after a drop, multiplied by the drop count. */
export const RECONNECT_MS = 1_200;

/** Status lines that are checks Kavo ran (shown as the evidence behind an answer). */
const CHECK_PREFIX = /^(Auditing|Reading|Following|Looking up|Checking|Searching)/;

/** Parse one NDJSON line; null for blank, malformed or unknown lines. */
export function parseLine(raw: string): StreamLine | null {
  const text = raw.trim();
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  switch (v.type) {
    case "conversation":
      return typeof v.id === "string"
        ? { type: "conversation", id: v.id, title: typeof v.title === "string" ? v.title : "" }
        : null;
    case "status":
      return typeof v.text === "string" ? { type: "status", text: v.text } : null;
    case "text":
      return typeof v.text === "string" ? { type: "text", text: v.text } : null;
    case "proposal":
      return v.proposal && typeof v.proposal === "object" && typeof (v.proposal as { id?: unknown }).id === "string"
        ? { type: "proposal", proposal: v.proposal as ProposalView }
        : null;
    case "rewind":
      return { type: "rewind", chars: typeof v.chars === "number" && Number.isFinite(v.chars) ? v.chars : 0 };
    case "continue":
      return { type: "continue", ...(v.slow ? { slow: true } : {}) };
    case "done":
      return { type: "done" };
    case "error":
      return {
        type: "error",
        code: typeof v.code === "string" ? v.code : "failed",
        message: typeof v.message === "string" ? v.message : "Something went wrong. Please try again.",
      };
    default:
      return null;
  }
}

/**
 * Splits a byte stream's decoded text into complete lines. Chunks arrive cut
 * anywhere - mid-line, mid-character even (the decoder handles that) - so a
 * partial last line is held until its newline arrives.
 */
export class LineSplitter {
  private buffer = "";

  /** Feed a chunk; returns the complete lines it finished, parsed. */
  push(chunk: string): StreamLine[] {
    this.buffer += chunk;
    const out: StreamLine[] = [];
    let nl: number;
    while ((nl = this.buffer.indexOf("\n")) >= 0) {
      const line = parseLine(this.buffer.slice(0, nl));
      this.buffer = this.buffer.slice(nl + 1);
      if (line) out.push(line);
    }
    return out;
  }

  /** The stream ended: a final line without a newline still counts. */
  flush(): StreamLine[] {
    const line = parseLine(this.buffer);
    this.buffer = "";
    return line ? [line] : [];
  }
}

/** Drop the last `chars` characters of an answer (a redone or unfinished step). */
export function trimText(m: AssistantView, chars: number): AssistantView {
  if (chars <= 0) return m;
  return { ...m, text: m.text.slice(0, Math.max(0, m.text.length - chars)) };
}

/** What one line does to the answer being written. "conversation" and "continue" leave it alone. */
export function applyLine(m: AssistantView, line: StreamLine): AssistantView {
  switch (line.type) {
    case "status": {
      const checks =
        CHECK_PREFIX.test(line.text) && !m.checks.includes(line.text) ? [...m.checks, line.text] : m.checks;
      return { ...m, status: line.text, checks };
    }
    case "text":
      return { ...m, text: m.text + line.text };
    case "proposal":
      return { ...m, proposals: [...(m.proposals ?? []), line.proposal] };
    case "rewind":
      return trimText(m, Math.max(0, line.chars));
    case "done":
      return { ...m, status: undefined };
    case "error":
      return { ...m, status: undefined, error: { code: line.code, message: line.message } };
    default:
      return m;
  }
}

/** How one streamed response ended. */
export interface StreamEnd {
  id: string | null;
  /** The server asked to be called again for the rest. */
  more: boolean;
  /** The last round ran out of time and will be redone. */
  slow: boolean;
  /** A final "done" or "error" arrived; false means the connection dropped mid-answer. */
  settled: boolean;
  /** Characters streamed since the last status line: the unfinished step's text. */
  tail: number;
}

export function emptyEnd(id: string | null = null): StreamEnd {
  return { id, more: false, slow: false, settled: false, tail: 0 };
}

/** Fold one line into the response's ending. */
export function trackLine(end: StreamEnd, line: StreamLine): StreamEnd {
  switch (line.type) {
    case "conversation":
      return { ...end, id: line.id };
    case "status":
    case "rewind":
      return { ...end, tail: 0 };
    case "text":
      return { ...end, tail: end.tail + line.text.length };
    case "continue":
      return { ...end, more: true, slow: Boolean(line.slow) };
    case "done":
    case "error":
      return { ...end, settled: true };
    default:
      return end;
  }
}

/** Where the continue loop stands. */
export interface LoopState {
  /** Requests in a row whose round was cut short (sent as `slow`). */
  slowRun: number;
  /** Dropped connections in a row. */
  drops: number;
  /** Requests made so far for this answer. */
  requests: number;
}

/** The loop's state after the first response ended unsettled. */
export function startLoop(from?: Pick<StreamEnd, "slow" | "settled">): LoopState {
  return {
    slowRun: from?.slow ? 1 : 0,
    drops: from && !from.settled && !from.slow ? 1 : 0,
    requests: 0,
  };
}

export type LoopStep =
  | { kind: "finished" }
  /** Ask for the rest now. */
  | { kind: "continue"; state: LoopState }
  /** The connection dropped: trim the unfinished step, wait, then ask again. */
  | { kind: "reconnect"; state: LoopState; trim: number; waitMs: number }
  | { kind: "give-up"; message: string };

export const GIVE_UP_DROPPED = "Kavo lost the connection. Your progress is saved, so try again.";
export const GIVE_UP_TOO_LONG = "This answer took too many steps. Try asking about one page or one fix at a time.";

/** Decide what follows a continue request that ended with `end`. */
export function nextStep(state: LoopState, end: StreamEnd): LoopStep {
  if (end.settled) return { kind: "finished" };
  const requests = state.requests + 1;
  if (end.more) {
    if (requests >= MAX_CONTINUES) return { kind: "give-up", message: GIVE_UP_TOO_LONG };
    return { kind: "continue", state: { slowRun: end.slow ? state.slowRun + 1 : 0, drops: 0, requests } };
  }
  const drops = state.drops + 1;
  if (drops > MAX_DROPS) return { kind: "give-up", message: GIVE_UP_DROPPED };
  if (requests >= MAX_CONTINUES) return { kind: "give-up", message: GIVE_UP_TOO_LONG };
  return {
    kind: "reconnect",
    state: { slowRun: state.slowRun, drops, requests },
    trim: end.tail,
    waitMs: RECONNECT_MS * drops,
  };
}

/** The body of a /api/ask/continue request for this loop state. */
export function continueBody(conversationId: string, state: LoopState): { conversationId: string; slow?: number } {
  return { conversationId, ...(state.slowRun > 0 ? { slow: Math.min(10, state.slowRun) } : {}) };
}

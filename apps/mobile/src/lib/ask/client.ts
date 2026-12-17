/**
 * Ask Kavo's network calls, against the web's own /api/ask/* routes - the
 * app sends the same session cookie as the dashboard (lib/api.ts), so a
 * conversation, a proposal or a merge here is exactly the one on the web.
 *
 * Answers stream as NDJSON. React Native's built-in fetch buffers the whole
 * body, so the stream is read with `expo/fetch`, whose Response exposes a
 * ReadableStream body on Android and iOS (and is the browser's own fetch on
 * the web preview). TextDecoder is installed globally by Expo's runtime.
 */

import { fetch as expoFetch } from "expo/fetch";
import { Platform } from "react-native";

import { reportUnauthorized, requestHeaders } from "../api";
import { API_BASE } from "../auth";
import { LineSplitter } from "./stream";
import type {
  AskErrorView,
  AskMeta,
  ConnectionsResponse,
  LocalMessage,
  ProposalView,
  StreamLine,
} from "./types";

const GENERIC = "Something went wrong. Please try again.";

function webCredentials(): { credentials?: "include" } {
  return Platform.OS === "web" ? { credentials: "include" } : {};
}

/** The error body the ask routes send: { error, code }. */
async function errorOf(res: { status: number; json: () => Promise<unknown> }): Promise<AskErrorView> {
  if (res.status === 401) reportUnauthorized();
  try {
    const body = (await res.json()) as { error?: unknown; code?: unknown };
    return {
      code: typeof body.code === "string" ? body.code : res.status === 401 ? "signin" : "failed",
      message: typeof body.error === "string" ? body.error : GENERIC,
    };
  } catch {
    return { code: "failed", message: GENERIC };
  }
}

export class AskError extends Error {
  code: string;
  status: number;
  constructor(status: number, view: AskErrorView) {
    super(view.message);
    this.name = "AskError";
    this.code = view.code;
    this.status = status;
  }
}

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await expoFetch(`${API_BASE}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...requestHeaders(),
    },
    ...(init?.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    ...webCredentials(),
  });
  if (!res.ok) throw new AskError(res.status, await errorOf(res));
  return (await res.json()) as T;
}

export type ProposalAction = "apply" | "merge" | "dismiss" | "rollback";

export const askApi = {
  /** Plan, question allowance, models and the per-person storage key. */
  meta: () => call<AskMeta>("/api/ask/conversations"),

  /** The server's working copy (24 hours): to resume an answer still being written. */
  conversation: (id: string) =>
    call<{ messages: LocalMessage[]; pending: boolean }>(`/api/ask/conversations/${encodeURIComponent(id)}`),

  deleteConversation: (id: string) =>
    call<{ ok: true }>(`/api/ask/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** One proposal with its live status (checks, preview, production deploy, rollback). */
  proposal: (id: string) => call<{ proposal: ProposalView }>(`/api/ask/proposals/${encodeURIComponent(id)}`),

  /** Approve, merge, dismiss or roll back - the web card's own routes. */
  act: (id: string, action: ProposalAction, body?: unknown) =>
    call<{ proposal: ProposalView }>(`/api/ask/proposals/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      ...(body !== undefined ? { body } : {}),
    }),

  connections: () => call<ConnectionsResponse>("/api/ask/connections"),
};

export type StreamOutcome = { ok: true } | { ok: false; error: AskErrorView };

/**
 * POST to a streaming ask route and hand each parsed line to `onLines` as it
 * arrives. Resolves when the stream ends - however it ends: whether it
 * finished properly is read from the lines, not from here. Rejects only when
 * the request could not be made or was aborted.
 */
export async function streamAsk(
  path: "/api/ask/chat" | "/api/ask/continue",
  body: unknown,
  signal: AbortSignal,
  onLines: (lines: StreamLine[]) => void,
): Promise<StreamOutcome> {
  const res = await expoFetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      Accept: "application/x-ndjson, application/json",
      "Content-Type": "application/json",
      ...requestHeaders(),
    },
    body: JSON.stringify(body),
    signal,
    ...webCredentials(),
  });
  if (!res.ok) return { ok: false, error: await errorOf(res) };

  const splitter = new LineSplitter();
  const reader = res.body?.getReader();
  if (!reader) {
    // No stream support at all: take the body whole. Still correct, just not live.
    onLines([...splitter.push(await res.text()), ...splitter.flush()]);
    return { ok: true };
  }
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = splitter.push(decoder.decode(value, { stream: true }));
      if (lines.length > 0) onLines(lines);
    }
  } catch (err) {
    if (signal.aborted) throw err;
    // The connection dropped mid-answer: what arrived is kept, and the
    // caller sees an unsettled ending and picks the answer up again.
  }
  const rest = splitter.flush();
  if (rest.length > 0) onLines(rest);
  return { ok: true };
}

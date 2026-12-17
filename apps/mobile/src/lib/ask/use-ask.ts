/**
 * Ask Kavo's chat state: a port of the web's AskApp logic
 * (apps/web/src/components/ask/ask-app.tsx) for the phone.
 *
 * - Answers stream in; long ones arrive over several requests (the server's
 *   functions stop at 60s), so the stream ends with {type:"continue"} and the
 *   rest is asked for straight away. A dropped connection is picked up again
 *   after its unfinished step is trimmed (lib/ask/stream.ts has the rules),
 *   and every path ends with the status cleared - an answer is never left
 *   spinning on "Writing the answer".
 * - Streamed text is applied to a ref and flushed to React at most every
 *   ~64ms, so a fast answer re-renders the thread ~15 times a second instead
 *   of once per token, and only the last message ever changes identity.
 * - Conversations, ticks, the draft and the chosen model are kept on this
 *   device (lib/ask/local-store.ts), under the server's per-person key.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { askApi, streamAsk } from "./client";
import { withTick, withoutConversation, type ChecklistState } from "./checklist";
import {
  deleteConversation,
  loadChecklist,
  loadDraft,
  loadIndex,
  loadMessages,
  loadModel,
  pinConversation,
  renameConversation,
  saveChecklist,
  saveConversation,
  saveDraft,
  saveModel,
} from "./local-store";
import {
  applyLine,
  continueBody,
  emptyEnd,
  nextStep,
  RECONNECT_MS,
  startLoop,
  trackLine,
  trimText,
  type StreamEnd,
} from "./stream";
import { dropLastTurn, historyFor, lastUserIndex, titleOf, toLocal } from "./thread";
import type {
  AnswerFeedback,
  AskMeta,
  AssistantView,
  ChatMessage,
  LocalConversationMeta,
  ModelInfo,
  ProposalView,
  StreamLine,
} from "./types";

/** Before the plan is known: Haiku, the others shown locked (the web's fallback). */
export const FALLBACK_MODELS: ModelInfo = {
  all: [
    { id: "claude-haiku-5-5", name: "Haiku 5.5", blurb: "Quickest answers", minPlan: "free" },
    { id: "claude-sonnet-5-5", name: "Sonnet 5.5", blurb: "Fast and sharp", minPlan: "starter" },
    { id: "claude-opus-5-5", name: "Opus 5.5", blurb: "Deepest analysis", minPlan: "pro" },
  ],
  allowed: ["claude-haiku-5-5"],
  default: "claude-haiku-5-5",
};

/** How often streamed text reaches the screen. */
const FLUSH_MS = 64;

const CONNECTION_LOST = "Connection lost. Please try again.";

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });
}

export function useAsk() {
  const [meta, setMeta] = useState<AskMeta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [index, setIndex] = useState<LocalConversationMeta[]>([]);
  const [messages, setMessagesState] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationIdState] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInputState] = useState("");
  const [editing, setEditing] = useState(false);
  const [model, setModelState] = useState<string>(FALLBACK_MODELS.default);
  const [checks, setChecks] = useState<ChecklistState>({});

  // Refs are the source of truth while an answer streams; state mirrors them.
  const messagesRef = useRef<ChatMessage[]>([]);
  const idRef = useRef<string | null>(null);
  const liveRef = useRef<AssistantView | null>(null);
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const storageKey = useRef<string | null>(null);
  // A chat whose expired server copy is being replaced by a new id.
  const replacing = useRef<string | null>(null);
  // Chats deleted while an answer was still arriving: never saved again.
  const deleted = useRef(new Set<string>());
  const modelRef = useRef(model);
  const modelTouched = useRef(false);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftRestored = useRef(false);

  const setThread = useCallback((next: ChatMessage[]) => {
    messagesRef.current = next;
    setMessagesState(next);
  }, []);

  const setConversationId = useCallback((id: string | null) => {
    idRef.current = id;
    setConversationIdState(id);
  }, []);

  /* ------------------------------ live answer ------------------------------ */

  const commitLive = useCallback(() => {
    if (flushTimer.current) {
      clearTimeout(flushTimer.current);
      flushTimer.current = null;
    }
    const live = liveRef.current;
    const all = messagesRef.current;
    const last = all[all.length - 1];
    if (!live || !last || last.role !== "assistant" || last === live) return;
    setThread([...all.slice(0, -1), live]);
  }, [setThread]);

  const patchLive = useCallback(
    (fn: (m: AssistantView) => AssistantView, immediate = true) => {
      const live = liveRef.current;
      if (!live) return;
      liveRef.current = fn(live);
      if (immediate) commitLive();
      else if (!flushTimer.current) flushTimer.current = setTimeout(commitLive, FLUSH_MS);
    },
    [commitLive],
  );

  /** Never leave a status hanging: whatever happened, the answer settles. */
  const settleLive = useCallback(() => {
    patchLive((m) => (m.status ? { ...m, status: undefined } : m));
    liveRef.current = null;
  }, [patchLive]);

  /* -------------------------------- storage -------------------------------- */

  const persist = useCallback(
    (touch = true) => {
      const key = storageKey.current;
      const id = idRef.current;
      const all = messagesRef.current;
      if (!key || !id || all.length === 0 || deleted.current.has(id)) return;
      const existing = touch ? null : index.find((c) => c.id === id);
      const replaces = replacing.current;
      replacing.current = null;
      void saveConversation(
        key,
        { id, title: titleOf(all), model: modelRef.current, updatedAt: existing?.updatedAt ?? Date.now() },
        toLocal(all),
        replaces,
      ).then(setIndex);
    },
    [index],
  );

  const refreshMeta = useCallback(async () => {
    try {
      const data = await askApi.meta();
      setMeta(data);
      setMetaError(null);
      const first = storageKey.current !== data.storageKey;
      storageKey.current = data.storageKey;
      if (first) {
        const [list, ticks, stored] = await Promise.all([
          loadIndex(data.storageKey),
          loadChecklist(data.storageKey),
          loadModel(data.storageKey),
        ]);
        setIndex(list);
        setChecks(ticks);
        // The model last picked on this phone, else the plan's default (its best).
        if (!modelTouched.current) {
          const initial = stored && data.models.allowed.includes(stored) ? stored : data.models.default;
          modelRef.current = initial;
          setModelState(initial);
        }
        if (!draftRestored.current) {
          draftRestored.current = true;
          const draft = await loadDraft(data.storageKey);
          if (draft) setInputState((prev) => prev || draft);
        }
      }
      // The plan's default, unless the person picked (or kept) an allowed one.
      if (!data.models.allowed.includes(modelRef.current)) {
        modelRef.current = data.models.default;
        setModelState(data.models.default);
      }
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : "Could not reach Kavo.");
    }
  }, []);

  // First load, after the first paint (refreshMeta only sets state once the
  // network answers, but the lint rule cannot see through the call).
  useEffect(() => {
    const timer = setTimeout(() => void refreshMeta(), 0);
    return () => clearTimeout(timer);
  }, [refreshMeta]);

  // Nothing may outlive the screen: an unmounted chat stops its request.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (flushTimer.current) clearTimeout(flushTimer.current);
      if (draftTimer.current) clearTimeout(draftTimer.current);
    },
    [],
  );

  /** The composer's text, kept on this device until it is sent. */
  const setInput = useCallback((value: string) => {
    setInputState(value);
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      if (storageKey.current) saveDraft(storageKey.current, value);
    }, 400);
  }, []);

  const setModel = useCallback((id: string) => {
    modelTouched.current = true;
    modelRef.current = id;
    setModelState(id);
    if (storageKey.current) saveModel(storageKey.current, id);
  }, []);

  /* -------------------------------- streaming ------------------------------ */

  /** Apply streamed lines to the answer, folding them into `end`. */
  const handleLines = useCallback(
    (lines: StreamLine[], end: { current: StreamEnd }) => {
      let structural = false;
      for (const line of lines) {
        end.current = trackLine(end.current, line);
        if (line.type === "conversation") {
          const prev = idRef.current;
          // A restored chat gets a new server id: the old local entry is replaced.
          if (prev && prev !== line.id) replacing.current = prev;
          setConversationId(line.id);
          continue;
        }
        if (line.type !== "text") structural = true;
        const live = liveRef.current;
        if (live) liveRef.current = applyLine(live, line);
      }
      if (structural) commitLive();
      else if (!flushTimer.current) flushTimer.current = setTimeout(commitLive, FLUSH_MS);
    },
    [commitLive, setConversationId],
  );

  /**
   * Keep asking for the rest of a long answer until it is complete, the
   * person stops it, or it clearly cannot finish.
   */
  const continueAnswer = useCallback(
    async (id: string, signal: AbortSignal, from?: Pick<StreamEnd, "slow" | "settled">) => {
      let state = startLoop(from);
      const giveUp = (message: string) =>
        patchLive((m) => ({ ...m, status: undefined, error: { code: "failed", message } }));
      for (;;) {
        if (signal.aborted) return;
        if (state.drops > 0) {
          patchLive((m) => ({ ...m, status: "Reconnecting" }));
          await sleep(RECONNECT_MS * state.drops, signal);
          if (signal.aborted) return;
        }
        const end = { current: emptyEnd(id) };
        try {
          const outcome = await streamAsk("/api/ask/continue", continueBody(id, state), signal, (lines) =>
            handleLines(lines, end),
          );
          if (!outcome.ok) {
            giveUp(outcome.error.message || "Kavo lost the thread. Please ask again.");
            return;
          }
        } catch (err) {
          if (signal.aborted) throw err;
          // The request itself failed: counted as a dropped connection below.
        }
        const step = nextStep(state, end.current);
        if (step.kind === "finished") return;
        if (step.kind === "give-up") {
          giveUp(step.message);
          return;
        }
        if (step.kind === "reconnect") patchLive((m) => trimText(m, step.trim));
        state = step.state;
      }
    },
    [handleLines, patchLive],
  );

  /** Begin a new answer bubble at the end of the thread. */
  const startLive = useCallback(
    (base: ChatMessage[], status: string) => {
      const live: AssistantView = { role: "assistant", text: "", checks: [], status };
      liveRef.current = live;
      setThread([...base, live]);
    },
    [setThread],
  );

  const send = useCallback(
    async (question: string, opts?: { replaceLast?: boolean }) => {
      const q = question.trim().slice(0, 4000);
      if (!q || busyRef.current) return;
      const replaceTurn = opts?.replaceLast ?? editing;
      const all = messagesRef.current;
      const base = replaceTurn ? dropLastTurn(all) : all;
      const controller = new AbortController();
      abortRef.current = controller;
      busyRef.current = true;
      setBusy(true);
      setInputState("");
      if (storageKey.current) saveDraft(storageKey.current, "");
      setEditing(false);
      startLive([...base, { role: "user", text: q }], "Thinking");

      const startId = idRef.current;
      const allowed = meta?.models.allowed ?? FALLBACK_MODELS.allowed;
      try {
        const end = { current: emptyEnd(startId) };
        const outcome = await streamAsk(
          "/api/ask/chat",
          {
            question: q,
            ...(allowed.includes(modelRef.current) ? { model: modelRef.current } : {}),
            ...(startId
              ? {
                  conversationId: startId,
                  ...(replaceTurn ? { replaceLastTurn: true } : {}),
                  // Used only if the server's 24-hour copy has expired.
                  history: historyFor(base),
                }
              : {}),
          },
          controller.signal,
          (lines) => handleLines(lines, end),
        );
        if (!outcome.ok) {
          patchLive((m) => ({ ...m, status: undefined, error: outcome.error }));
          return;
        }
        const cid = end.current.id ?? startId;
        if (!end.current.settled) {
          if (!end.current.more) patchLive((m) => trimText(m, end.current.tail));
          if (cid) await continueAnswer(cid, controller.signal, end.current);
          else patchLive((m) => ({ ...m, status: undefined, error: { code: "failed", message: CONNECTION_LOST } }));
        }
      } catch {
        if (controller.signal.aborted) patchLive((m) => ({ ...m, status: undefined, stopped: true }));
        else patchLive((m) => ({ ...m, status: undefined, error: { code: "failed", message: CONNECTION_LOST } }));
      } finally {
        settleLive();
        abortRef.current = null;
        busyRef.current = false;
        setBusy(false);
        persist();
        void refreshMeta();
      }
    },
    [editing, meta, startLive, handleLines, patchLive, continueAnswer, settleLive, persist, refreshMeta],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /* ------------------------------ conversations ---------------------------- */

  const openConversation = useCallback(
    async (id: string) => {
      if (busyRef.current) return;
      setEditing(false);
      const key = storageKey.current;
      const local = key ? await loadMessages(key, id) : [];
      setConversationId(id);
      setThread(local.map((m) => (m.role === "user" ? m : { ...m })));
      const saved = index.find((c) => c.id === id);
      if (saved?.model && (meta?.models.allowed ?? []).includes(saved.model)) {
        modelRef.current = saved.model;
        setModelState(saved.model);
      }
      // An answer still being written (the app was closed mid-answer) lives
      // only in the server's working copy: pick it up from there.
      try {
        const data = await askApi.conversation(id);
        if (idRef.current !== id) return;
        if (local.length === 0) setThread(data.messages.map((m) => (m.role === "user" ? m : { ...m, checks: m.checks ?? [] })));
        if (data.pending && !busyRef.current) {
          const controller = new AbortController();
          abortRef.current = controller;
          busyRef.current = true;
          setBusy(true);
          startLive(messagesRef.current, "Still working on it");
          try {
            await continueAnswer(id, controller.signal);
          } catch {
            if (controller.signal.aborted) patchLive((m) => ({ ...m, status: undefined, stopped: true }));
            else patchLive((m) => ({ ...m, status: undefined, error: { code: "failed", message: CONNECTION_LOST } }));
          } finally {
            settleLive();
            abortRef.current = null;
            busyRef.current = false;
            setBusy(false);
            persist();
          }
        }
      } catch {
        // Offline, or the server copy expired: the local copy is shown as it is.
      }
    },
    [index, meta, setConversationId, setThread, startLive, continueAnswer, patchLive, settleLive, persist],
  );

  const newChat = useCallback(() => {
    if (busyRef.current) return;
    setConversationId(null);
    setThread([]);
    setEditing(false);
  }, [setConversationId, setThread]);

  const removeConversation = useCallback(
    async (id: string) => {
      const key = storageKey.current;
      if (key) {
        setIndex(await deleteConversation(key, id));
        setChecks((prev) => {
          const next = withoutConversation(prev, id);
          if (next !== prev) saveChecklist(key, next);
          return next;
        });
      }
      if (id === idRef.current) {
        if (busyRef.current) {
          deleted.current.add(id);
          abortRef.current?.abort();
        }
        setConversationId(null);
        setThread([]);
        setEditing(false);
      }
      // The server copy may already have expired; a 404 is fine.
      void askApi.deleteConversation(id).catch(() => undefined);
    },
    [setConversationId, setThread],
  );

  const pin = useCallback(async (id: string, pinned: boolean) => {
    if (storageKey.current) setIndex(await pinConversation(storageKey.current, id, pinned));
  }, []);

  const rename = useCallback(async (id: string, title: string) => {
    if (storageKey.current) setIndex(await renameConversation(storageKey.current, id, title));
  }, []);

  /* ------------------------------ answer actions --------------------------- */

  const retry = useCallback(() => {
    const all = messagesRef.current;
    const i = lastUserIndex(all);
    if (i >= 0) void send(all[i].text, { replaceLast: true });
  }, [send]);

  const editLast = useCallback(() => {
    if (busyRef.current) return;
    const all = messagesRef.current;
    const i = lastUserIndex(all);
    if (i < 0) return;
    setInputState(all[i].text);
    setEditing(true);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setInputState("");
  }, []);

  const setFeedback = useCallback(
    (answerIndex: number, value: AnswerFeedback | undefined) => {
      const next = messagesRef.current.map((m, i) =>
        i === answerIndex && m.role === "assistant" ? { ...m, feedback: value } : m,
      );
      setThread(next);
      // While an answer is arriving, the save at its end includes this.
      if (!busyRef.current) persist(false);
    },
    [setThread, persist],
  );

  /** A proposal card moved on (approved, merged, live...): keep the stored copy in step. */
  const proposalChanged = useCallback(
    (answerIndex: number, view: ProposalView) => {
      const all = messagesRef.current;
      const m = all[answerIndex];
      if (!m || m.role !== "assistant" || !m.proposals) return;
      const proposals = m.proposals.map((p) => (p.id === view.id ? { ...view, live: undefined } : p));
      const next = all.map((x, i) => (i === answerIndex ? { ...m, proposals } : x));
      setThread(next);
      if (!busyRef.current) persist(false);
    },
    [setThread, persist],
  );

  const toggleCheck = useCallback(
    (answerIndex: number, key: string, ticked: boolean) => {
      const sk = storageKey.current;
      const id = idRef.current;
      if (!sk || !id) return;
      setChecks((prev) => {
        const next = withTick(prev, id, answerIndex, key, ticked);
        saveChecklist(sk, next);
        return next;
      });
    },
    [],
  );

  return {
    meta,
    metaError,
    refreshMeta,
    index,
    messages,
    conversationId,
    busy,
    input,
    setInput,
    editing,
    editLast,
    cancelEdit,
    model,
    setModel,
    models: meta?.models ?? FALLBACK_MODELS,
    checks,
    send,
    stop,
    retry,
    openConversation,
    newChat,
    removeConversation,
    pin,
    rename,
    setFeedback,
    proposalChanged,
    toggleCheck,
  };
}

export type AskController = ReturnType<typeof useAsk>;

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowDown, Download, FileDown, Globe, Menu, Pin, PinOff, Plug, Plus, Radar, RotateCcw } from "lucide-react";
import { Composer, type ModelInfo } from "@/components/ask/ask-composer";
import { EmptyState } from "@/components/ask/ask-empty";
import { ActionsMenu } from "@/components/ask/ask-menu";
import { AssistantMessage, preloadAnswer, UserMessage, type AskErrorView, type AssistantView } from "@/components/ask/ask-message";
import type { PrintReport } from "@/components/ask/ask-print";
import { SelectionAsk } from "@/components/ask/ask-selection";
import { isTypingTarget, ShortcutsDialog } from "@/components/ask/ask-shortcuts";
import { AskSidebar, BetaPill, type QuotaView } from "@/components/ask/ask-sidebar";
import { mainUrl } from "@/lib/ask/host";
import type { AnswerStyle } from "@/lib/ask/answer-style";
import type { Briefing } from "@/lib/ask/briefing";
import type { ProposalView } from "@/lib/ask/proposals";
import {
  clearRecentSites,
  findConversation,
  loadConversations,
  loadDraft,
  loadRecentSites,
  removeConversation as removeLocal,
  renameConversation,
  saveConversation,
  saveDraft,
  saveRecentSites,
  setPinned,
  type AnswerFeedback,
  type LocalConversation,
  type LocalMessage,
} from "@/lib/ask/local-store";
import { applySlashCommand, SLASH_COMMANDS } from "@/lib/ask/ui-commands";
import { conversationToMarkdown, downloadTextFile, exportFileName } from "@/lib/ask/ui-export";
import {
  loadChecklistState,
  saveChecklistState,
  ticksFor,
  withoutConversation,
  withTick,
  type ChecklistState,
} from "@/lib/ask/ui-checklist";
import { buildFixBoard, openFixCount, type FixItem } from "@/lib/ask/ui-fixboard";
import { hideWatch, loadAnswerStyle, loadHiddenWatch, markTourSeen, saveAnswerStyle, tourSeen } from "@/lib/ask/ui-prefs";
import { extractDomains, mergeRecentSites, monitorHref } from "@/lib/ask/ui-sites";
import { dropLastTurn, lastUserIndex, questionFor, siteFor } from "@/lib/ask/ui-thread";
import { applyTheme, preferredTheme, saveTheme } from "@/lib/ask/ui-theme";
import { track } from "@/lib/analytics";
import { readConsent } from "@/lib/consent";

// Opened on demand, so they are downloaded on demand.
const ConnectionsPanel = dynamic(() => import("@/components/ask/connections-panel").then((m) => m.ConnectionsPanel), { ssr: false });
const FixBoard = dynamic(() => import("@/components/ask/fix-board").then((m) => m.FixBoard), { ssr: false });
const PrintSheet = dynamic(() => import("@/components/ask/ask-print").then((m) => m.PrintSheet), { ssr: false });
const WelcomeTour = dynamic(() => import("@/components/ask/ask-tour").then((m) => m.WelcomeTour), { ssr: false });

/**
 * Ask Kavo: the chat. A sidebar of past conversations, the thread, and one
 * composer. Answers stream in as Kavo writes them; while it inspects a site
 * the checks it runs appear as a live timeline. Long answers arrive over
 * several requests (functions stop at 60s): the stream ends with
 * {type:"continue"} and this page asks for the rest straight away. Stop
 * (or Esc) aborts the request and keeps what was written so far.
 *
 * Everything the person keeps (conversations, pins, names, thumbs, recent
 * sites, an unsent draft, fix-list ticks, the theme, the answer style, the tour) lives in this browser only.
 */

type ChatMessage = { role: "user"; text: string } | AssistantView;

/** A one-line sidebar title from the first question. */
function titleOf(messages: ChatMessage[]): string {
  const first = messages.find((m) => m.role === "user")?.text.replace(/\s+/g, " ").trim() ?? "";
  if (!first) return "New conversation";
  return first.length <= 60 ? first : `${first.slice(0, 57).trimEnd()}...`;
}

/** What is kept on the device: text, checks and the person's thumbs, never in-progress status or errors. */
function toLocal(messages: ChatMessage[]): LocalMessage[] {
  return messages
    .filter((m) => m.role === "user" || m.text.trim() !== "" || (m.proposals?.length ?? 0) > 0)
    .map((m) =>
      m.role === "user"
        ? { role: "user", text: m.text }
        : {
            role: "assistant",
            text: m.text,
            checks: m.checks,
            ...(m.proposals?.length ? { proposals: m.proposals } : {}),
            ...(m.feedback ? { feedback: m.feedback } : {}),
            ...(m.stopped ? { stopped: true } : {}),
          },
    );
}

/** Before the plan is known (signed out, or still loading): Haiku, the others shown locked. */
const FALLBACK_MODELS: ModelInfo = {
  all: [
    { id: "claude-haiku-5-5", name: "Haiku 5.5", blurb: "Quickest answers", minPlan: "free" },
    { id: "claude-sonnet-5-5", name: "Sonnet 5.5", blurb: "Fast and sharp", minPlan: "starter" },
    { id: "claude-opus-5-5", name: "Opus 5.5", blurb: "Deepest analysis", minPlan: "pro" },
  ],
  allowed: ["claude-haiku-5-5"],
  default: "claude-haiku-5-5",
};

type StreamLine =
  | { type: "conversation"; id: string; title: string }
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "proposal"; proposal: ProposalView }
  | { type: "done" }
  | { type: "rewind"; chars: number }
  | { type: "continue"; slow?: boolean }
  | { type: "error"; code: string; message: string };

/** What one streamed response ended with. */
interface StreamEnd {
  id: string | null;
  /** The server asked to be called again for the rest. */
  more: boolean;
  /** The last round ran out of time and will be redone. */
  slow: boolean;
  /** A final "done" or "error" arrived; false means the connection dropped mid-answer. */
  settled: boolean;
  /** Characters streamed since the last status line: the unfinished step's text, redone after a drop. */
  tail: number;
}

/** Requests one answer may take; each one is a short server call. */
const MAX_CONTINUES = 14;
/** Dropped connections in a row before Kavo gives up and offers a retry. */
const MAX_DROPS = 3;

const AUDIT_COMMAND = SLASH_COMMANDS.find((c) => c.id === "audit")!;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function AskApp({ signedIn, initialQuestion }: { signedIn: boolean; initialQuestion: string | null }) {
  const [saved, setSaved] = useState<LocalConversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInputState] = useState("");
  const [busy, setBusy] = useState(false);
  const [quota, setQuota] = useState<QuotaView | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [showConnections, setShowConnections] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [models, setModels] = useState<ModelInfo>(FALLBACK_MODELS);
  const [model, setModel] = useState<string>(FALLBACK_MODELS.default);
  const [recentSites, setRecentSites] = useState<string[]>([]);
  const [editingLast, setEditingLast] = useState(false);
  const [report, setReport] = useState<PrintReport | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkState, setCheckState] = useState<ChecklistState>({});
  const [hiddenWatch, setHiddenWatch] = useState<string[]>([]);
  const [showTour, setShowTour] = useState(false);
  const [tourPending, setTourPending] = useState(false);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [style, setStyle] = useState<AnswerStyle>("balanced");
  const [night, setNight] = useState(false);
  const [showFixes, setShowFixes] = useState(false);
  const tourChecked = useRef(false);
  const modelTouched = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const autoSent = useRef(false);
  // Conversations live in this browser, under a per-person key.
  const storageKey = useRef<string | null>(null);
  // A local chat whose expired server copy is being replaced by a new one.
  const replacing = useRef<string | null>(null);
  // The request for the answer being written, so Stop can cancel it.
  const abortRef = useRef<AbortController | null>(null);
  // Follow the answer as it grows only while the reader is at the bottom.
  const stick = useRef(true);
  // Chats deleted while an answer was still arriving: never saved again.
  const deleted = useRef(new Set<string>());
  const draftRestored = useRef(false);
  const noticeTimer = useRef<number | null>(null);

  const announce = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2400);
  }, []);

  /** The composer's text, kept on this device until it is sent. */
  const setInput = useCallback((value: string) => {
    if (value) preloadAnswer();
    setInputState(value);
    if (storageKey.current) saveDraft(storageKey.current, value);
  }, []);

  const focusComposer = useCallback(() => {
    const el = textarea.current;
    if (!el) return;
    el.focus();
    window.requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
  }, []);

  const showLocal = useCallback(() => {
    if (!storageKey.current) return;
    setSaved(loadConversations(storageKey.current));
    setRecentSites(loadRecentSites(storageKey.current));
  }, []);

  /** Tick or untick one item of a fix list, kept on this device. */
  const toggleCheck = useCallback(
    (answerIndex: number, key: string, ticked: boolean) => {
      const sk = storageKey.current;
      if (!sk || !conversationId) return;
      const next = withTick(checkState, conversationId, answerIndex, key, ticked);
      setCheckState(next);
      saveChecklistState(sk, next);
    },
    [checkState, conversationId],
  );

  /** The same tick, from the fix board: it names the conversation it belongs to. */
  const toggleFix = useCallback((item: FixItem, ticked: boolean) => {
    const sk = storageKey.current;
    if (!sk) return;
    setCheckState((prev) => {
      const next = withTick(prev, item.conversationId, item.answerIndex, item.key, ticked);
      saveChecklistState(sk, next);
      return next;
    });
  }, []);
  const fixes = useMemo(() => buildFixBoard(saved, checkState), [saved, checkState]);
  const openFixes = openFixCount(fixes);

  const toggleTheme = useCallback(() => {
    setNight((prev) => {
      saveTheme(prev ? "day" : "night");
      return !prev;
    });
  }, []);

  const pickStyle = useCallback((next: AnswerStyle) => {
    setStyle(next);
    saveAnswerStyle(next);
  }, []);

  /** Save the conversation on this device. `touch` moves it to the top as just used. */
  const persist = useCallback(
    (id: string | null, all: ChatMessage[], touch = true) => {
      const key = storageKey.current;
      if (!key || !id || all.length === 0 || deleted.current.has(id)) return;
      const existing = touch ? null : findConversation(key, id);
      saveConversation(
        key,
        { id, title: titleOf(all), model, updatedAt: existing?.updatedAt ?? Date.now(), messages: toLocal(all) },
        replacing.current,
      );
      replacing.current = null;
      showLocal();
    },
    [model, showLocal],
  );

  const refreshSidebar = useCallback(async () => {
    if (!signedIn) return;
    try {
      const res = await fetch("/api/ask/conversations", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        storageKey: string;
        quota: QuotaView["quota"];
        questionsLeft: number;
        plan: string;
        models: ModelInfo;
      };
      storageKey.current = data.storageKey;
      showLocal();
      setCheckState(loadChecklistState(data.storageKey));
      setHiddenWatch(loadHiddenWatch(data.storageKey));
      // First visit on this device: a short tour, once the first screen has settled.
      if (!tourChecked.current) {
        tourChecked.current = true;
        if (!initialQuestion && !new URLSearchParams(window.location.search).get("c") && !tourSeen()) setTourPending(true);
      }
      if (!draftRestored.current) {
        draftRestored.current = true;
        const draft = initialQuestion ? "" : loadDraft(data.storageKey);
        if (draft) setInputState((prev) => prev || draft);
      }
      setQuota({ quota: data.quota, left: data.questionsLeft, plan: data.plan });
      setModels(data.models);
      // The plan's default, until the person picks one themselves.
      if (!modelTouched.current) setModel(data.models.default);
    } catch {
      // offline: the sidebar just stays as it was
    }
  }, [signedIn, showLocal, initialQuestion]);

  // Follow the answer as it grows, unless the reader scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current && messages.length > 0) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    stick.current = near;
    setAtBottom(near);
  }, []);

  const scrollToLatest = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, []);

  const patchLast = useCallback((fn: (m: AssistantView) => AssistantView) => {
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.role !== "assistant") return prev;
      return [...prev.slice(0, -1), fn(last)];
    });
  }, []);

  /** Read one streamed response: the conversation id, and how it ended. */
  const readStream = useCallback(
    async (res: Response): Promise<StreamEnd> => {
      let id: string | null = null;
      let more = false;
      let slow = false;
      let settled = false;
      let tail = 0;
      const reader = res.body?.getReader();
      if (!reader) return { id, more, slow, settled, tail };
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const raw = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!raw) continue;
          let line: StreamLine;
          try {
            line = JSON.parse(raw) as StreamLine;
          } catch {
            continue;
          }
          switch (line.type) {
            case "conversation":
              id = line.id;
              setConversationId((prev) => {
                // A restored chat gets a new server id: the old local entry is replaced.
                if (prev && prev !== line.id) replacing.current = prev;
                return line.id;
              });
              window.history.replaceState(null, "", `${window.location.pathname}?c=${encodeURIComponent(line.id)}`);
              break;
            case "status":
              tail = 0;
              patchLast((m) => {
                const checks =
                  /^(Auditing|Reading|Following|Looking up|Checking|Searching)/.test(line.text) && !m.checks.includes(line.text)
                    ? [...m.checks, line.text]
                    : m.checks;
                return { ...m, status: line.text, checks };
              });
              break;
            case "text":
              tail += line.text.length;
              patchLast((m) => ({ ...m, text: m.text + line.text }));
              break;
            case "proposal":
              patchLast((m) => ({ ...m, proposals: [...(m.proposals ?? []), line.proposal] }));
              break;
            case "rewind": {
              tail = 0;
              // The round was cut short and will be written again: drop its text.
              const chars = Math.max(0, line.chars);
              patchLast((m) => ({ ...m, text: m.text.slice(0, Math.max(0, m.text.length - chars)) }));
              break;
            }
            case "continue":
              more = true;
              slow = Boolean(line.slow);
              break;
            case "done":
              settled = true;
              patchLast((m) => ({ ...m, status: undefined }));
              break;
            case "error":
              settled = true;
              patchLast((m) => ({ ...m, status: undefined, error: { code: line.code, message: line.message } }));
              break;
          }
        }
      }
      return { id, more, slow, settled, tail };
    },
    [patchLast],
  );

  /**
   * Keep asking for the rest of a long answer until it is complete, the
   * person stops it, or it clearly cannot finish. Picks up after a dropped
   * connection too (the server keeps every finished step), so an answer is
   * never left hanging on "Writing the answer".
   */
  /** After a dropped connection, remove the unfinished step's text: the server redoes that step. */
  const trimTail = useCallback(
    (chars: number) => {
      if (chars > 0) patchLast((m) => ({ ...m, text: m.text.slice(0, Math.max(0, m.text.length - chars)) }));
    },
    [patchLast],
  );

  const continueAnswer = useCallback(
    async (id: string, signal: AbortSignal, from?: Pick<StreamEnd, "slow" | "settled">) => {
      let slowRun = from?.slow ? 1 : 0;
      let drops = from && !from.settled && !from.slow ? 1 : 0;
      const giveUp = (message: string) =>
        patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message } }));
      for (let i = 0; i < MAX_CONTINUES; i++) {
        if (signal.aborted) return;
        if (drops > 0) {
          patchLast((m) => ({ ...m, status: "Reconnecting" }));
          await new Promise((r) => setTimeout(r, 1_200 * drops));
          if (signal.aborted) return;
        }
        let end: StreamEnd;
        try {
          const res = await fetch("/api/ask/continue", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ conversationId: id, ...(slowRun > 0 ? { slow: slowRun } : {}) }),
            signal,
          });
          if (!res.ok) {
            let message = "Kavo lost the thread. Please ask again.";
            try {
              const body = (await res.json()) as { error?: string };
              if (body.error) message = body.error;
            } catch {
              // keep the generic message
            }
            giveUp(message);
            return;
          }
          end = await readStream(res);
        } catch (err) {
          if (signal.aborted) throw err;
          end = { id, more: false, slow: false, settled: false, tail: 0 };
        }
        if (end.settled) return;
        if (end.more) {
          drops = 0;
          slowRun = end.slow ? slowRun + 1 : 0;
          continue;
        }
        // Neither finished nor asked for more: the connection dropped.
        trimTail(end.tail);
        drops += 1;
        if (drops > MAX_DROPS) {
          giveUp("Kavo lost the connection. Your progress is saved, so try again.");
          return;
        }
      }
      giveUp("This answer took too many steps. Try asking about one page or one fix at a time.");
    },
    [patchLast, readStream, trimTail],
  );

  /** Remember the sites named in a question, for "Audit again". */
  const rememberSites = useCallback((question: string) => {
    const key = storageKey.current;
    const found = extractDomains(question);
    if (!key || found.length === 0) return;
    const next = mergeRecentSites(loadRecentSites(key), found);
    saveRecentSites(key, next);
    setRecentSites(next);
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const send = useCallback(
    async (question: string, opts?: { replaceLast?: boolean; fresh?: boolean }) => {
      const q = question.trim();
      if (!q || busy) return;
      if (!signedIn) {
        track("ask_kavo_signup_prompt", { from: "composer" });
        window.location.assign(mainUrl(`/signup?next=${encodeURIComponent(`/ask?q=${encodeURIComponent(q)}`)}`));
        return;
      }
      // Retry, or a sent edit: the last question and its answer make way for the new one.
      const replacing = !opts?.fresh && (opts?.replaceLast ?? editingLast);
      const threadId = opts?.fresh ? null : conversationId;
      const base = opts?.fresh ? [] : replacing ? dropLastTurn(messages) : messages;
      if (opts?.fresh) setConversationId(null);
      preloadAnswer();
      const controller = new AbortController();
      abortRef.current = controller;
      stick.current = true;
      setBusy(true);
      setInput("");
      setEditingLast(false);
      setMessages([...base, { role: "user", text: q }, { role: "assistant", text: "", checks: [], status: "Thinking" }]);
      rememberSites(q);
      track("ask_kavo_question", { first: threadId ? 0 : 1 });
      try {
        const res = await fetch("/api/ask/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            question: q,
            ...(models.allowed.includes(model) ? { model } : {}),
            ...(style !== "balanced" ? { style } : {}),
            ...(threadId
              ? {
                  conversationId: threadId,
                  ...(replacing ? { replaceLastTurn: true } : {}),
                  // Used only if the server's 24-hour copy has expired.
                  history: toLocal(base).map((m) => ({ role: m.role, text: m.text.slice(0, 20_000) })),
                }
              : {}),
          }),
        });
        if (!res.ok) {
          let err: AskErrorView = { code: "failed", message: "Something went wrong. Please try again." };
          try {
            const body = (await res.json()) as { error?: string; code?: string };
            if (body.error) err = { code: body.code ?? "failed", message: body.error };
          } catch {
            // keep the generic message
          }
          if (err.code === "signin") window.location.assign(mainUrl(`/login?next=${encodeURIComponent("/ask")}`));
          patchLast((m) => ({ ...m, status: undefined, error: err }));
          return;
        }
        const end = await readStream(res);
        const cid = end.id ?? threadId;
        if (!end.settled) {
          if (!end.more) trimTail(end.tail);
          if (cid) await continueAnswer(cid, controller.signal, end);
          else patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message: "Connection lost. Please try again." } }));
        }
      } catch {
        if (controller.signal.aborted) patchLast((m) => ({ ...m, status: undefined, stopped: true }));
        else patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message: "Connection lost. Please try again." } }));
      } finally {
        abortRef.current = null;
        setBusy(false);
        // Working in another tab? Say so in this one's title until they are back.
        if (document.hidden && !controller.signal.aborted) {
          const title = document.title;
          document.title = "Answer ready · Ask Kavo";
          document.addEventListener("visibilitychange", () => (document.title = title), { once: true });
        }
        // Read the settled messages and the final id, then save them on this device.
        setConversationId((currentId) => {
          setMessages((all) => {
            persist(currentId, all);
            return all;
          });
          return currentId;
        });
        void refreshSidebar();
      }
    },
    [
      busy,
      signedIn,
      editingLast,
      conversationId,
      messages,
      readStream,
      continueAnswer,
      trimTail,
      patchLast,
      refreshSidebar,
      model,
      models,
      style,
      persist,
      setInput,
      rememberSites,
    ],
  );

  const openConversation = useCallback(
    async (id: string) => {
      if (busy) return;
      setDrawer(false);
      setEditingLast(false);
      stick.current = true;
      setAtBottom(true);
      const local = storageKey.current ? findConversation(storageKey.current, id) : null;
      setConversationId(id);
      setMessages(local ? local.messages.map((m) => (m.role === "user" ? m : { ...m })) : []);
      if (local?.model && models.allowed.includes(local.model)) setModel(local.model);
      window.history.replaceState(null, "", `${window.location.pathname}?c=${encodeURIComponent(id)}`);
      // An answer still being written (the tab was closed mid-answer) lives
      // only in the server's working copy: pick it up from there.
      try {
        const res = await fetch(`/api/ask/conversations/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { messages: ChatMessage[]; pending: boolean };
        if (!local) setMessages(data.messages);
        if (data.pending) {
          const controller = new AbortController();
          abortRef.current = controller;
          setBusy(true);
          setMessages((prev) => [...prev, { role: "assistant", text: "", checks: [], status: "Still working on it" }]);
          try {
            await continueAnswer(id, controller.signal);
          } catch {
            if (controller.signal.aborted) patchLast((m) => ({ ...m, status: undefined, stopped: true }));
            else patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message: "Connection lost. Please try again." } }));
          } finally {
            abortRef.current = null;
            setBusy(false);
            setMessages((all) => {
              persist(id, all);
              return all;
            });
          }
        }
      } catch {
        // offline: the local copy is shown as it is
      }
    },
    [busy, continueAnswer, models, persist, patchLast],
  );

  const newChat = useCallback(() => {
    if (busy) return;
    setConversationId(null);
    setMessages([]);
    setDrawer(false);
    setEditingLast(false);
    stick.current = true;
    setAtBottom(true);
    window.history.replaceState(null, "", window.location.pathname);
    textarea.current?.focus();
  }, [busy]);

  const removeConversation = useCallback(
    async (id: string) => {
      if (storageKey.current) {
        removeLocal(storageKey.current, id);
        const sk = storageKey.current;
        setCheckState((prev) => {
          const next = withoutConversation(prev, id);
          if (next !== prev) saveChecklistState(sk, next);
          return next;
        });
      }
      if (id === conversationId) {
        if (busy) {
          deleted.current.add(id);
          stop();
        }
        setConversationId(null);
        setMessages([]);
        setEditingLast(false);
        window.history.replaceState(null, "", window.location.pathname);
      }
      showLocal();
      announce("Conversation deleted.");
      // The server copy may already have expired; a 404 is fine.
      await fetch(`/api/ask/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
    },
    [busy, conversationId, showLocal, stop, announce],
  );

  const pinConversation = useCallback(
    (id: string, pinned: boolean) => {
      if (!storageKey.current) return;
      setPinned(storageKey.current, id, pinned);
      showLocal();
      announce(pinned ? "Pinned to the top." : "Unpinned.");
    },
    [showLocal, announce],
  );

  const renameSaved = useCallback(
    (id: string, title: string) => {
      if (!storageKey.current) return;
      renameConversation(storageKey.current, id, title);
      showLocal();
    },
    [showLocal],
  );

  const exportConversation = useCallback(
    (id: string) => {
      const local = storageKey.current ? findConversation(storageKey.current, id) : null;
      const current =
        id === conversationId && messages.length > 0
          ? { title: local?.title ?? titleOf(messages), updatedAt: Date.now(), messages: toLocal(messages) }
          : null;
      const conversation = current ?? local;
      if (!conversation) return;
      const ok = downloadTextFile(exportFileName(conversation.title, conversation.updatedAt), conversationToMarkdown(conversation));
      announce(ok ? "Exported as Markdown." : "Your browser blocked the download.");
    },
    [conversationId, messages, announce],
  );

  const retry = useCallback(() => {
    const i = lastUserIndex(messages);
    if (i >= 0) void send(messages[i].text, { replaceLast: true });
  }, [messages, send]);

  const editLast = useCallback(() => {
    if (busy) return;
    const i = lastUserIndex(messages);
    if (i < 0) return;
    setInput(messages[i].text);
    setEditingLast(true);
    focusComposer();
  }, [busy, messages, setInput, focusComposer]);

  const cancelEdit = useCallback(() => {
    setEditingLast(false);
    setInput("");
  }, [setInput]);

  const setFeedback = useCallback(
    (index: number, value: AnswerFeedback | undefined) => {
      const apply = (list: ChatMessage[]) =>
        list.map((m, i) => (i === index && m.role === "assistant" ? { ...m, feedback: value } : m));
      setMessages(apply);
      // While an answer is arriving, the save at its end includes this.
      if (!busy) persist(conversationId, apply(messages), false);
      if (value) announce(value === "up" ? "Thanks for the feedback." : "Thanks. Noted on this device.");
    },
    [busy, conversationId, messages, persist, announce],
  );

  const openReport = useCallback(
    (index: number) => {
      const m = messages[index];
      if (!m || m.role !== "assistant" || !m.text) return;
      setReport({ question: questionFor(messages, index), answer: m.text, checks: m.checks, site: siteFor(messages, index) });
    },
    [messages],
  );
  const closeReport = useCallback(() => setReport(null), []);

  const onModel = useCallback((m: string) => {
    modelTouched.current = true;
    setModel(m);
  }, []);

  const endTour = useCallback(() => {
    markTourSeen();
    setShowTour(false);
  }, []);

  const hideWatchSite = useCallback(
    (site: string) => {
      if (storageKey.current) setHiddenWatch(hideWatch(storageKey.current, site));
      else setHiddenWatch((prev) => [site, ...prev]);
      announce("Okay, Kavo won't suggest that again.");
    },
    [announce],
  );

  const clearSites = useCallback(() => {
    if (storageKey.current) clearRecentSites(storageKey.current);
    setRecentSites([]);
  }, []);

  // First load: the sidebar, a conversation from ?c=, or a question carried through sign-up (?q=).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const c = params.get("c");
      // The sidebar (and the storage key) first, so a ?c= chat opens from this device.
      if (c) void refreshSidebar().then(() => openConversation(c));
      else if (initialQuestion && signedIn && !autoSent.current) {
        autoSent.current = true;
        void send(initialQuestion);
      } else if (initialQuestion) setInputState(initialQuestion);
      if (!c) void refreshSidebar();
    }, 0);
    return () => window.clearTimeout(timer);
    // Runs once on mount by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // This device's look and answer style; the look belongs to this page only.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const theme = preferredTheme();
      applyTheme(theme);
      setNight(theme === "night");
      setStyle(loadAnswerStyle());
    }, 0);
    return () => {
      window.clearTimeout(timer);
      applyTheme(null);
    };
  }, []);

  // How their sites are doing, for the first screen. Not needed when a chat is opened directly.
  const wantsBriefing = signedIn && messages.length === 0 && briefing === null;
  const briefingAsked = useRef(false);
  useEffect(() => {
    if (!wantsBriefing || briefingAsked.current || initialQuestion || new URLSearchParams(window.location.search).get("c")) return;
    briefingAsked.current = true;
    void fetch("/api/ask/briefing")
      .then((res) => (res.ok ? (res.json() as Promise<Briefing>) : null))
      .then((data) => data && setBriefing(data))
      .catch(() => undefined);
  }, [wantsBriefing, initialQuestion]);

  // The welcome tour waits for the first screen to settle and for the cookie banner to be answered,
  // so the two never stack on top of each other.
  useEffect(() => {
    if (!tourPending) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > 120) window.clearInterval(timer);
      // The banner shows a moment after load when consent is still open; give it that moment.
      if (document.querySelector(".cookie-banner") || (readConsent() === null && tries < 4)) return;
      window.clearInterval(timer);
      setTourPending(false);
      setShowTour(true);
    }, 900);
    return () => window.clearInterval(timer);
  }, [tourPending]);

  // Keyboard: Cmd/Ctrl+K new chat, "/" to the composer, Esc stops, F fixes, N night, "?" lists shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || showConnections || showShortcuts || showFixes || report) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        newChat();
        return;
      }
      if (e.key === "Escape" && busy) {
        e.preventDefault();
        stop();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "/") {
        e.preventDefault();
        focusComposer();
      } else if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts(true);
      } else if (e.key.toLowerCase() === "f" && signedIn) {
        e.preventDefault();
        setShowFixes(true);
      } else if (e.key.toLowerCase() === "n") {
        toggleTheme();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, newChat, stop, focusComposer, showConnections, showShortcuts, showFixes, report, signedIn, toggleTheme]);

  const empty = messages.length === 0;
  const lastUser = lastUserIndex(messages);
  const current = conversationId ? saved.find((c) => c.id === conversationId) : undefined;
  const threadTitle = current?.title ?? titleOf(messages);
  // Filled into playbooks: the last site asked about, else the monitored one that needs it most.
  const site = recentSites[0] ?? briefing?.sites[0]?.host ?? null;
  // The site this conversation is about: offered for monitoring under the latest answer.
  const threadSite = empty ? null : siteFor(messages, messages.length);
  const watchSite = signedIn && threadSite && !hiddenWatch.includes(threadSite) ? threadSite : null;
  const convTicks = conversationId ? ticksFor(checkState, conversationId) : {};
  let lastAnswer = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "assistant" && m.text && !m.status) {
      lastAnswer = i;
      break;
    }
  }

  const composer = (big: boolean) => (
    <Composer
      value={input}
      onChange={setInput}
      onSend={() => void send(input)}
      onStop={stop}
      onEditLast={empty ? undefined : editLast}
      onCancelEdit={cancelEdit}
      editing={editingLast}
      busy={busy}
      big={big}
      textareaRef={textarea}
      models={models}
      model={model}
      onModel={onModel}
      style={style}
      onStyle={pickStyle}
      site={site}
      placeholder={big ? "Paste your website, e.g. yourstore.com, or ask anything..." : "Ask a follow-up, or paste another page..."}
    />
  );

  return (
    <div className="ask-app flex h-svh bg-kv-bg text-kv-ink">
      {showConnections ? <ConnectionsPanel onClose={() => setShowConnections(false)} /> : null}
      {showShortcuts ? <ShortcutsDialog onClose={() => setShowShortcuts(false)} /> : null}
      {showFixes ? (
        <FixBoard
          board={fixes}
          busy={busy}
          onToggle={toggleFix}
          onOpen={(id) => {
            setShowFixes(false);
            void openConversation(id);
          }}
          onAsk={(q) => {
            setShowFixes(false);
            setDrawer(false);
            void send(q, { fresh: true });
          }}
          onPrompt={(q) => {
            setShowFixes(false);
            setDrawer(false);
            setInput(q);
            focusComposer();
          }}
          onClose={() => setShowFixes(false)}
        />
      ) : null}
      {!empty && !busy ? (
        <SelectionAsk
          onPick={(q) => {
            setInput(q);
            focusComposer();
          }}
        />
      ) : null}
      {report ? <PrintSheet report={report} onDone={closeReport} /> : null}
      {showTour && empty && !showConnections && !showShortcuts && !showFixes ? <WelcomeTour onDone={endTour} /> : null}

      <AskSidebar
        open={drawer}
        onClose={() => setDrawer(false)}
        signedIn={signedIn}
        conversations={saved}
        activeId={conversationId}
        onOpen={(id) => void openConversation(id)}
        onNew={newChat}
        onPin={pinConversation}
        onRename={renameSaved}
        onDelete={(id) => void removeConversation(id)}
        onExport={exportConversation}
        onConnections={() => setShowConnections(true)}
        onShortcuts={() => setShowShortcuts(true)}
        onFixes={() => setShowFixes(true)}
        openFixes={openFixes}
        night={night}
        onTheme={toggleTheme}
        quota={quota}
      />

      {/* Thread */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header
          className={`${empty ? "md:hidden" : ""} sticky top-0 z-20 flex min-h-[56px] items-center gap-1.5 border-b border-kv-ink/10 bg-kv-bg/95 px-3 py-2 md:px-5`}
        >
          <button type="button" onClick={() => setDrawer(true)} className="rounded-md p-1.5 md:hidden" aria-label="Conversations">
            <Menu className="size-5" aria-hidden />
          </button>
          {empty ? (
            <span className="flex items-center gap-1.5 font-semibold">
              Ask Kavo <BetaPill />
            </span>
          ) : (
            <div className="min-w-0">
              <h1 className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold leading-5">
                {current?.pinned ? <Pin className="size-3.5 shrink-0" aria-label="Pinned" /> : null}
                <span className="truncate">{threadTitle}</span>
              </h1>
              {threadSite ? (
                <p className="flex min-w-0 items-center gap-1 text-[11.5px] leading-4 text-kv-mut">
                  <Globe className="size-3 shrink-0" aria-hidden />
                  <span className="truncate">{threadSite}</span>
                  {busy ? <span className="shrink-0 text-kv-faint">· Kavo is working</span> : null}
                </p>
              ) : null}
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {signedIn ? (
              <button
                type="button"
                onClick={() => setShowConnections(true)}
                data-tour="connections-header"
                className="rounded-md p-1.5 text-kv-body hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink md:hidden"
                aria-label="Connections"
              >
                <Plug className="size-[18px]" aria-hidden />
              </button>
            ) : null}
            {!empty && current ? (
              <ActionsMenu
                label="Conversation options"
                actions={[
                  {
                    label: current.pinned ? "Unpin" : "Pin to top",
                    icon: current.pinned ? PinOff : Pin,
                    onSelect: () => pinConversation(current.id, !current.pinned),
                  },
                  ...(lastAnswer >= 0
                    ? [{ label: "Report of latest answer", icon: FileDown, onSelect: () => openReport(lastAnswer) }]
                    : []),
                  { label: "Export as Markdown", icon: Download, onSelect: () => exportConversation(current.id) },
                  ...(threadSite
                    ? [{ label: `Monitor ${threadSite}`, icon: Radar, onSelect: () => window.location.assign(mainUrl(monitorHref(threadSite))) }]
                    : []),
                ]}
              />
            ) : null}
            <button
              type="button"
              onClick={newChat}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-md p-1.5 text-[13px] font-semibold hover:bg-kv-ink/5 disabled:opacity-40 md:px-2.5"
              aria-label="New conversation"
            >
              <Plus className="size-5 md:size-4" aria-hidden />
              <span className="hidden md:inline">New</span>
            </button>
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-lenis-prevent>
            {empty ? (
              <EmptyState
                composer={composer(true)}
                recentSites={recentSites}
                signedIn={signedIn}
                briefing={briefing}
                fixes={fixes}
                onFixes={() => setShowFixes(true)}
                onPrompt={(prompt) => {
                  setInput(prompt);
                  focusComposer();
                }}
                onPlaybook={(playbook) => {
                  track("ask_kavo_playbook", { id: playbook.id });
                  setInput(applySlashCommand(playbook, site));
                  focusComposer();
                }}
                onSite={(s) => {
                  setInput(applySlashCommand(AUDIT_COMMAND, s));
                  focusComposer();
                }}
                onClearSites={clearSites}
                onConnections={() => setShowConnections(true)}
              />
            ) : (
              <div className="mx-auto max-w-3xl px-4 pb-8 pt-4 sm:px-5 sm:pt-6">
                {messages.map((m, i) =>
                  m.role === "user" ? (
                    <UserMessage key={i} text={m.text} onEdit={i === lastUser && !busy ? editLast : undefined} />
                  ) : (
                    <AssistantMessage
                      key={i}
                      message={m}
                      isLast={i === messages.length - 1}
                      thinking={busy && i === messages.length - 1}
                      streaming={busy && i === messages.length - 1 && Boolean(m.text) && !m.error}
                      onAsk={(q) => void send(q)}
                      onRetry={!busy && lastUser >= 0 && i === messages.length - 1 ? retry : undefined}
                      onFeedback={(v) => setFeedback(i, v)}
                      onReport={() => openReport(i)}
                      checklist={
                        conversationId
                          ? { ticks: convTicks[i], onToggle: (key, ticked) => toggleCheck(i, key, ticked) }
                          : undefined
                      }
                      watchSite={i === messages.length - 1 ? watchSite : null}
                      onHideWatch={watchSite ? () => hideWatchSite(watchSite) : undefined}
                    />
                  ),
                )}
              </div>
            )}
          </div>
          {!empty && !atBottom ? (
            <button
              type="button"
              onClick={scrollToLatest}
              className="ask-pop absolute bottom-3 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-kv-ink bg-kv-card px-3.5 py-1.5 text-[12.5px] font-semibold shadow-[2px_2px_0_var(--kv-shadow)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
            >
              <ArrowDown className="size-3.5" aria-hidden />
              {busy ? "Kavo is writing" : "Jump to latest"}
            </button>
          ) : null}
        </div>

        {!empty ? (
          <div className="border-t border-kv-ink/10 bg-kv-bg px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-4">
            <div className="mx-auto max-w-3xl">
              {!busy && !input && !editingLast && recentSites.length > 0 ? (
                <div className="ask-chips mb-2 flex items-center gap-1.5 overflow-x-auto pb-0.5" data-lenis-prevent>
                  <span className="shrink-0 text-[11.5px] text-kv-faint">Audit again:</span>
                  {recentSites.slice(0, 4).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setInput(`Audit ${s} again and tell me what changed since the last check.`);
                        focusComposer();
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-kv-ink/15 bg-kv-card px-2.5 py-1 text-[12px] font-medium text-kv-body transition hover:border-kv-ink hover:text-kv-ink"
                    >
                      <RotateCcw className="size-3" aria-hidden /> {s}
                    </button>
                  ))}
                </div>
              ) : null}
              {composer(false)}
              <p className="mt-2 text-center text-[11.5px] text-kv-faint">
                Kavo can make mistakes. Check important changes before you apply them.
              </p>
            </div>
          </div>
        ) : null}
      </main>

      <p className="sr-only" role="status" aria-live="polite">
        {notice ?? ""}
      </p>
      {notice ? (
        <div
          aria-hidden
          className="ask-pop pointer-events-none fixed left-1/2 top-3 z-[70] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-kv-solid px-4 py-2 text-[13px] font-medium text-white shadow-[2px_2px_0_#FFD400]"
        >
          {notice}
        </div>
      ) : null}
    </div>
  );
}

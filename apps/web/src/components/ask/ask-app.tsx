"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Download, FileDown, Menu, PanelLeft, Pin, PinOff, Radar, SquarePen } from "lucide-react";
import { Composer, type ModelInfo } from "@/components/ask/ask-composer";
import { EmptyState } from "@/components/ask/ask-empty";
import { ActionsMenu } from "@/components/ask/ask-menu";
import { AssistantMessage, preloadAnswer, UserMessage, type AskErrorView, type AssistantView } from "@/components/ask/ask-message";
import { PlanButton, PlanColumn, PlanSheet } from "@/components/ask/plan-panel";
import type { PrintReport } from "@/components/ask/ask-print";
import { SelectionAsk } from "@/components/ask/ask-selection";
import { isTypingTarget, ShortcutsDialog } from "@/components/ask/ask-shortcuts";
import { AskSidebar, type QuotaView } from "@/components/ask/ask-sidebar";
import { ReviewCard } from "@/components/reviews/review-card";
import { mainUrl } from "@/lib/ask/host";
import type { AnswerStyle } from "@/lib/ask/answer-style";
import type { Briefing } from "@/lib/ask/briefing";
import { allowedModels, ASK_MODELS, currentModelId, defaultModelFor } from "@/lib/ask/limits";
import { latestImages, MAX_IMAGES, textWithImageNames, type ImageRef, type SentImage } from "@/lib/ask/images";
import { forgetImages, imageFilesFrom, keepImages, loadImages, prepareImage, pruneImages } from "@/lib/ask/ui-images";
import type { ProposalView } from "@/lib/ask/proposals";
import {
  findConversation,
  loadConversations,
  loadDraft,
  loadPickedSite,
  loadRecentSites,
  namedImages,
  savePickedSite,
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
import { applySlashCommand, SLASH_COMMANDS, type SlashCommand } from "@/lib/ask/ui-commands";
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
import { planFrom, startStep } from "@/lib/ask/ui-plan";
import { hideWatch, loadAnswerStyle, loadHiddenWatch, loadPlanHidden, loadSidebarHidden, markTourSeen, saveAnswerStyle, savePlanHidden, saveSidebarHidden, tourSeen } from "@/lib/ask/ui-prefs";
import { extractDomains, mergeRecentSites, monitorHref } from "@/lib/ask/ui-sites";
import { shownSite } from "@/lib/ask/chosen-site";
import { SitePicker, type AskSite } from "@/components/ask/site-picker";
import { dropLastTurn, lastUserIndex, questionFor, siteFor } from "@/lib/ask/ui-thread";
import { applyTheme, preferredTheme, saveTheme } from "@/lib/ask/ui-theme";
import { track } from "@/lib/analytics";
import { reportClientError } from "@/lib/client-error";
import { readConsent } from "@/lib/consent";

// Opened on demand, so they are downloaded on demand.
const ConnectionsPanel = dynamic(() => import("@/components/ask/connections-panel").then((m) => m.ConnectionsPanel), { ssr: false });
const FixBoard = dynamic(() => import("@/components/ask/fix-board").then((m) => m.FixBoard), { ssr: false });
const SeoEngineer = dynamic(() => import("@/components/ask/seo-engineer").then((m) => m.SeoEngineer), { ssr: false });
const KeywordBoard = dynamic(() => import("@/components/ask/keyword-board").then((m) => m.KeywordBoard), { ssr: false });
const PrintSheet = dynamic(() => import("@/components/ask/ask-print").then((m) => m.PrintSheet), { ssr: false });
const WelcomeTour = dynamic(() => import("@/components/ask/ask-tour").then((m) => m.WelcomeTour), { ssr: false });

/**
 * Ask Kavo: the chat. A sidebar of past conversations, the thread, and one
 * composer. Answers stream in as Kavo writes them; while it inspects a site
 * the checks it runs appear as a live timeline. Long answers arrive over
 * several requests (requests stop at 30s): the stream ends with
 * {type:"continue"} and this page asks for the rest straight away. Stop
 * (or Esc) aborts the request and keeps what was written so far.
 *
 * Everything the person keeps (conversations, pins, names, thumbs, recent
 * sites, an unsent draft, fix-list ticks, the theme, the answer style, the tour,
 * attached pictures) lives in this browser only. Pictures travel with each
 * request that needs them and are never stored on the server.
 */

type ChatMessage = { role: "user"; text: string; images?: ImageRef[] } | AssistantView;

/** Sent for a picture with no words. */
const PICTURE_QUESTION = "What does this picture show, and is anything wrong?";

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
        ? { role: "user", text: m.text, ...(m.images?.length ? { images: m.images } : {}) }
        : {
            role: "assistant",
            text: m.text,
            checks: m.checks,
            ...(m.proposals?.length ? { proposals: m.proposals } : {}),
            ...(m.feedback ? { feedback: m.feedback } : {}),
            ...(m.stopped ? { stopped: true } : {}),
            ...(m.credits ? { credits: Math.round(m.credits * 100) / 100 } : {}),
          },
    );
}

/** Before the plan is known (signed out, or still loading): Kavo Swift, the others shown locked. */
const FALLBACK_MODELS: ModelInfo = { all: [...ASK_MODELS], allowed: allowedModels("free"), default: defaultModelFor("free") };

type StreamLine =
  | { type: "conversation"; id: string; title: string }
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "note"; text: string }
  | { type: "proposal"; proposal: ProposalView }
  | { type: "usage"; credits: number }
  | { type: "done" }
  | { type: "rewind"; chars: number }
  | { type: "continue"; slow?: boolean }
  | { type: "ping" }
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
const MAX_CONTINUES = 24;
/** Dropped connections in a row before Kavo gives up and offers a retry. */
const MAX_DROPS = 5;

/** Wait before reconnecting: longer each time, and until the device is back online (a minute at most). */
async function beforeReconnect(drops: number, signal: AbortSignal): Promise<void> {
  await new Promise((r) => setTimeout(r, Math.min(1_200 * drops * drops, 12_000)));
  if (navigator.onLine || signal.aborted) return;
  await new Promise<void>((resolve) => {
    const settle = () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", settle);
      signal.removeEventListener("abort", settle);
      resolve();
    };
    const timer = window.setTimeout(settle, 60_000);
    window.addEventListener("online", settle);
    signal.addEventListener("abort", settle);
  });
}

const AUDIT_COMMAND = SLASH_COMMANDS.find((c) => c.id === "audit")!;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const headerBtn =
  "inline-flex size-9 items-center justify-center rounded-lg text-kv-mut transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink";

export function AskApp({ signedIn, initialQuestion }: { signedIn: boolean; initialQuestion: string | null }) {
  const [saved, setSaved] = useState<LocalConversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInputState] = useState("");
  const [busy, setBusy] = useState(false);
  const [quota, setQuota] = useState<QuotaView | null>(null);
  const [drawer, setDrawer] = useState(false);
  // Open, and with a service already unfolded when it is named.
  const [showConnections, setShowConnections] = useState<boolean | "search-console">(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [models, setModels] = useState<ModelInfo>(FALLBACK_MODELS);
  const [model, setModel] = useState<string>(FALLBACK_MODELS.default);
  const [recentSites, setRecentSites] = useState<string[]>([]);
  // The workspace's websites (null while loading), and the one picked under the box.
  const [sites, setSites] = useState<AskSite[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const target = useRef<{ host: string | null; sites: AskSite[] | null }>({ host: null, sites: null });
  const [editingLast, setEditingLast] = useState(false);
  const [report, setReport] = useState<PrintReport | null>(null);
  // The answer the review question sits under, once the server says to ask.
  const [reviewAt, setReviewAt] = useState<{ chat: string; answer: number } | null>(null);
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
  // The SEO Engineer, and the site it opens on.
  const [seo, setSeo] = useState<{ websiteId: string | null } | null>(null);
  // The keyword board, and the site it opens on.
  const [keywords, setKeywords] = useState<{ websiteId: string | null; problem: boolean } | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  // The plan beside the chat: minimised or not on wide screens, and over the chat on smaller ones.
  const [planHidden, setPlanHidden] = useState(false);
  const [planSheet, setPlanSheet] = useState(false);
  const hasPlan = useRef(false);
  // Written while Kavo was still answering: goes out when it is done.
  const [queued, setQueued] = useState<{ text: string; images: SentImage[] } | null>(null);
  // Pictures waiting in the box.
  const [attached, setAttached] = useState<SentImage[]>([]);
  const [preparing, setPreparing] = useState(0);
  const [pictureError, setPictureError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const pruned = useRef(false);
  const tourChecked = useRef(false);
  const modelTouched = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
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

  /** Pictures are kept per person, like the conversations. */
  const findImages = useCallback((refs: readonly ImageRef[]) => loadImages(storageKey.current ?? "", refs), []);

  const addPictures = useCallback(
    async (files: File[]) => {
      setPictureError(null);
      const room = MAX_IMAGES - attached.length;
      if (files.length > room) setPictureError(`Up to ${MAX_IMAGES} pictures in one question.`);
      const chosen = files.slice(0, Math.max(0, room));
      if (chosen.length === 0) return;
      setPreparing((n) => n + 1);
      try {
        for (const file of chosen) {
          const image = await prepareImage(file);
          setAttached((prev) => [...prev, image].slice(0, MAX_IMAGES));
        }
      } catch (err) {
        setPictureError(err instanceof Error ? err.message : "That picture couldn't be added.");
      } finally {
        setPreparing((n) => n - 1);
      }
    },
    [attached.length],
  );

  // A picture can be dropped anywhere on the page.
  useEffect(() => {
    if (!signedIn) return;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      const files = imageFilesFrom(e.dataTransfer);
      if (files.length > 0) void addPictures(files);
      else setPictureError("Kavo can read pictures: PNG, JPG or WebP.");
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [signedIn, addPictures]);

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

  const toggleSidebar = useCallback(() => {
    setCollapsed((prev) => {
      saveSidebarHidden(!prev);
      return !prev;
    });
  }, []);

  /** Wide screens fold the plan away and back; smaller ones open it over the chat. */
  const togglePlan = useCallback(() => {
    if (!hasPlan.current) return;
    if (!window.matchMedia("(min-width: 1280px)").matches) {
      setPlanSheet((prev) => !prev);
      return;
    }
    setPlanHidden((prev) => {
      savePlanHidden(!prev);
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
        { id, title: titleOf(all), model, updatedAt: existing?.updatedAt ?? Date.now(), messages: toLocal(all), ...(picked ? { site: picked } : {}) },
        replacing.current,
      );
      replacing.current = null;
      showLocal();
    },
    [model, picked, showLocal],
  );

  const refreshSidebar = useCallback(async () => {
    if (!signedIn) return;
    try {
      const res = await fetch("/api/ask/conversations", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        storageKey: string;
        credits: QuotaView["credits"];
        plan: string;
        models: ModelInfo;
      };
      storageKey.current = data.storageKey;
      showLocal();
      if (!pruned.current) {
        pruned.current = true;
        void pruneImages(data.storageKey, namedImages(loadConversations(data.storageKey)));
      }
      setCheckState(loadChecklistState(data.storageKey));
      setHiddenWatch(loadHiddenWatch(data.storageKey));
      // First visit on this device: a short tour, once the first screen has settled.
      if (!tourChecked.current) {
        tourChecked.current = true;
        if (!initialQuestion && !new URLSearchParams(window.location.search).get("c") && !tourSeen()) setTourPending(true);
      }
      if (!draftRestored.current) {
        draftRestored.current = true;
        // A conversation being opened brings its own.
        if (!new URLSearchParams(window.location.search).get("c")) setPicked(loadPickedSite(data.storageKey));
        const draft = initialQuestion ? "" : loadDraft(data.storageKey);
        if (draft) setInputState((prev) => prev || draft);
      }
      setQuota({ credits: data.credits, plan: data.plan });
      setModels(data.models);
      // The plan's default, until the person picks one themselves.
      if (!modelTouched.current) setModel(data.models.default);
    } catch {
      // offline: the sidebar just stays as it was
    }
  }, [signedIn, showLocal, initialQuestion]);

  const hasThread = messages.length > 0;
  // Follow the answer as it grows, gliding rather than jumping line by line.
  // Any scroll up by the reader lets go; coming back to the end picks it up.
  useEffect(() => {
    const el = scroller.current;
    const content = thread.current;
    if (!hasThread || !el || !content) return;
    let frame = 0;
    let top = el.scrollTop;
    let height = el.scrollHeight;
    const glide = () => {
      frame = 0;
      if (!stick.current) return;
      const left = el.scrollHeight - el.clientHeight - el.scrollTop;
      if (left < 1) return;
      const step = left > el.clientHeight || prefersReducedMotion() ? left : Math.max(1, left * 0.22);
      el.scrollTop += step;
      top = el.scrollTop;
      frame = window.requestAnimationFrame(glide);
    };
    const follow = () => {
      if (!frame) frame = window.requestAnimationFrame(glide);
    };
    const onScroll = () => {
      const left = el.scrollHeight - el.scrollTop - el.clientHeight;
      // Content getting shorter also moves the view up; that is not the reader.
      if (el.scrollTop < top - 1 && el.scrollHeight >= height) stick.current = false;
      else if (left < 24) stick.current = true;
      top = el.scrollTop;
      height = el.scrollHeight;
      setAtBottom(stick.current || left < 120);
    };
    const grown = new ResizeObserver(follow);
    grown.observe(content);
    grown.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    follow();
    return () => {
      window.cancelAnimationFrame(frame);
      grown.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, [hasThread, conversationId]);

  const scrollToLatest = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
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
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (err) {
          // Stopped by the person. Anything else is a broken connection: report
          // how far it got, so the answer is picked up from there.
          if (err instanceof DOMException && err.name === "AbortError") throw err;
          break;
        }
        const { value, done } = chunk;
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
                  /^(Auditing|Reading|Following|Looking up|Checking|Searching|Adding|Starting)/.test(line.text) && !m.checks.includes(line.text)
                    ? [...m.checks, line.text]
                    : m.checks;
                return { ...m, status: line.text, checks };
              });
              break;
            case "text":
              tail += line.text.length;
              patchLast((m) => ({ ...m, text: m.text + line.text, ...(line.text.trim() ? { note: undefined } : {}) }));
              break;
            case "note":
              patchLast((m) => ({ ...m, note: line.text }));
              break;
            case "proposal":
              patchLast((m) => ({ ...m, proposals: [...(m.proposals ?? []), line.proposal] }));
              break;
            case "usage":
              patchLast((m) => ({ ...m, credits: (m.credits ?? 0) + line.credits }));
              setQuota((q) => q && { ...q, credits: { ...q.credits, left: Math.max(0, q.credits.left - line.credits) } });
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
    async (id: string, signal: AbortSignal, refs: readonly ImageRef[], from?: Pick<StreamEnd, "slow" | "settled">) => {
      const images = await findImages(refs);
      let slowRun = from?.slow ? 1 : 0;
      let drops = from && !from.settled && !from.slow ? 1 : 0;
      const giveUp = (message: string) =>
        patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message } }));
      for (let i = 0; i < MAX_CONTINUES; i++) {
        if (signal.aborted) return;
        if (drops > 0) {
          patchLast((m) => ({ ...m, status: "Reconnecting" }));
          await beforeReconnect(drops, signal);
          if (signal.aborted) return;
        }
        let end: StreamEnd;
        try {
          const res = await fetch("/api/ask/continue", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ conversationId: id, ...(slowRun > 0 ? { slow: slowRun } : {}), ...(drops > 0 ? { drops } : {}), ...(images.length > 0 ? { images } : {}) }),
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
          reportClientError("kavo", new Error("The connection dropped too many times in one answer"));
          giveUp("The connection dropped. Everything Kavo checked is saved, so it can carry on from there.");
          return;
        }
      }
      reportClientError("kavo", new Error("The answer took too many steps"));
      giveUp("This answer took too many steps. Try asking about one page or one fix at a time.");
    },
    [patchLast, readStream, trimTail, findImages],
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

  const refreshSites = useCallback(async () => {
    if (!signedIn) return;
    try {
      const res = await fetch("/api/ask/sites", { cache: "no-store" });
      if (res.ok) setSites(((await res.json()) as { sites: AskSite[] }).sites);
    } catch {
      // offline: the picker keeps what it has
    }
  }, [signedIn]);

  const pickSite = useCallback((host: string) => {
    setPicked(host);
    if (storageKey.current) savePickedSite(storageKey.current, host);
  }, []);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const send = useCallback(
    async (question: string, opts?: { replaceLast?: boolean; fresh?: boolean; images?: SentImage[] }) => {
      const images = opts?.images ?? [];
      const q = question.trim() || (images.length > 0 ? PICTURE_QUESTION : "");
      if (!q) return;
      if (busy) {
        setQueued({ text: q, images });
        setInput("");
        setAttached([]);
        return;
      }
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
      // Only what was sent leaves the box: a suggestion tapped meanwhile does not take the pictures with it.
      if (images.length > 0) setAttached([]);
      setPictureError(null);
      setEditingLast(false);
      const refs = images.map(({ id, name }) => ({ id, name }));
      const asked: ChatMessage = { role: "user", text: q, ...(refs.length > 0 ? { images: refs } : {}) };
      const carried = latestImages([...base, asked]);
      setMessages([...base, asked, { role: "assistant", text: "", checks: [], status: "Thinking" }]);
      rememberSites(q);
      // A website named in the question is what it is about; otherwise it is the one under the box.
      const named = extractDomains(q);
      const about = named.length === 0 ? target.current.sites?.find((s) => s.host === target.current.host) : undefined;
      if (named.length > 0) setPicked((now) => (now && !named.includes(now) ? null : now));
      track("ask_kavo_question", { first: threadId ? 0 : 1 });
      if (refs.length > 0) track("ask_kavo_picture", { count: refs.length });
      try {
        await keepImages(storageKey.current ?? "", images);
        const sending = await findImages(carried);
        const res = await fetch("/api/ask/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            question: q,
            ...(models.allowed.includes(model) ? { model } : {}),
            ...(style !== "balanced" ? { style } : {}),
            ...(about ? { websiteId: about.id } : {}),
            ...(sending.length > 0 ? { images: sending, attached: refs.map((r) => r.id) } : {}),
            ...(threadId
              ? {
                  conversationId: threadId,
                  ...(replacing ? { replaceLastTurn: true } : {}),
                  // Used only if the server's 24-hour copy has expired.
                  history: toLocal(base).map((m) => ({
                    role: m.role,
                    text: (m.role === "user" ? textWithImageNames(m.text, m.images) : m.text).slice(0, 20_000),
                  })),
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
          if (cid) await continueAnswer(cid, controller.signal, carried, end);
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
        // A stopped answer is booked a moment after the connection closes.
        if (controller.signal.aborted) window.setTimeout(() => void refreshSidebar(), 3_000);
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
      findImages,
    ],
  );

  // The answer is complete: send what was written meanwhile. After a stop or an
  // error it goes back into the box instead, so nothing is sent unseen.
  const lastMessage = messages[messages.length - 1];
  const endedWell = lastMessage?.role === "assistant" && !lastMessage.stopped && !lastMessage.error;
  useEffect(() => {
    if (busy || !queued) return;
    const timer = window.setTimeout(() => {
      setQueued(null);
      if (endedWell) void send(queued.text, { images: queued.images });
      else {
        setInput(input ? `${queued.text}\n${input}` : queued.text);
        setAttached((prev) => [...queued.images, ...prev].slice(0, MAX_IMAGES));
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [busy, queued, endedWell, send, setInput, input]);

  const openConversation = useCallback(
    async (id: string) => {
      if (busy) return;
      setDrawer(false);
      setEditingLast(false);
      stick.current = true;
      setAtBottom(true);
      const local = storageKey.current ? findConversation(storageKey.current, id) : null;
      // Back to the website that conversation is about.
      setPicked(local?.site ?? null);
      setConversationId(id);
      setMessages(local ? local.messages.map((m) => (m.role === "user" ? m : { ...m })) : []);
      const kept = local?.model ? currentModelId(local.model) : null;
      if (kept && models.allowed.includes(kept)) setModel(kept);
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
            await continueAnswer(id, controller.signal, latestImages(data.messages));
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
    if (storageKey.current) setPicked(loadPickedSite(storageKey.current));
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
        const gone = findConversation(storageKey.current, id);
        if (gone) void forgetImages(storageKey.current, [...namedImages([gone])]);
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

  /** A question's pictures, as far as they are still on this device. */
  const picturesOf = useCallback(
    (index: number) => {
      const m = messages[index];
      return m?.role === "user" && m.images?.length ? findImages(m.images) : Promise.resolve([]);
    },
    [messages, findImages],
  );

  const retry = useCallback(() => {
    const i = lastUserIndex(messages);
    if (i >= 0) void picturesOf(i).then((images) => send(messages[i].text, { replaceLast: true, images }));
  }, [messages, send, picturesOf]);

  /** Pick up an answer that failed part way: the finished checks are kept and it is not a new question. */
  const carryOn = useCallback(async () => {
    if (busy || !conversationId) return;
    const controller = new AbortController();
    abortRef.current = controller;
    stick.current = true;
    setBusy(true);
    patchLast((m) => ({ ...m, error: undefined, status: "Picking up where Kavo stopped" }));
    try {
      await continueAnswer(conversationId, controller.signal, latestImages(messages));
    } catch {
      if (controller.signal.aborted) patchLast((m) => ({ ...m, status: undefined, stopped: true }));
      else patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message: "Connection lost. Please try again." } }));
    } finally {
      abortRef.current = null;
      setBusy(false);
      setMessages((all) => {
        persist(conversationId, all);
        return all;
      });
    }
  }, [busy, conversationId, messages, continueAnswer, patchLast, persist]);

  const editLast = useCallback(() => {
    if (busy) return;
    const i = lastUserIndex(messages);
    if (i < 0) return;
    setInput(messages[i].text);
    setEditingLast(true);
    void picturesOf(i).then(setAttached);
    focusComposer();
  }, [busy, messages, setInput, focusComposer, picturesOf]);

  const cancelEdit = useCallback(() => {
    setEditingLast(false);
    setInput("");
    setAttached([]);
  }, [setInput]);

  const setFeedback = useCallback(
    (index: number, value: AnswerFeedback | undefined) => {
      const apply = (list: ChatMessage[]) =>
        list.map((m, i) => (i === index && m.role === "assistant" ? { ...m, feedback: value } : m));
      setMessages(apply);
      // While an answer is arriving, the save at its end includes this.
      if (!busy) persist(conversationId, apply(messages), false);
      if (conversationId) {
        // Only which answer and which way, never its text. Best effort: it
        // is already kept on this device.
        void fetch("/api/ask/feedback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ conversationId, answer: index, value: value ?? null, canReview: true }),
        })
          .then(async (res) => {
            const saved = (await res.json()) as { askReview?: boolean };
            if (saved.askReview) setReviewAt({ chat: conversationId, answer: index });
          })
          .catch(() => undefined);
      }
      if (value) announce(value === "up" ? "Thanks for the feedback." : "Thanks. That helps us improve Kavo.");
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
  const closeKeywords = useCallback(() => {
    setKeywords(null);
    void refreshSites();
  }, [refreshSites]);
  const closeSeo = useCallback(() => setSeo(null), []);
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

  // First load: the sidebar, a conversation from ?c=, or a question carried through sign-up (?q=).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const c = params.get("c");
      // Back from connecting Search Console: open the keyword board on that site.
      const kw = params.get("keywords");
      if (kw && signedIn) {
        setKeywords({ websiteId: kw === "1" ? null : kw, problem: params.has("gsc") });
        params.delete("keywords");
        params.delete("gsc");
        const rest = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
      }
      // A link to the SEO Engineer, for one site (?seo=<id>) or the latest (?seo=1).
      const seoSite = params.get("seo");
      if (seoSite && signedIn) {
        setSeo({ websiteId: seoSite === "1" ? null : seoSite });
        params.delete("seo");
        const rest = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
      }
      // The sidebar (and the storage key) first, so a ?c= chat opens from this device.
      if (c) void refreshSidebar().then(() => openConversation(c));
      else if (initialQuestion && signedIn && !autoSent.current) {
        autoSent.current = true;
        void send(initialQuestion);
      } else if (initialQuestion) setInputState(initialQuestion);
      if (!c) void refreshSidebar();
      void refreshSites();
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
      setCollapsed(loadSidebarHidden());
      setPlanHidden(loadPlanHidden());
    }, 0);
    return () => {
      window.clearTimeout(timer);
      applyTheme(null);
    };
  }, []);

  /** `fresh` skips the minute-long browser copy: something on it was just changed. */
  const loadBriefing = useCallback(
    (fresh = false) =>
      fetch("/api/ask/briefing", fresh ? { cache: "reload" } : undefined)
        .then((res) => (res.ok ? (res.json() as Promise<Briefing>) : null))
        .then((data) => data && setBriefing(data))
        .then(() => undefined, () => undefined),
    [],
  );

  // How their sites are doing, for the first screen. Not needed when a chat is opened directly.
  const wantsBriefing = signedIn && messages.length === 0 && briefing === null;
  const briefingAsked = useRef(false);
  useEffect(() => {
    if (!wantsBriefing || briefingAsked.current || initialQuestion || new URLSearchParams(window.location.search).get("c")) return;
    briefingAsked.current = true;
    void loadBriefing();
  }, [wantsBriefing, initialQuestion, loadBriefing]);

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

  // Keyboard: Cmd/Ctrl+K new chat, "/" to the composer, Esc stops, S SEO Engineer, G keywords, F fixes, P plan, N night, B sidebar, "?" lists shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || showConnections || showShortcuts || showFixes || keywords || seo || report) return;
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
      } else if (e.key.toLowerCase() === "s" && signedIn) {
        e.preventDefault();
        setSeo({ websiteId: null });
      } else if (e.key.toLowerCase() === "g" && signedIn) {
        e.preventDefault();
        setKeywords({ websiteId: null, problem: false });
      } else if (e.key.toLowerCase() === "p") {
        togglePlan();
      } else if (e.key.toLowerCase() === "n") {
        toggleTheme();
      } else if (e.key.toLowerCase() === "b") {
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, newChat, stop, focusComposer, showConnections, showShortcuts, showFixes, keywords, seo, report, signedIn, toggleTheme, toggleSidebar, togglePlan]);

  const empty = messages.length === 0;
  const lastUser = lastUserIndex(messages);
  const current = conversationId ? saved.find((c) => c.id === conversationId) : undefined;
  const threadTitle = current?.title ?? titleOf(messages);
  // The site this conversation is about: offered for monitoring under the latest answer.
  const threadSite = empty ? null : siteFor(messages, messages.length);
  // Named under the box, filled into playbooks, and what a question that names no site is about.
  const site = shownSite({
    picked,
    thread: threadSite,
    recent: recentSites,
    monitored: sites?.map((s) => s.host) ?? null,
    fallback: briefing?.sites[0]?.host,
  });
  useEffect(() => {
    target.current = { host: site, sites };
  });
  const watchSite = signedIn && threadSite && !hiddenWatch.includes(threadSite) ? threadSite : null;
  const convTicks = conversationId ? ticksFor(checkState, conversationId) : {};
  const plan = empty ? null : planFrom(messages, convTicks);
  useEffect(() => {
    hasPlan.current = plan !== null;
  });
  const planProps = plan
    ? {
        plan,
        site: siteFor(messages, plan.answerIndex),
        busy,
        onToggle: (item: { key: string }, done: boolean) => toggleCheck(plan.answerIndex, item.key, done),
        onAsk: (q: string) => {
          setPlanSheet(false);
          void send(q);
        },
        onShow: () => {
          setPlanSheet(false);
          stick.current = false;
          thread.current
            ?.querySelector(`[data-answer="${plan.answerIndex}"]`)
            ?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
        },
      }
    : null;
  let lastAnswer = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "assistant" && m.text && !m.status) {
      lastAnswer = i;
      break;
    }
  }

  /** Search Console details need Search Console: without it, open the place to connect it. */
  const onCommand = (command: SlashCommand) => {
    if (command.id !== "console" || !signedIn) return false;
    const state = sites?.find((s) => s.host === site)?.search;
    if (!state || state === "ready" || state === "syncing") return false;
    setShowConnections("search-console");
    return true;
  };

  const composer = (big: boolean) => (
    <Composer
      value={input}
      onChange={setInput}
      onSend={() => void send(input, { images: attached })}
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
      sitePicker={signedIn ? <SitePicker sites={sites} shown={site} onPick={pickSite} onOpen={() => void refreshSites()} /> : undefined}
      onCommand={onCommand}
      recentSites={recentSites}
      onAuditAgain={(s) => {
        setInput(
          big ? applySlashCommand(AUDIT_COMMAND, s) : `Audit ${s} again and tell me what changed since the last check.`,
        );
        focusComposer();
      }}
      onConnections={signedIn ? () => setShowConnections(true) : undefined}
      queued={queued?.text ?? null}
      onCancelQueued={() => setQueued(null)}
      onLatest={!big && !atBottom ? scrollToLatest : undefined}
      pictures={
        signedIn
          ? {
              images: attached,
              preparing: preparing > 0,
              dragging,
              error: pictureError,
              onAdd: (files) => void addPictures(files),
              onRemove: (id) => {
                setPictureError(null);
                setAttached((prev) => prev.filter((i) => i.id !== id));
              },
            }
          : undefined
      }
      placeholder={big ? "Paste your website, or ask anything" : "Ask a follow-up"}
    />
  );

  return (
    <div className="ask-app flex h-svh bg-kv-bg text-kv-ink">
      {showConnections ? (
        <ConnectionsPanel
          open={showConnections === "search-console" ? showConnections : null}
          site={site}
          onProperty={(websiteId) => {
            setShowConnections(false);
            setKeywords({ websiteId, problem: false });
          }}
          onClose={() => setShowConnections(false)}
        />
      ) : null}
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
      {seo ? (
        <SeoEngineer
          websiteId={seo.websiteId}
          busy={busy}
          onAsk={(q) => {
            setSeo(null);
            setDrawer(false);
            track("ask_kavo_seo_fix", {});
            void send(q, { fresh: true });
          }}
          onKeywords={(websiteId) => {
            setSeo(null);
            setKeywords({ websiteId, problem: false });
          }}
          onClose={closeSeo}
        />
      ) : null}
      {keywords ? (
        <KeywordBoard
          websiteId={keywords.websiteId}
          problem={keywords.problem}
          busy={busy}
          onAsk={(q) => {
            setKeywords(null);
            setDrawer(false);
            track("ask_kavo_keyword", {});
            void send(q, { fresh: true });
          }}
          onClose={closeKeywords}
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
      {showTour && empty && !showConnections && !showShortcuts && !showFixes && !keywords && !seo ? <WelcomeTour onDone={endTour} /> : null}

      <AskSidebar
        open={drawer}
        collapsed={collapsed}
        onCollapse={toggleSidebar}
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
        onSeo={() => setSeo({ websiteId: null })}
        onKeywords={() => setKeywords({ websiteId: null, problem: false })}
        onFixes={() => setShowFixes(true)}
        openFixes={openFixes}
        night={night}
        onTheme={toggleTheme}
        quota={quota}
      />

      {/* Thread */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className={`${empty && !collapsed ? "md:hidden" : ""} z-20 flex h-14 shrink-0 items-center gap-1 px-2.5 md:px-3`}>
          <button type="button" onClick={() => setDrawer(true)} className={`${headerBtn} md:hidden`} aria-label="Conversations">
            <Menu className="size-5" aria-hidden />
          </button>
          {collapsed ? (
            <button type="button" onClick={toggleSidebar} className={`${headerBtn} hidden md:inline-flex`} aria-label="Show the sidebar" title="Show the sidebar (B)">
              <PanelLeft className="size-[18px]" aria-hidden />
            </button>
          ) : null}
          {empty ? (
            <span className="font-semibold md:hidden">Ask Kavo</span>
          ) : (
            <h1 className="flex min-w-0 items-center gap-1.5 px-1.5 font-sans text-[14px] font-medium leading-5">
              {current?.pinned ? <Pin className="size-3.5 shrink-0" aria-label="Pinned" /> : null}
              <span className="truncate">{threadTitle}</span>
            </h1>
          )}
          {!empty && current ? (
            <ActionsMenu
              label="Conversation options"
              align="left"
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
          <span className="flex-1" />
          {plan ? <PlanButton plan={plan} expanded={planSheet} onClick={togglePlan} className={planHidden ? "inline-flex" : "inline-flex xl:hidden"} /> : null}
          {!empty || collapsed ? (
            <button
              type="button"
              onClick={newChat}
              disabled={busy}
              className={`${headerBtn} disabled:opacity-40 ${collapsed ? "" : "md:hidden"}`}
              aria-label="New conversation"
              title="New conversation"
            >
              <SquarePen className="size-[18px]" aria-hidden />
            </button>
          ) : null}
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={scroller} className="ask-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-lenis-prevent>
            {empty ? (
              <EmptyState
                composer={composer(true)}
                signedIn={signedIn}
                briefing={briefing}
                fixes={fixes}
                start={startStep(briefing, openFixes)}
                onStart={(question) => void send(question)}
                onFixes={() => setShowFixes(true)}
                onSeo={(websiteId) => setSeo({ websiteId })}
                onRefresh={() => loadBriefing(true)}
                onKeywords={(websiteId) => setKeywords({ websiteId, problem: false })}
                onPrompt={(prompt) => {
                  setInput(prompt);
                  focusComposer();
                }}
                onPlaybook={(playbook) => {
                  track("ask_kavo_playbook", { id: playbook.id });
                  if (onCommand(playbook)) return;
                  setInput(applySlashCommand(playbook, site));
                  focusComposer();
                }}
                onSite={(s) => {
                  setInput(applySlashCommand(AUDIT_COMMAND, s));
                  focusComposer();
                }}
              />
            ) : (
              <div ref={thread} className="mx-auto max-w-[720px] px-4 pb-14 pt-4 sm:px-6 sm:pt-6">
                {messages.map((m, i) =>
                  m.role === "user" ? (
                    <UserMessage key={i} text={m.text} images={m.images} loadImages={findImages} onEdit={i === lastUser && !busy ? editLast : undefined} />
                  ) : (
                    <div key={i} data-answer={i} className="scroll-mt-4">
                    <AssistantMessage
                      message={m}
                      docked={!planHidden && plan?.answerIndex === i}
                      isLast={i === messages.length - 1}
                      thinking={busy && i === messages.length - 1}
                      onAsk={(q) => void send(q)}
                      onRetry={!busy && lastUser >= 0 && i === messages.length - 1 ? retry : undefined}
                      onCarryOn={!busy && conversationId && i === messages.length - 1 ? () => void carryOn() : undefined}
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
                    {reviewAt?.answer === i && reviewAt.chat === conversationId ? (
                      <ReviewCard
                        source="ask"
                        monthly={quota?.credits.kind === "monthly"}
                        className="mt-4"
                        onClosed={() => setReviewAt(null)}
                        onSent={(given) =>
                          setQuota((q) => q && { ...q, credits: { ...q.credits, left: q.credits.left + given, total: q.credits.total + given } })
                        }
                      />
                    ) : null}
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
          {/* The thread fades out above the composer instead of being cut off. */}
          {!empty ? <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 mr-3 h-12 bg-gradient-to-t from-kv-bg to-transparent" /> : null}
        </div>

        {!empty ? (
          <div className="pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <div className="mx-auto max-w-[720px] px-3 sm:px-6">{composer(false)}</div>
          </div>
        ) : null}
      </main>
      {planProps && !planHidden ? <PlanColumn {...planProps} onClose={togglePlan} /> : null}
      {planProps && planSheet ? <PlanSheet {...planProps} onClose={() => setPlanSheet(false)} /> : null}

      <p className="sr-only" role="status" aria-live="polite">
        {notice ?? ""}
      </p>
      {notice ? (
        <div
          aria-hidden
          className="ask-pop pointer-events-none fixed left-1/2 top-3 z-[70] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-kv-solid px-4 py-2 text-[13px] font-medium text-white shadow-[var(--kv-lift)]"
        >
          {notice}
        </div>
      ) : null}
    </div>
  );
}

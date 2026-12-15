"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  Check,
  Globe,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  X,
} from "lucide-react";
import { AskMarkdown } from "@/components/ask/ask-markdown";
import { track } from "@/lib/analytics";

/**
 * Ask Kavo: the chat. A sidebar of past conversations, the thread, and one
 * composer. Answers stream in as Kavo writes them; while it inspects a site
 * the checks it runs appear above the answer. Long answers arrive over
 * several requests (functions stop at 60s): the stream ends with
 * {type:"continue"} and this page asks for the rest straight away.
 */

type ChatMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; checks: string[]; status?: string; error?: AskErrorView | null };

interface AskErrorView {
  code: string;
  message: string;
}

interface ConversationItem {
  id: string;
  title: string;
  siteUrl: string | null;
  updatedAt: string;
}

interface Quota {
  kind: "lifetime" | "daily";
  questions: number;
}

type StreamLine =
  | { type: "conversation"; id: string; title: string }
  | { type: "status"; text: string }
  | { type: "text"; text: string }
  | { type: "done" }
  | { type: "continue" }
  | { type: "error"; code: string; message: string };

const SUGGESTIONS = [
  { icon: Search, label: "Audit my homepage", prompt: "Audit my homepage and tell me what to fix first: " },
  { icon: TrendingDown, label: "Why did my traffic drop?", prompt: "My website traffic dropped. What changed and what should I check? My site is " },
  { icon: ShieldCheck, label: "Is Google blocked?", prompt: "Can Google crawl and index my site? Check robots.txt, noindex and canonicals on " },
  { icon: Sparkles, label: "Check my tracking", prompt: "Are my analytics and tag manager tags installed correctly on " },
];

export function AskApp({ signedIn, initialQuestion }: { signedIn: boolean; initialQuestion: string | null }) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [quota, setQuota] = useState<{ quota: Quota; left: number; plan: string } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const autoSent = useRef(false);
  const router = useRouter();

  const refreshSidebar = useCallback(async () => {
    if (!signedIn) return;
    try {
      const res = await fetch("/api/ask/conversations", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        conversations: ConversationItem[];
        quota: Quota;
        questionsLeft: number;
        plan: string;
      };
      setConversations(data.conversations);
      setQuota({ quota: data.quota, left: data.questionsLeft, plan: data.plan });
    } catch {
      // offline: the sidebar just stays as it was
    }
  }, [signedIn]);

  // Follow the answer as it grows, unless the reader scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const patchLast = useCallback(
    (fn: (m: Extract<ChatMessage, { role: "assistant" }>) => Extract<ChatMessage, { role: "assistant" }>) => {
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (!last || last.role !== "assistant") return prev;
        return [...prev.slice(0, -1), fn(last)];
      });
    },
    [],
  );

  /** Read one streamed response. Returns the conversation id and whether more is coming. */
  const readStream = useCallback(
    async (res: Response): Promise<{ id: string | null; more: boolean }> => {
      let id: string | null = null;
      let more = false;
      const reader = res.body?.getReader();
      if (!reader) return { id, more };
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
              setConversationId(line.id);
              window.history.replaceState(null, "", `/ask?c=${encodeURIComponent(line.id)}`);
              break;
            case "status":
              patchLast((m) => {
                const checks =
                  /^(Auditing|Reading|Following|Looking up)/.test(line.text) && !m.checks.includes(line.text)
                    ? [...m.checks, line.text]
                    : m.checks;
                return { ...m, status: line.text, checks };
              });
              break;
            case "text":
              patchLast((m) => ({ ...m, text: m.text + line.text }));
              break;
            case "continue":
              more = true;
              break;
            case "done":
              patchLast((m) => ({ ...m, status: undefined }));
              break;
            case "error":
              patchLast((m) => ({ ...m, status: undefined, error: { code: line.code, message: line.message } }));
              break;
          }
        }
      }
      return { id, more };
    },
    [patchLast],
  );

  /** Keep asking for the rest of a long answer until it is complete. */
  const continueAnswer = useCallback(
    async (id: string) => {
      for (let i = 0; i < 6; i++) {
        const res = await fetch("/api/ask/continue", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ conversationId: id }),
        });
        if (!res.ok) {
          patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message: "Kavo lost the thread. Ask again." } }));
          return;
        }
        const { more } = await readStream(res);
        if (!more) return;
      }
    },
    [patchLast, readStream],
  );

  const send = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q || busy) return;
      if (!signedIn) {
        track("ask_kavo_signup_prompt", { from: "composer" });
        router.push(`/signup?next=${encodeURIComponent(`/ask?q=${encodeURIComponent(q)}`)}`);
        return;
      }
      setBusy(true);
      setInput("");
      setMessages((prev) => [...prev, { role: "user", text: q }, { role: "assistant", text: "", checks: [], status: "Thinking" }]);
      track("ask_kavo_question", { first: conversationId ? 0 : 1 });
      try {
        const res = await fetch("/api/ask/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: q, ...(conversationId ? { conversationId } : {}) }),
        });
        if (!res.ok) {
          let err: AskErrorView = { code: "failed", message: "Something went wrong. Please try again." };
          try {
            const body = (await res.json()) as { error?: string; code?: string };
            if (body.error) err = { code: body.code ?? "failed", message: body.error };
          } catch {
            // keep the generic message
          }
          if (err.code === "signin") router.push(`/login?next=${encodeURIComponent("/ask")}`);
          patchLast((m) => ({ ...m, status: undefined, error: err }));
          return;
        }
        const { id, more } = await readStream(res);
        if (more && (id ?? conversationId)) await continueAnswer((id ?? conversationId)!);
      } catch {
        patchLast((m) => ({ ...m, status: undefined, error: { code: "failed", message: "Connection lost. Please try again." } }));
      } finally {
        setBusy(false);
        void refreshSidebar();
      }
    },
    [busy, signedIn, conversationId, readStream, continueAnswer, patchLast, refreshSidebar, router],
  );

  const openConversation = useCallback(
    async (id: string) => {
      setDrawer(false);
      try {
        const res = await fetch(`/api/ask/conversations/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { messages: ChatMessage[]; pending: boolean };
        setConversationId(id);
        setMessages(data.messages);
        window.history.replaceState(null, "", `/ask?c=${encodeURIComponent(id)}`);
        if (data.pending) {
          setBusy(true);
          setMessages((prev) => [...prev, { role: "assistant", text: "", checks: [], status: "Still working on it" }]);
          try {
            await continueAnswer(id);
          } finally {
            setBusy(false);
          }
        }
      } catch {
        // stays on the current view
      }
    },
    [continueAnswer],
  );

  const newChat = useCallback(() => {
    if (busy) return;
    setConversationId(null);
    setMessages([]);
    setDrawer(false);
    window.history.replaceState(null, "", "/ask");
    textarea.current?.focus();
  }, [busy]);

  const removeConversation = useCallback(
    async (id: string) => {
      if (!window.confirm("Delete this conversation?")) return;
      await fetch(`/api/ask/conversations/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (id === conversationId) newChat();
      void refreshSidebar();
    },
    [conversationId, newChat, refreshSidebar],
  );

  // First load: the sidebar, a conversation from ?c=, or a question carried through sign-up (?q=).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshSidebar();
      const params = new URLSearchParams(window.location.search);
      const c = params.get("c");
      if (c) void openConversation(c);
      else if (initialQuestion && signedIn && !autoSent.current) {
        autoSent.current = true;
        void send(initialQuestion);
      } else if (initialQuestion) setInput(initialQuestion);
    }, 0);
    return () => window.clearTimeout(timer);
    // Runs once on mount by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const empty = messages.length === 0;

  return (
    <div className="flex h-svh bg-[#FBFAF3] text-[#151515]">
      {/* Sidebar */}
      <aside
        className={`${drawer ? "fixed inset-0 z-40 flex" : "hidden"} w-full flex-col border-r border-[#151515]/10 bg-[#F3F1E6] md:static md:flex md:w-[280px] md:shrink-0`}
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" prefetch={false}>
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-[#151515] text-[#FFD400]">
              <Sparkles className="size-4" aria-hidden />
            </span>
            Ask Kavo
          </Link>
          <button type="button" className="rounded-md p-1.5 md:hidden" onClick={() => setDrawer(false)} aria-label="Close">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="px-3 pt-2">
          <button
            type="button"
            onClick={newChat}
            className="flex w-full items-center gap-2 rounded-xl border border-[#151515] bg-white px-3 py-2.5 text-[14px] font-semibold shadow-[2px_2px_0_#151515] transition hover:-translate-y-px"
          >
            <Plus className="size-4" aria-hidden /> New conversation
          </button>
        </div>
        <nav className="mt-4 min-h-0 flex-1 overflow-y-auto px-2" aria-label="Conversations">
          {signedIn && conversations.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-[#6B6B60]">Your conversations will appear here.</p>
          ) : null}
          {!signedIn ? (
            <div className="mx-1 rounded-xl border border-[#151515]/10 bg-white p-4 text-[13px] leading-5 text-[#6B6B60]">
              <p className="font-semibold text-[#151515]">Your first audit is free.</p>
              <p className="mt-1">Sign up to ask Kavo about your site and keep your conversations.</p>
              <div className="mt-3 flex gap-2">
                <Link
                  href="/signup?next=%2Fask"
                  prefetch={false}
                  rel="nofollow"
                  className="rounded-lg bg-[#151515] px-3 py-1.5 font-semibold text-[#FFD400]"
                >
                  Start free
                </Link>
                <Link href="/login?next=%2Fask" prefetch={false} rel="nofollow" className="rounded-lg px-3 py-1.5 font-semibold text-[#151515]">
                  Log in
                </Link>
              </div>
            </div>
          ) : null}
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center rounded-lg ${c.id === conversationId ? "bg-white shadow-sm" : "hover:bg-white/60"}`}
            >
              <button
                type="button"
                onClick={() => void openConversation(c.id)}
                className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-[13.5px]"
              >
                <MessageSquare className="size-3.5 shrink-0 text-[#9C9E93]" aria-hidden />
                <span className="truncate">{c.title}</span>
              </button>
              <button
                type="button"
                onClick={() => void removeConversation(c.id)}
                className="mr-1 rounded p-1 text-[#9C9E93] opacity-0 transition hover:text-[#B42318] group-hover:opacity-100"
                aria-label={`Delete ${c.title}`}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </div>
          ))}
        </nav>
        <div className="border-t border-[#151515]/10 p-3 text-[12.5px] text-[#6B6B60]">
          {quota ? (
            <p className="mb-2">
              <span className="font-semibold text-[#151515]">{quota.left}</span>{" "}
              {quota.quota.kind === "daily" ? "questions left today" : "free questions left"}
            </p>
          ) : null}
          {quota && quota.plan === "free" ? (
            <Link
              href="/pricing"
              prefetch={false}
              className="mb-2 flex items-center justify-center rounded-lg bg-[#FFD400] px-3 py-2 text-[13px] font-semibold text-[#151515]"
            >
              Upgrade for more answers
            </Link>
          ) : null}
          <Link href="/dashboard" prefetch={false} className="flex items-center gap-1.5 hover:text-[#151515]">
            <LayoutDashboard className="size-3.5" aria-hidden /> MyKavo dashboard
          </Link>
        </div>
      </aside>

      {/* Thread */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-[#151515]/10 px-4 py-3 md:hidden">
          <button type="button" onClick={() => setDrawer(true)} className="rounded-md p-1.5" aria-label="Conversations">
            <Menu className="size-5" aria-hidden />
          </button>
          <span className="font-semibold">Ask Kavo</span>
          <button type="button" onClick={newChat} className="ml-auto rounded-md p-1.5" aria-label="New conversation">
            <Plus className="size-5" aria-hidden />
          </button>
        </header>

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" data-lenis-prevent>
          {empty ? (
            <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-12">
              <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-[#151515]/15 bg-white px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6B6B60]">
                <span className="size-1.5 rounded-full bg-[#12B76A]" aria-hidden /> Your website&apos;s AI engineer
              </div>
              <h1 className="text-center text-[34px] font-semibold leading-[1.1] tracking-tight sm:text-[46px]">
                What can Kavo fix on
                <br />
                <span className="relative inline-block">
                  <span aria-hidden className="absolute inset-x-[-4px] bottom-[8%] top-[18%] -rotate-1 rounded-md bg-[#FFD400]" />
                  <span className="relative">your website today?</span>
                </span>
              </h1>
              <p className="mx-auto mt-4 max-w-xl text-center text-[15.5px] leading-7 text-[#6B6B60]">
                Paste your site. Kavo audits it live, shows you exactly what&apos;s broken with the evidence, and writes
                the fix. Then ask it anything.
              </p>
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void send(input)}
                busy={busy}
                big
                textareaRef={textarea}
                placeholder="Paste your website, e.g. yourstore.com, or ask anything..."
              />
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => {
                      setInput(s.prompt);
                      textarea.current?.focus();
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-[#151515]/10 bg-white px-3.5 py-3 text-left text-[14px] transition hover:border-[#151515]/30 hover:shadow-sm"
                  >
                    <s.icon className="size-4 shrink-0 text-[#6B6B60]" aria-hidden />
                    {s.label}
                  </button>
                ))}
              </div>
              <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-[12.5px] text-[#9C9E93]">
                <Globe className="size-3.5" aria-hidden /> Kavo checks public pages only and never logs in to your site.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl px-5 pb-8 pt-6">
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={i} className="my-5 flex justify-end">
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#151515] px-4 py-2.5 text-[15px] leading-6 text-white">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="my-5 flex gap-3">
                    <span className="mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#151515] text-[#FFD400]">
                      <Sparkles className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      {m.checks.length > 0 ? (
                        <ul className="mb-2 flex flex-wrap gap-1.5">
                          {m.checks.map((c) => (
                            <li
                              key={c}
                              className="inline-flex items-center gap-1 rounded-full border border-[#151515]/10 bg-white px-2.5 py-0.5 text-[12px] text-[#6B6B60]"
                            >
                              <Check className="size-3 text-[#12B76A]" aria-hidden /> {c}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {m.text ? <AskMarkdown text={m.text} /> : null}
                      {m.status ? (
                        <p className="mt-2 flex items-center gap-2 text-[13.5px] text-[#6B6B60]" aria-live="polite">
                          <Loader2 className="size-3.5 animate-spin" aria-hidden /> {m.status}...
                        </p>
                      ) : null}
                      {m.error ? <ErrorCard error={m.error} /> : null}
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </div>

        {!empty ? (
          <div className="border-t border-[#151515]/10 bg-[#FBFAF3] px-4 pb-4 pt-3">
            <div className="mx-auto max-w-3xl">
              <Composer
                value={input}
                onChange={setInput}
                onSend={() => void send(input)}
                busy={busy}
                textareaRef={textarea}
                placeholder="Ask a follow-up, or paste another page..."
              />
              <p className="mt-2 text-center text-[11.5px] text-[#9C9E93]">
                Kavo can make mistakes. Check important changes before you apply them.
              </p>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
}

function Composer({
  value,
  onChange,
  onSend,
  busy,
  big = false,
  placeholder,
  textareaRef,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
  big?: boolean;
  placeholder: string;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  // Grow with the text, up to a limit.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value, textareaRef]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      className={`${big ? "mt-8" : ""} flex items-end gap-2 rounded-2xl border border-[#151515] bg-white p-2 pl-4 shadow-[3px_3px_0_#151515] focus-within:shadow-[3px_3px_0_#FFD400,3px_3px_0_1px_#151515]`}
    >
      <label htmlFor="ask-kavo-input" className="sr-only">
        Ask Kavo
      </label>
      <textarea
        id="ask-kavo-input"
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSend();
          }
        }}
        rows={1}
        maxLength={4000}
        placeholder={placeholder}
        className={`${big ? "py-3 text-[16px]" : "py-2 text-[15px]"} max-h-[220px] min-w-0 flex-1 resize-none bg-transparent leading-6 outline-none placeholder:text-[#9C9E93]`}
      />
      <button
        type="submit"
        disabled={busy || !value.trim()}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#151515] text-[#FFD400] transition disabled:opacity-30"
        aria-label="Send"
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowUp className="size-4" aria-hidden />}
      </button>
    </form>
  );
}

function ErrorCard({ error }: { error: AskErrorView }) {
  const upgrade = error.code === "quota";
  return (
    <div
      className={`mt-3 rounded-xl border px-4 py-3 text-[14px] ${upgrade ? "border-[#151515] bg-[#FFF8D6]" : "border-[#F04438]/30 bg-[#FFF1F0] text-[#7A271A]"}`}
      role="alert"
    >
      <p>{error.message}</p>
      {upgrade ? (
        <Link
          href="/pricing"
          prefetch={false}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#151515] px-4 py-1.5 text-[13px] font-semibold text-[#FFD400]"
        >
          See plans
        </Link>
      ) : null}
    </div>
  );
}

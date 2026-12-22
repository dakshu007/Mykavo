"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Keyboard,
  ListChecks,
  LayoutDashboard,
  Moon,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Plus,
  ScanSearch,
  Search,
  Sun,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { KavoMark } from "@/components/ask/kavo-mark";
import { ActionsMenu } from "@/components/ask/ask-menu";
import { useModKey } from "@/components/ask/ask-shortcuts";
import { mainUrl } from "@/lib/ask/host";
import { creditNumber, resetLine, shareLeft, type CreditsView } from "@/lib/ask/ui-credits";
import type { LocalConversation } from "@/lib/ask/local-store";
import { clampSidebarWidth, loadSidebarWidth, saveSidebarWidth, SIDEBAR_WIDTH } from "@/lib/ask/ui-prefs";
import { groupConversations, searchConversations, type SearchHit } from "@/lib/ask/ui-sidebar";

/**
 * The Ask Kavo sidebar, which folds away for a full-width chat: new conversation, search across titles and
 * answers, and saved conversations grouped by Pinned, Today, Yesterday,
 * Previous 7 days and Older. Each can be pinned, renamed, exported or
 * deleted (with a confirm, right in the row). All of it lives on this device.
 */

export interface QuotaView {
  credits: CreditsView;
  plan: string;
}

export function BetaPill() {
  return (
    <span className="rounded-md bg-kv-pale px-1.5 py-px text-[11px] font-medium text-kv-ink">
      Beta
    </span>
  );
}

/**
 * The sidebar's right edge: drag it to make the sidebar wider or narrower,
 * all the way left to fold it away, double click to reset. Arrow keys work too.
 */
function ResizeHandle({ width, onWidth, onCollapse }: { width: number; onWidth: (w: number) => void; onCollapse: () => void }) {
  const [dragging, setDragging] = useState(false);
  const from = useRef({ x: 0, width: 0 });
  const set = (w: number) => {
    const next = clampSidebarWidth(w);
    onWidth(next);
    return next;
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, width };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (dragging) set(from.current.width + e.clientX - from.current.x);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        const wanted = from.current.width + e.clientX - from.current.x;
        if (wanted < SIDEBAR_WIDTH.min - 80) {
          onWidth(from.current.width);
          onCollapse();
        } else saveSidebarWidth(set(wanted));
      }}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => saveSidebarWidth(set(SIDEBAR_WIDTH.start))}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
        if (step) {
          e.preventDefault();
          saveSidebarWidth(set(width + step));
        }
      }}
      className="group/edge absolute inset-y-0 -right-1.5 z-30 hidden w-3 cursor-col-resize touch-none outline-none md:block"
    >
      <span
        aria-hidden
        className={`absolute inset-y-0 left-1/2 w-[3px] -translate-x-1/2 transition-colors duration-150 group-hover/edge:bg-[#FFD400] group-focus-visible/edge:bg-[#FFD400] ${dragging ? "bg-[#FFD400]" : ""}`}
      />
    </div>
  );
}

export function AskSidebar({
  open,
  collapsed,
  onCollapse,
  onClose,
  signedIn,
  conversations,
  activeId,
  onOpen,
  onNew,
  onPin,
  onRename,
  onDelete,
  onExport,
  onConnections,
  onShortcuts,
  onSeo,
  onKeywords,
  onFixes,
  openFixes,
  night,
  onTheme,
  quota,
}: {
  open: boolean;
  /** Folded away on larger screens. */
  collapsed: boolean;
  onCollapse: () => void;
  onClose: () => void;
  signedIn: boolean;
  conversations: LocalConversation[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onPin: (id: string, pinned: boolean) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onExport: (id: string) => void;
  onConnections: () => void;
  onShortcuts: () => void;
  onSeo: () => void;
  onKeywords: () => void;
  onFixes: () => void;
  /** Fixes still to do, across every conversation. */
  openFixes: number;
  night: boolean;
  onTheme: () => void;
  quota: QuotaView | null;
}) {
  const [query, setQuery] = useState("");
  const hits = useMemo(() => searchConversations(conversations, query), [conversations, query]);
  const groups = useMemo(
    () => groupConversations(hits.map((h) => ({ ...h, updatedAt: h.conversation.updatedAt, pinned: h.conversation.pinned }))),
    [hits],
  );
  const searching = query.trim() !== "";
  const modKey = useModKey();
  const [width, setWidth] = useState<number>(SIDEBAR_WIDTH.start);
  useEffect(() => {
    const timer = window.setTimeout(() => setWidth(loadSidebarWidth()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <aside
      style={{ "--ask-side": `${width}px` } as React.CSSProperties}
      className={`${open ? "fixed inset-0 z-40 flex" : "hidden"} w-full flex-col bg-kv-side ${collapsed ? "md:hidden" : "md:relative md:z-auto md:flex md:w-[var(--ask-side)] md:shrink-0 md:inset-auto"}`}
      aria-label="Ask Kavo"
      data-lenis-prevent={open ? true : undefined}
    >
      <ResizeHandle width={width} onWidth={setWidth} onCollapse={onCollapse} />
      <div className="flex h-14 items-center justify-between pl-4 pr-2.5">
        <a href={mainUrl("/")} className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <KavoMark size={26} />
          Ask Kavo
          <BetaPill />
        </a>
        <button
          type="button"
          onClick={onCollapse}
          className="hidden rounded-lg p-1.5 text-kv-mut transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink md:inline-flex"
          aria-label="Hide the sidebar"
          title="Hide the sidebar (B)"
        >
          <PanelLeft className="size-[18px]" aria-hidden />
        </button>
        <button type="button" className="rounded-md p-1.5 md:hidden" onClick={onClose} aria-label="Close conversations">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="space-y-px px-2 pt-1">
        <button type="button" onClick={onNew} className={`${navRow} group`}>
          <Plus className="size-4" aria-hidden /> New conversation
          <kbd className="ml-auto hidden font-sans text-[12px] text-kv-faint opacity-0 transition-opacity group-hover:opacity-100 md:inline">{modKey} K</kbd>
        </button>
        {signedIn ? (
          <>
            <button type="button" onClick={onSeo} className={navRow}>
              <ScanSearch className="size-4" aria-hidden /> SEO Engineer
            </button>
            <button type="button" onClick={onKeywords} className={navRow}>
              <TrendingUp className="size-4" aria-hidden /> Keywords
            </button>
            <button type="button" onClick={onFixes} className={navRow}>
              <ListChecks className="size-4" aria-hidden /> Fix board
              {openFixes > 0 ? (
                <span className="ml-auto text-[13px] tabular-nums text-kv-mut">
                  {openFixes}
                  <span className="sr-only"> open</span>
                </span>
              ) : null}
            </button>
            <button type="button" onClick={onConnections} data-tour="connections" className={navRow}>
              <Plug className="size-4" aria-hidden /> Connections
            </button>
          </>
        ) : null}
      </div>
      {signedIn && conversations.length > 0 ? (
        <div className="relative mx-2 mt-px">
          <label htmlFor="ask-search" className="sr-only">
            Search conversations
          </label>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-kv-ink" aria-hidden />
          <input
            id="ask-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                setQuery("");
              }
            }}
            placeholder="Search"
            autoComplete="off"
            className="h-9 w-full rounded-lg bg-transparent pl-9 pr-8 text-[16px] outline-none transition-colors placeholder:text-kv-ink hover:bg-kv-ink/5 focus:bg-kv-card focus:placeholder:text-kv-faint md:text-[14px] [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-kv-faint hover:text-kv-ink"
              aria-label="Clear search"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
      <nav className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3" aria-label="Conversations" data-lenis-prevent>
        {signedIn && conversations.length === 0 ? (
          <p className="px-2.5 py-2 text-[13px] leading-5 text-kv-mut">Your conversations will appear here, saved on this device.</p>
        ) : null}
        {!signedIn ? (
          <div className="px-2.5 pt-2 text-[13.5px] leading-5 text-kv-mut">
            <p className="font-semibold text-kv-ink">Your first audit is free.</p>
            <p className="mt-1">Sign up to ask Kavo about your site and keep your conversations.</p>
            <div className="mt-3 flex gap-2">
              <a
                href={mainUrl("/signup?next=%2Fask")}
                rel="nofollow"
                className="rounded-full bg-[#FFD400] px-3.5 py-1.5 font-semibold text-[#151515]"
              >
                Start free
              </a>
              <a href={mainUrl("/login?next=%2Fask")} rel="nofollow" className="rounded-full px-3 py-1.5 font-semibold text-kv-ink hover:bg-kv-ink/6">
                Log in
              </a>
            </div>
          </div>
        ) : null}
        {searching && hits.length === 0 ? (
          <p className="px-3 py-2 text-[13px] text-kv-mut" role="status">
            No conversations match &ldquo;{query.trim()}&rdquo;.
          </p>
        ) : null}
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label} className="mb-2">
            <h2 className="flex items-center gap-1.5 px-2.5 pb-1 pt-3 font-sans text-[12px] text-kv-faint">
              {g.label === "Pinned" ? <Pin className="size-3" aria-hidden /> : null}
              {g.label}
            </h2>
            <ul>
              {g.items.map((h) => (
                <li key={h.conversation.id}>
                  <ConversationRow
                    hit={h}
                    active={h.conversation.id === activeId}
                    onOpen={onOpen}
                    onPin={onPin}
                    onRename={onRename}
                    onDelete={onDelete}
                    onExport={onExport}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
        {signedIn && conversations.length > 0 ? (
          <p className="px-2.5 pt-3 text-[12px] leading-4 text-kv-faint">
            Saved on this device. Kavo&apos;s working copy is deleted after 24 hours.
          </p>
        ) : null}
      </nav>
      <div className="px-2 pb-2.5 pt-1.5 text-[13px] text-kv-mut">
        {quota ? (
          <div className="px-2.5 pb-2.5" title="Each answer uses credits for the AI work it really did. Stop early and you only use what ran.">
            <p className="flex items-baseline gap-2">
              <span className="font-medium tabular-nums text-kv-ink">{creditNumber(quota.credits.left)} credits left</span>
              {quota.plan === "free" ? (
                <a href={mainUrl("/pricing")} className="ml-auto font-medium text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-4">
                  Upgrade
                </a>
              ) : null}
            </p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-kv-ink/10" aria-hidden>
              <div
                className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${shareLeft(quota.credits) <= 0.1 ? "bg-kv-red" : "bg-kv-ink"}`}
                style={{ width: `${shareLeft(quota.credits) * 100}%` }}
              />
            </div>
            <p className="mt-1.5 text-[12px] leading-4 text-kv-faint">
              of {quota.credits.total.toLocaleString("en-US")}. {resetLine(quota.credits)}
            </p>
          </div>
        ) : null}
        <div className="flex items-center gap-0.5">
          <a href={mainUrl("/dashboard")} className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-[14px] text-kv-ink transition-colors hover:bg-kv-ink/5">
            <LayoutDashboard className="size-4" aria-hidden /> MyKavo dashboard
          </a>
          <button
            type="button"
            onClick={onTheme}
            className="rounded-lg p-2 transition-colors hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
            aria-label={night ? "Switch to the day look" : "Switch to the night look"}
            title={night ? "Day (N)" : "Night (N)"}
          >
            {night ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={onShortcuts}
            className="hidden rounded-lg p-2 transition-colors hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink md:inline-flex"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </aside>
  );
}

const navRow =
  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] text-kv-ink transition-colors hover:bg-kv-ink/5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink";

function ConversationRow({
  hit,
  active,
  onOpen,
  onPin,
  onRename,
  onDelete,
  onExport,
}: {
  hit: SearchHit;
  active: boolean;
  onOpen: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onExport: (id: string) => void;
}) {
  const c = hit.conversation;
  const [mode, setMode] = useState<"view" | "rename" | "confirm">("view");
  const [draft, setDraft] = useState(c.title);

  if (mode === "rename") {
    const commit = () => {
      if (draft.trim() && draft.trim() !== c.title) onRename(c.id, draft);
      setMode("view");
    };
    return (
      <div className="flex items-center rounded-lg bg-kv-card px-2 py-1.5 shadow-sm">
        <label htmlFor={`rename-${c.id}`} className="sr-only">
          Rename conversation
        </label>
        <input
          id={`rename-${c.id}`}
          autoFocus
          value={draft}
          maxLength={120}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraft(c.title);
              setMode("view");
            }
          }}
          className="min-w-0 flex-1 rounded-md border border-kv-ink px-2 py-1 text-[16px] outline-none md:text-[13.5px]"
        />
      </div>
    );
  }

  if (mode === "confirm") {
    return (
      <div className="rounded-lg border border-[#F04438]/30 bg-kv-red-bg px-3 py-2 text-[13px]" role="group" aria-label="Confirm delete">
        <p className="truncate text-kv-red">Delete &ldquo;{c.title}&rdquo;?</p>
        <div className="mt-1.5 flex gap-2">
          <button
            type="button"
            onClick={() => onDelete(c.id)}
            className="rounded-md bg-[#B42318] px-2.5 py-1 text-[12.5px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            Delete
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => setMode("view")}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setMode("view");
              }
            }}
            className="rounded-md px-2.5 py-1 text-[12.5px] font-semibold text-kv-ink hover:bg-kv-ink/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`group flex items-center rounded-lg ${active ? "bg-kv-ink/8" : "hover:bg-kv-ink/5"}`}>
      <button
        type="button"
        onClick={() => onOpen(c.id)}
        aria-current={active ? "page" : undefined}
        className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-[14px] leading-6 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate">{c.title}</span>
          {hit.snippet ? <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-4 text-kv-mut">{hit.snippet}</span> : null}
        </span>
      </button>
      <ActionsMenu
        label={`Options for ${c.title}`}
        buttonClassName="mr-1 shrink-0 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 md:aria-expanded:opacity-100"
        actions={[
          { label: c.pinned ? "Unpin" : "Pin to top", icon: c.pinned ? PinOff : Pin, onSelect: () => onPin(c.id, !c.pinned) },
          {
            label: "Rename",
            icon: Pencil,
            onSelect: () => {
              setDraft(c.title);
              setMode("rename");
            },
          },
          { label: "Export as Markdown", icon: Download, onSelect: () => onExport(c.id) },
          { label: "Delete", icon: Trash2, onSelect: () => setMode("confirm"), danger: true },
        ]}
      />
    </div>
  );
}

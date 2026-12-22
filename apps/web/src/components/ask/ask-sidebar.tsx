"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Download,
  Keyboard,
  ListChecks,
  LayoutDashboard,
  MessageSquare,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { BrandTile } from "@/components/ask/brand-logos";
import { KavoMark } from "@/components/ask/kavo-mark";
import { ActionsMenu } from "@/components/ask/ask-menu";
import { useModKey } from "@/components/ask/ask-shortcuts";
import type { LocalConversation } from "@/lib/ask/local-store";
import { groupConversations, searchConversations, type SearchHit } from "@/lib/ask/ui-sidebar";

/**
 * The Ask Kavo sidebar: new conversation, search across titles and
 * answers, and saved conversations grouped by Pinned, Today, Yesterday,
 * Previous 7 days and Older. Each can be pinned, renamed, exported or
 * deleted (with a confirm, right in the row). All of it lives on this device.
 */

export interface QuotaView {
  quota: { kind: "lifetime" | "daily"; questions: number };
  left: number;
  plan: string;
}

export function BetaPill() {
  return (
    <span className="rounded-full border border-kv-ink/20 bg-kv-pale px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider text-kv-ink">
      Beta
    </span>
  );
}

export function AskSidebar({
  open,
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
  onFixes,
  openFixes,
  night,
  onTheme,
  quota,
}: {
  open: boolean;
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

  return (
    <aside
      className={`${open ? "fixed inset-0 z-40 flex" : "hidden"} w-full flex-col border-r border-kv-ink/10 bg-kv-side md:static md:flex md:w-[280px] md:shrink-0`}
      aria-label="Ask Kavo"
      data-lenis-prevent={open ? true : undefined}
    >
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" prefetch={false}>
          <KavoMark size={32} />
          Ask Kavo
          <BetaPill />
        </Link>
        <button type="button" className="rounded-md p-1.5 md:hidden" onClick={onClose} aria-label="Close conversations">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="px-3 pt-2">
        <button
          type="button"
          onClick={onNew}
          className="flex w-full items-center gap-2 rounded-xl border border-kv-ink bg-kv-card px-3 py-2.5 text-[14px] font-semibold shadow-[2px_2px_0_var(--kv-shadow)] transition hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink motion-reduce:hover:translate-y-0"
        >
          <Plus className="size-4" aria-hidden /> New conversation
          <kbd className="ml-auto hidden font-mono text-[10.5px] font-medium text-kv-faint md:inline">{modKey} K</kbd>
        </button>
      </div>
      {signedIn ? (
        <div className="px-3 pt-2">
          <button
            type="button"
            onClick={onFixes}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[14px] font-medium transition hover:bg-kv-card/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            <ListChecks className="size-4" aria-hidden /> Fix board
            {openFixes > 0 ? (
              <span className="ml-auto rounded-full bg-[#FFD400] px-2 py-px text-[11.5px] font-bold text-[#151515]">
                {openFixes}
                <span className="sr-only"> open</span>
              </span>
            ) : null}
          </button>
        </div>
      ) : null}
      {signedIn && conversations.length > 0 ? (
        <div className="relative mx-3 mt-2">
          <label htmlFor="ask-search" className="sr-only">
            Search conversations
          </label>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-kv-faint" aria-hidden />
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
            placeholder="Search conversations"
            autoComplete="off"
            className="w-full rounded-lg border border-kv-ink/15 bg-kv-card py-2 pl-8 pr-8 text-[16px] outline-none placeholder:text-kv-faint focus:border-kv-ink md:text-[13.5px] [&::-webkit-search-cancel-button]:hidden"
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
          <p className="px-3 py-2 text-[13px] text-kv-mut">Your conversations will appear here.</p>
        ) : null}
        {signedIn ? (
          <p className="px-3 pb-2 text-[11.5px] leading-4 text-kv-faint">
            Saved privately on this device. Kavo keeps a working copy for 24 hours, then deletes it.
          </p>
        ) : null}
        {!signedIn ? (
          <div className="mx-1 rounded-xl border border-kv-ink/10 bg-kv-card p-4 text-[13px] leading-5 text-kv-mut">
            <p className="font-semibold text-kv-ink">Your first audit is free.</p>
            <p className="mt-1">Sign up to ask Kavo about your site and keep your conversations.</p>
            <div className="mt-3 flex gap-2">
              <Link
                href="/signup?next=%2Fask"
                prefetch={false}
                rel="nofollow"
                className="rounded-lg bg-kv-solid px-3 py-1.5 font-semibold text-[#FFD400]"
              >
                Start free
              </Link>
              <Link href="/login?next=%2Fask" prefetch={false} rel="nofollow" className="rounded-lg px-3 py-1.5 font-semibold text-kv-ink">
                Log in
              </Link>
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
            <h2 className="flex items-center gap-1.5 px-3 pb-1 pt-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-kv-faint">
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
      </nav>
      <div className="border-t border-kv-ink/10 p-3 text-[12.5px] text-kv-mut">
        {quota ? (
          <p className="mb-2">
            <span className="font-semibold text-kv-ink">{quota.left}</span>{" "}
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
        {signedIn ? (
          <button
            type="button"
            onClick={onConnections}
            data-tour="connections"
            className="mb-2 flex w-full items-center gap-2 rounded-lg border border-kv-ink/10 bg-kv-card px-2.5 py-2 text-[13px] font-semibold text-kv-ink transition hover:border-kv-ink/40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            <Plug className="size-3.5" aria-hidden /> Connections
            <BetaPill />
            <span className="ml-auto flex gap-0.5" aria-hidden>
              {["github", "netlify", "cloudflare"].map((p) => (
                <BrandTile key={p} provider={p} size={20} />
              ))}
            </span>
          </button>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <Link href="/dashboard" prefetch={false} className="flex items-center gap-1.5 hover:text-kv-ink">
            <LayoutDashboard className="size-3.5" aria-hidden /> MyKavo dashboard
          </Link>
          <button
            type="button"
            onClick={onTheme}
            className="ml-auto rounded-md p-1.5 hover:bg-kv-ink/5 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
            aria-label={night ? "Switch to the day look" : "Switch to the night look"}
            title={night ? "Day (N)" : "Night (N)"}
          >
            {night ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={onShortcuts}
            className="hidden items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-kv-ink/5 hover:text-kv-ink md:inline-flex"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard className="size-3.5" aria-hidden />
            <kbd className="font-mono text-[11px]">?</kbd>
          </button>
        </div>
      </div>
    </aside>
  );
}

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
    <div className={`group flex items-center rounded-lg ${active ? "bg-kv-card shadow-sm" : "hover:bg-kv-card/60"}`}>
      <button
        type="button"
        onClick={() => onOpen(c.id)}
        aria-current={active ? "page" : undefined}
        className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
      >
        {c.pinned ? (
          <Pin className="mt-0.5 size-3.5 shrink-0 text-kv-ink" aria-hidden />
        ) : (
          <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-kv-faint" aria-hidden />
        )}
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

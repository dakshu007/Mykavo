"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, ChevronsUpDown, Globe, Plus, Search } from "lucide-react";
import { mainUrl } from "@/lib/ask/host";

/**
 * Which website a panel is about: one full-width row that says the site and
 * its state, and opens a list to switch. With many sites there is a search
 * box, and the list always ends with a way to add one that is missing.
 */

export interface SiteOption {
  id: string;
  host: string;
  /** Its state in words, e.g. "Score 82" or "Not audited yet". */
  note: string;
}

/** Sites before the search box appears. */
const SEARCH_FROM = 6;

/** The open list: search from six sites, arrows, Enter, Esc, and a way to add one. */
export function SiteMenu({
  sites,
  value,
  onPick,
  onClose,
}: {
  sites: SiteOption[];
  value: string | null;
  onPick: (id: string) => void;
  /** Esc. */
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(() => Math.max(0, sites.findIndex((s) => s.id === value)));
  const list = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();

  const q = query.trim().toLowerCase();
  const shown = q ? sites.filter((s) => s.host.toLowerCase().includes(q)) : sites;
  const lit = Math.min(active, Math.max(0, shown.length - 1));
  const searchable = sites.length >= SEARCH_FROM;

  useEffect(() => {
    (searchable ? field.current : list.current)?.focus({ preventScroll: true });
  }, [searchable]);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [lit]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      // Closes this list, not the panel behind it.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length > 0) setActive((lit + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (e.key === "Enter" && shown[lit] && (e.target as HTMLElement).tagName !== "A") {
      e.preventDefault();
      onPick(shown[lit].id);
    }
  }

  const lighted = shown[lit] ? `${id}-${shown[lit].id}` : undefined;

  return (
    <div className="flex max-h-full flex-col" onKeyDown={onKey}>
      {searchable ? (
        <div className="flex items-center gap-2.5 border-b border-kv-ink/8 px-4">
          <Search className="size-4 shrink-0 text-kv-mut" aria-hidden />
          <input
            ref={field}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            role="combobox"
            aria-expanded
            aria-autocomplete="list"
            aria-label="Find a website"
            placeholder={`Find one of your ${sites.length} websites`}
            className="h-11 min-w-0 flex-1 bg-transparent text-[14px] text-kv-ink outline-none placeholder:text-kv-mut"
            aria-controls={`${id}-list`}
            aria-activedescendant={lighted}
          />
        </div>
      ) : null}
      <ul
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label="Your websites"
        tabIndex={-1}
        className="max-h-[min(320px,45svh)] space-y-0.5 overflow-y-auto overscroll-contain p-1.5 outline-none"
        data-lenis-prevent
        aria-activedescendant={searchable ? undefined : lighted}
      >
        {shown.map((s, i) => (
          <li
            key={s.id}
            id={`${id}-${s.id}`}
            role="option"
            aria-selected={i === lit}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(s.id)}
            className={`flex h-10 cursor-pointer items-center gap-3 rounded-xl px-3 text-[14px] ${i === lit ? "bg-kv-ink/6" : ""}`}
          >
            <span className={`min-w-0 flex-1 truncate text-kv-ink ${s.id === value ? "font-semibold" : ""}`}>{s.host}</span>
            <span className="shrink-0 text-[13px] tabular-nums text-kv-mut">{s.note}</span>
            <span className="w-4 shrink-0">{s.id === value ? <Check className="size-4 text-kv-ink" aria-label="Showing now" /> : null}</span>
          </li>
        ))}
        {shown.length === 0 ? <li className="px-3 py-3 text-[13.5px] text-kv-mut">No website matches that.</li> : null}
      </ul>
      <a
        href={mainUrl("/dashboard/websites/new")}
        className="flex h-11 items-center gap-2.5 shrink-0 border-t border-kv-ink/8 px-4 text-[13.5px] font-medium text-kv-ink hover:bg-kv-ink/4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
      >
        <Plus className="size-4 text-kv-mut" aria-hidden /> Add another website
      </a>
    </div>
  );
}

export function SiteSwitcher({ sites, value, onChange }: { sites: SiteOption[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const current = sites.find((s) => s.id === value);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const hide = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  function pick(next: string) {
    hide();
    if (next !== value) onChange(next);
  }

  return (
    <div ref={root} className="relative z-10 mx-5 mb-4">
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Website: ${current?.host ?? "none"}. ${current?.note ?? ""}. Change website`}
        onClick={() => (open ? hide() : setOpen(true))}
        className="flex h-12 w-full items-center gap-3 rounded-xl border border-kv-ink/15 bg-kv-card px-3.5 text-left transition-colors hover:border-kv-ink/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
      >
        <Globe className="size-4 shrink-0 text-kv-mut" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-kv-ink">{current?.host}</span>
        <span className="shrink-0 text-[13px] tabular-nums text-kv-mut">{current?.note}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-kv-mut" aria-hidden />
      </button>
      {open ? (
        <div className="ask-pop ask-float absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl">
          <SiteMenu sites={sites} value={value} onPick={pick} onClose={hide} />
        </div>
      ) : null}
    </div>
  );
}

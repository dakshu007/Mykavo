"use client";

import { useEffect, useId, useRef, useState } from "react";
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

export function SiteSwitcher({ sites, value, onChange }: { sites: SiteOption[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();

  const current = sites.find((s) => s.id === value);
  const q = query.trim().toLowerCase();
  const shown = q ? sites.filter((s) => s.host.toLowerCase().includes(q)) : sites;
  const lit = Math.min(active, Math.max(0, shown.length - 1));
  const searchable = sites.length >= SEARCH_FROM;

  useEffect(() => {
    if (!open) return;
    (searchable ? field.current : list.current)?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, searchable]);

  useEffect(() => {
    if (open) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, lit]);

  function show() {
    setQuery("");
    setActive(Math.max(0, sites.findIndex((s) => s.id === value)));
    setOpen(true);
  }
  function hide() {
    setOpen(false);
    button.current?.focus();
  }
  function pick(next: string) {
    hide();
    if (next !== value) onChange(next);
  }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      // Closes this list, not the panel behind it.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      hide();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (shown.length > 0) setActive((lit + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (e.key === "Enter" && shown[lit] && (e.target as HTMLElement).tagName !== "A") {
      e.preventDefault();
      pick(shown[lit].id);
    }
  }

  const lighted = shown[lit] ? `${id}-${shown[lit].id}` : undefined;

  return (
    <div ref={root} className="relative z-10 mx-5 mb-4">
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Website: ${current?.host ?? "none"}. ${current?.note ?? ""}. Change website`}
        onClick={() => (open ? hide() : show())}
        className="flex h-12 w-full items-center gap-3 rounded-xl border border-kv-ink/15 bg-kv-card px-3.5 text-left transition-colors hover:border-kv-ink/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
      >
        <Globe className="size-4 shrink-0 text-kv-mut" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-kv-ink">{current?.host}</span>
        <span className="shrink-0 text-[13px] tabular-nums text-kv-mut">{current?.note}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-kv-mut" aria-hidden />
      </button>
      {open ? (
        <div className="ask-pop ask-float absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl" onKeyDown={onKey}>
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
                onClick={() => pick(s.id)}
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
            className="flex h-11 items-center gap-2.5 border-t border-kv-ink/8 px-4 text-[13.5px] font-medium text-kv-ink hover:bg-kv-ink/4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
          >
            <Plus className="size-4 text-kv-mut" aria-hidden /> Add another website
          </a>
        </div>
      ) : null}
    </div>
  );
}

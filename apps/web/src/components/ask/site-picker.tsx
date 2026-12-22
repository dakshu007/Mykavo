"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Globe } from "lucide-react";
import { SiteMenu } from "@/components/ask/site-switcher";

/** A website of the workspace, and where its Search Console connection stands. */
export interface AskSite {
  id: string;
  host: string;
  search: "connect" | "property" | "reconnect" | "syncing" | "ready";
}

/**
 * Which website the next question is about, on the line under the box. Opens
 * towards whichever side has room, like the model menu beside it.
 */
export function SitePicker({
  sites,
  shown,
  onPick,
  onOpen,
}: {
  /** Null while loading. */
  sites: AskSite[] | null;
  /** The site named on the button: one of `sites`, or another one asked about. */
  shown: string | null;
  onPick: (host: string) => void;
  /** A chance to refresh the list. */
  onOpen?: () => void;
}) {
  const [place, setPlace] = useState<{ top?: number; bottom?: number; left: number; maxHeight: number } | null>(null);
  const open = place !== null;
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  function show() {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const above = r.top - 16;
    const below = window.innerHeight - r.bottom - 16;
    const left = Math.max(12, Math.min(r.left, window.innerWidth - 312));
    setPlace(
      below >= 380 || below > above
        ? { top: r.bottom + 6, left, maxHeight: below }
        : { bottom: window.innerHeight - r.top + 6, left, maxHeight: above },
    );
    onOpen?.();
  }
  function hide() {
    setPlace(null);
    button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => t instanceof Node && (menu.current?.contains(t) || button.current?.contains(t));
    const away = (e: PointerEvent) => {
      if (!inside(e.target)) setPlace(null);
    };
    const leave = (e: FocusEvent) => {
      if (e.relatedTarget && !inside(e.relatedTarget)) setPlace(null);
    };
    const move = (e: Event) => {
      if (!inside(e.target)) setPlace(null);
    };
    const box = menu.current;
    document.addEventListener("pointerdown", away);
    box?.addEventListener("focusout", leave);
    window.addEventListener("scroll", move, true);
    // A phone's keyboard opening for the search field resizes the window: only a turn of the screen closes this.
    window.addEventListener("orientationchange", move);
    return () => {
      document.removeEventListener("pointerdown", away);
      box?.removeEventListener("focusout", leave);
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("orientationchange", move);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={shown ? `Website: ${shown}. Change website` : "Choose a website"}
        onClick={() => (open ? hide() : show())}
        className={`-ml-2 inline-flex h-8 min-w-0 items-center gap-1.5 rounded-full px-2 transition-colors hover:bg-kv-ink/6 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink ${open ? "bg-kv-ink/6" : ""}`}
      >
        <Globe className="size-3.5 shrink-0" aria-hidden />
        <span className={`truncate ${shown ? "font-medium text-kv-ink" : ""}`}>{shown ?? "Choose a website"}</span>
        <ChevronDown className="size-3.5 shrink-0 text-kv-faint" aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          id={menuId}
          style={place}
          className="ask-pop ask-float fixed z-[60] w-[300px] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl"
          data-lenis-prevent
        >
          {sites ? (
            <SiteMenu
              sites={sites.map((s) => ({ id: s.id, host: s.host, note: "" }))}
              value={sites.find((s) => s.host === shown)?.id ?? null}
              onPick={(id) => {
                const site = sites.find((s) => s.id === id);
                if (site) onPick(site.host);
                hide();
              }}
              onClose={hide}
            />
          ) : (
            <p className="px-4 py-3.5 text-[13.5px] text-kv-mut" role="status">
              Loading your websites...
            </p>
          )}
        </div>
      ) : null}
    </>
  );
}

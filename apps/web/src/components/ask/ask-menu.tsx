"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";

/**
 * A small actions menu (pin, rename, export, delete). It opens in a fixed
 * layer next to its button, so a scrolling sidebar never clips it, and works
 * from the keyboard: arrows move, Escape closes and returns focus.
 */

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
}

interface Place {
  top?: number;
  bottom?: number;
  right: number;
}

export function ActionsMenu({
  label,
  actions,
  buttonClassName = "",
}: {
  /** Accessible name for the button, e.g. "Options for Audit acme.com". */
  label: string;
  actions: MenuAction[];
  buttonClassName?: string;
}) {
  const [place, setPlace] = useState<Place | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = place !== null;

  function openMenu() {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const right = Math.max(8, window.innerWidth - r.right);
    const roomBelow = window.innerHeight - r.bottom;
    setPlace(roomBelow < 48 * actions.length + 24 ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right });
  }

  function close(returnFocus: boolean) {
    setPlace(null);
    if (returnFocus) button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setPlace(null);
    };
    const onMove = () => setPlace(null);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]);

  function onMenuKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") {
      close(false);
    }
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={`inline-flex items-center justify-center rounded-md p-1.5 text-[#6B6B60] transition hover:bg-[#151515]/5 hover:text-[#151515] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515] ${buttonClassName}`}
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          style={{ top: place.top, bottom: place.bottom, right: place.right }}
          className="fixed z-[60] max-h-[70svh] w-56 overflow-y-auto overscroll-contain rounded-xl border border-[#151515] bg-white p-1 shadow-[3px_3px_0_#151515]"
          data-lenis-prevent
        >
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close(false);
                a.onSelect();
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] outline-none focus:bg-[#F3F1E6] ${a.danger ? "text-[#B42318]" : "text-[#151515]"} hover:bg-[#F3F1E6]`}
            >
              <a.icon className="size-3.5 shrink-0" aria-hidden />
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

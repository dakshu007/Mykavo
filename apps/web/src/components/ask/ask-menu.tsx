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
  /** A key that does the same, shown at the end of the row. */
  hint?: string;
}

interface Place {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

export function ActionsMenu({
  label,
  actions,
  buttonClassName = "",
  icon: Icon = MoreHorizontal,
  align = "right",
}: {
  /** Accessible name for the button, e.g. "Options for Audit acme.com". */
  label: string;
  actions: MenuAction[];
  buttonClassName?: string;
  icon?: LucideIcon;
  /** Which edge of the button the menu lines up with. */
  align?: "left" | "right";
}) {
  const [place, setPlace] = useState<Place | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const open = place !== null;

  function openMenu() {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const side = align === "left" ? { left: Math.max(8, r.left) } : { right: Math.max(8, window.innerWidth - r.right) };
    const roomBelow = window.innerHeight - r.bottom;
    setPlace(roomBelow < 48 * actions.length + 24 ? { bottom: window.innerHeight - r.top + 6, ...side } : { top: r.bottom + 6, ...side });
  }

  function close(returnFocus: boolean) {
    setPlace(null);
    if (returnFocus) button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setPlace(null);
    };
    const onMove = () => setPlace(null);
    // Scrolling closes it only when its button really moved away from it.
    const from = button.current?.getBoundingClientRect().top ?? 0;
    const onScroll = () => {
      if (Math.abs((button.current?.getBoundingClientRect().top ?? 0) - from) > 8) setPlace(null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onScroll, true);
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
        className={`inline-flex items-center justify-center rounded-lg p-1.5 text-kv-mut transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink ${buttonClassName}`}
      >
        <Icon className={Icon === MoreHorizontal ? "size-4" : "size-[18px]"} aria-hidden />
      </button>
      {open ? (
        <div
          ref={menu}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          style={place}
          className="ask-pop ask-float fixed z-[60] max-h-[70svh] w-60 overflow-y-auto overscroll-contain rounded-2xl p-1.5"
          data-lenis-prevent
        >
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              // The mouse moves the same highlight the arrow keys do, so only one row is ever lit.
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                close(false);
                a.onSelect();
              }}
              className={`mt-0.5 flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] outline-none first:mt-0 focus:bg-kv-ink/6 ${a.danger ? "text-kv-red" : "text-kv-ink"}`}
            >
              <a.icon className={`size-4 shrink-0 ${a.danger ? "" : "text-kv-mut"}`} aria-hidden />
              <span className="min-w-0 flex-1 truncate">{a.label}</span>
              {a.hint ? <kbd className="shrink-0 font-mono text-[12px] text-kv-faint">{a.hint}</kbd> : null}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}

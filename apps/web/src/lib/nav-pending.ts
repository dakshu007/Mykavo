"use client";

import { useSyncExternalStore } from "react";

/**
 * Which dashboard page was just clicked and is still on its way.
 *
 * The menu highlights it and the page area shows its loading state straight
 * from the click, with no request at all. The router could do that too, but
 * only by prefetching a loading screen for every link on the page: about
 * forty server requests per dashboard visit, each needing its own server
 * instance, which made the click that mattered wait behind them.
 */
let pending: string | null = null;
let safety: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: string | null) {
  if (safety) clearTimeout(safety);
  safety = null;
  if (next !== null) {
    // Never leave a page stuck behind its loading state.
    safety = setTimeout(() => set(null), 15_000);
  }
  if (pending === next) return;
  pending = next;
  for (const listener of listeners) listener();
}

export function startNavigation(pathname: string): void {
  set(pathname);
}

export function endNavigation(): void {
  set(null);
}

/** The path being opened, or null. */
export function usePendingPath(): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pending,
    () => null,
  );
}

/** Pure: the dashboard path a click on `href` will open, or null when it opens nothing new here. */
export function pathOpenedBy(href: string, current: string): string | null {
  if (!href.startsWith("/dashboard")) return null;
  const path = href.split(/[?#]/, 1)[0].replace(/\/$/, "");
  return path === current.replace(/\/$/, "") ? null : path;
}

/** Pure: may this address be loaded before it is clicked? Never an API route: a GET there can do things. */
export function mayPreload(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//") && !href.startsWith("/api/");
}

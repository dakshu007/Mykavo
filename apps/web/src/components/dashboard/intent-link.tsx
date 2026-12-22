"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { mayPreload, pathOpenedBy, startNavigation } from "@/lib/nav-pending";

/** Long enough that sweeping the pointer down the menu loads nothing. */
const DWELL_MS = 70;

/**
 * The dashboard's link. It loads the page, data included, when someone is
 * about to open it (the pointer rests on it, or a finger touches it), so
 * much of the wait is over by the time the click lands. Until then it loads
 * nothing: every request here is a server run, and a page full of links used
 * to fire dozens at once. The click itself shows the loading state at once
 * (lib/nav-pending.ts).
 *
 * `prefetch={false}` still means never, for links that act when opened.
 */
export function IntentLink({
  prefetch,
  onClick,
  onMouseEnter,
  onMouseLeave,
  onTouchStart,
  ...props
}: ComponentProps<typeof Link>) {
  const [intent, setIntent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();
  const href = typeof props.href === "string" ? props.href : (props.href.pathname ?? "");
  const preload = prefetch !== false && mayPreload(href);

  function cancel() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }
  useEffect(() => cancel, []);

  return (
    <Link
      {...props}
      prefetch={intent && preload}
      onClick={(event) => {
        onClick?.(event);
        const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
        if (event.defaultPrevented || !plain || (props.target && props.target !== "_self")) return;
        const opening = pathOpenedBy(href, pathname);
        if (opening) startNavigation(opening);
      }}
      onMouseEnter={(event) => {
        onMouseEnter?.(event);
        cancel();
        timer.current = setTimeout(() => setIntent(true), DWELL_MS);
      }}
      onMouseLeave={(event) => {
        onMouseLeave?.(event);
        cancel();
        // Reset, so coming back later fetches fresh data again.
        setIntent(false);
      }}
      onTouchStart={(event) => {
        onTouchStart?.(event);
        setIntent(true);
      }}
    />
  );
}

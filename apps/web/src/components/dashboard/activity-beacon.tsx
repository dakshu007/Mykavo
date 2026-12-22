"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Tells MyKavo which dashboard page is on screen, for the admin Tracking
 * pages. One small beacon per page, never blocking navigation; the path only
 * (no query string, no page content). Sent a moment after the page opens: at
 * the same instant it would take a server away from the page being loaded.
 */
const DELAY_MS = 2_000;

function send(pathname: string) {
  const body = JSON.stringify({ path: pathname });
  try {
    if (navigator.sendBeacon?.("/api/activity", new Blob([body], { type: "application/json" }))) return;
  } catch {
    // fall through to fetch
  }
  void fetch("/api/activity", {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
    keepalive: true,
  }).catch(() => undefined);
}

export function ActivityBeacon() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    let sent = false;
    const once = () => {
      if (sent) return;
      sent = true;
      send(pathname);
    };
    const timer = setTimeout(once, DELAY_MS);
    window.addEventListener("pagehide", once);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", once);
      // Left within two seconds: still a visit.
      once();
    };
  }, [pathname]);
  return null;
}

/**
 * What every tab screen shares: who is signed in, the overview (for the
 * changes badge and the live scan dot), whether an operator has something
 * waiting, and the menu. Read once here instead of once per screen.
 */

import { usePathname } from "expo-router";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import { api } from "@/lib/api";
import { isAdmin } from "@/lib/admin-tools";
import { activeInterval, useLive, type LiveState } from "@/lib/live";
import type { MeResponse, OverviewResponse } from "@/lib/types";

interface AppShellValue {
  me: MeResponse | null;
  overview: LiveState<OverviewResponse>;
  /** The account can open at least one operator tool. */
  admin: boolean;
  /** Things waiting for an operator: serious alerts plus app requests. */
  attention: number;
  openMenu: () => void;
}

const AppShellContext = createContext<AppShellValue | null>(null);

/** Null outside the tab group: those screens have a back button instead of the menu. */
export function useAppShell(): AppShellValue | null {
  return useContext(AppShellContext);
}

const scanning = (o: OverviewResponse | null) => Boolean(o?.websites.some((w) => w.scanInProgress));

export function AppShellProvider({ openMenu, children }: { openMenu: () => void; children: ReactNode }) {
  const pathname = usePathname();
  const { data: me } = useLive(api.me, [], { interval: 0, cache: "me" });
  const overview = useLive(api.overview, [], {
    cache: "overview",
    // Home shows this live; elsewhere it only feeds a badge.
    interval: (d) => (pathname === "/" ? activeInterval(scanning(d), 15000) : 60000),
  });
  const operator = me?.admin?.usage === true;
  // Read when the app opens and comes back to the front, never on a timer.
  const { data: pulse } = useLive(api.pulse, [operator], { interval: 0, cache: "pulse", enabled: operator });

  const value = useMemo<AppShellValue>(
    () => ({
      me,
      overview,
      admin: isAdmin(me?.admin),
      attention:
        operator && pulse
          ? pulse.alerts.filter((a) => a.level !== "info").length + pulse.inbox.appRequestsPending
          : 0,
      openMenu,
    }),
    [me, overview, operator, pulse, openMenu],
  );
  return <AppShellContext.Provider value={value}>{children}</AppShellContext.Provider>;
}

export { scanning };

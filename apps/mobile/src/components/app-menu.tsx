/**
 * The app menu: everything that is not one of the four tabs in the floating
 * bar. Opened from the round button beside the bar and from the menu button
 * in each tab screen's header, so Scans, Settings, the AI Writer and the
 * operator screens stay one tap away.
 */

import { useRouter, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  ChevronRight,
  ExternalLink,
  History,
  PenLine,
  Plus,
  Radar,
  Settings,
} from "lucide-react-native";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { Sheet, SheetRow } from "@/components/sheet";
import { API_BASE } from "@/lib/auth";
import { useTheme } from "@/lib/theme-context";

interface AppMenuValue {
  open: () => void;
}

const AppMenuContext = createContext<AppMenuValue | null>(null);

/** Null outside the tab group: detail screens have a back button instead. */
export function useAppMenu(): AppMenuValue | null {
  return useContext(AppMenuContext);
}

export function AppMenuProvider({
  children,
  showUsage,
  showWriter,
}: {
  children: ReactNode;
  /** Operator-only Command Center. A UX hint: the API re-checks. */
  showUsage: boolean;
  showWriter: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const router = useRouter();
  const { palette } = useTheme();

  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);
  const value = useMemo(() => ({ open }), [open]);

  const go = (href: Href) => {
    setVisible(false);
    router.navigate(href);
  };

  const chevron = <ChevronRight size={18} color={palette.inkFaint} />;

  return (
    <AppMenuContext.Provider value={value}>
      {children}
      <Sheet visible={visible} onClose={close} title="More" subtitle="Everything else in MyKavo">
        <SheetRow
          icon={<History size={20} color={palette.ink} />}
          title="Scan history"
          caption="Every scan, its pages and what it found"
          trailing={chevron}
          onPress={() => go("/scans")}
        />
        <SheetRow
          icon={<Plus size={20} color={palette.ink} />}
          title="Add a website"
          caption="Find its pages and take a baseline"
          trailing={chevron}
          onPress={() => go("/website/new")}
        />
        {showWriter ? (
          <SheetRow
            icon={<PenLine size={20} color={palette.ink} />}
            title="AI Writer"
            caption="Keyword ideas and blog posts that rank"
            trailing={chevron}
            onPress={() => go("/writer")}
          />
        ) : null}
        {showUsage ? (
          <SheetRow
            icon={<Radar size={20} color={palette.ink} />}
            title="Command Center"
            caption="Operator view of MyKavo itself"
            trailing={chevron}
            onPress={() => go("/usage")}
          />
        ) : null}
        <SheetRow
          icon={<Settings size={20} color={palette.ink} />}
          title="Settings"
          caption="Account, workspace, alerts and appearance"
          trailing={chevron}
          onPress={() => go("/settings")}
        />
        <SheetRow
          icon={<ExternalLink size={20} color={palette.ink} />}
          title="Open mykavo.app"
          caption="Billing, team and everything on the web"
          onPress={() => {
            setVisible(false);
            void WebBrowser.openBrowserAsync(`${API_BASE}/dashboard`).catch(() => undefined);
          }}
        />
      </Sheet>
    </AppMenuContext.Provider>
  );
}

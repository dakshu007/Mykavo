/**
 * Authenticated tab shell: the slide-out menu, the floating tab bar (hold and
 * sweep to switch), and swipe left/right on a tab screen to move between the
 * four bar tabs. Guards the whole group: no session -> /login.
 *
 * Bar tabs: Home, Ask Kavo, Changes, Websites. Scans is a tab route too,
 * opened by the round button beside the bar. Settings, the admin hub and the
 * operator tools are ordinary stack screens above the tabs.
 */

import { Redirect, Tabs, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, useWindowDimensions, View } from "react-native";
import { Directions, Gesture, GestureDetector } from "react-native-gesture-handler";

import { AppShellProvider } from "@/components/app-shell";
import { DrawerFrame } from "@/components/drawer";
import { FloatingTabBar, TabBarProvider } from "@/components/tab-bar";
import { onUnauthorized } from "@/lib/api";
import { TAB_EASING } from "@/lib/tab-motion";
import { TAB_TRANSITION_MS, tabSceneStyle } from "@/lib/tab-transition";
import { authClient, hasStoredSession, useSession } from "@/lib/auth";
import { clearLiveCache } from "@/lib/live-cache";
import { wipeSecureStorage } from "@/lib/secure-storage";
import { sessionGate } from "@/lib/session-gate";
import { useTheme } from "@/lib/theme-context";

/**
 * Tab order for swipe navigation - the bar's order (components/tab-bar.tsx
 * BAR_TABS). Screens reached from the menu are not in it, so a swipe never
 * lands somewhere the bar cannot show.
 */
const SWIPE_ROUTES = ["/", "/ask", "/changes", "/websites"] as const;

export default function TabsLayout() {
  const { palette } = useTheme();
  // The push distance: exactly far enough to take a scene off screen.
  const { width } = useWindowDimensions();
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, isPending, error: sessionError } = useSession();
  const [isOpen, setIsOpen] = useState(false);
  const gate = sessionGate({
    hasSession: Boolean(session),
    isPending,
    failedStatus: sessionError ? (sessionError.status ?? 0) : null,
    hasCookie: !session && hasStoredSession(),
    isOpen,
  });
  // Set while rendering, as React documents for state that follows a value.
  if (isOpen !== (gate === "app")) setIsOpen(gate === "app");
  const [menuOpen, setMenuOpen] = useState(false);
  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  // Session-expiry recovery: when the backend stops accepting our session
  // (expired/revoked cookie -> 401s), sign out locally and land on /login
  // instead of stranding the user on error screens.
  const handlingExpiryRef = useRef(false);
  useEffect(() => {
    return onUnauthorized(() => {
      if (handlingExpiryRef.current) return;
      handlingExpiryRef.current = true;
      void (async () => {
        try {
          await authClient.signOut();
        } catch {
          await wipeSecureStorage();
        }
        await clearLiveCache();
        router.replace("/login");
      })();
    });
  }, [router]);

  const routes = SWIPE_ROUTES;
  const tabIndex = (routes as readonly string[]).indexOf(pathname);
  // The chat scrolls code blocks and tables sideways; a page swipe there
  // would fight them, so Ask Kavo opts out (the bar is one sweep away).
  const swipeEnabled = tabIndex !== -1 && pathname !== "/ask";

  const swipeTo = (direction: 1 | -1) => {
    if (tabIndex === -1) return;
    // Right from the first tab: the menu is what lies that way.
    if (tabIndex === 0 && direction === -1) {
      openMenu();
      return;
    }
    const next = routes[tabIndex + direction];
    if (next) router.navigate(next);
  };

  // Swipe left -> next tab, swipe right -> previous tab. runOnJS(true) runs
  // the callbacks as plain functions on the JS thread - no worklet machinery
  // involved, so release builds cannot hit UI-thread/worklet crashes here.
  const flingLeft = Gesture.Fling()
    .direction(Directions.LEFT)
    .enabled(swipeEnabled)
    .runOnJS(true)
    .onStart(() => {
      swipeTo(1);
    });
  const flingRight = Gesture.Fling()
    .direction(Directions.RIGHT)
    .enabled(swipeEnabled)
    .runOnJS(true)
    .onStart(() => {
      swipeTo(-1);
    });
  const swipeGesture = Gesture.Race(flingLeft, flingRight);

  if (gate === "loading") {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: palette.canvas,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={palette.accent} />
      </View>
    );
  }

  if (gate === "login") {
    return <Redirect href="/login" />;
  }

  return (
    <AppShellProvider openMenu={openMenu}>
      <TabBarProvider>
        <DrawerFrame open={menuOpen} onClose={closeMenu}>
        <GestureDetector gesture={swipeGesture}>
          <View style={{ flex: 1 }}>
            <Tabs
              // Android back from any tab returns to Home first, then exits
              // (see the Overview screen).
              initialRouteName="index"
              backBehavior="initialRoute"
              tabBar={(props) => <FloatingTabBar {...props} />}
              screenOptions={{
                headerShown: false,
                // Opaque, and it must stay opaque: see tabSceneStyle.
                sceneStyle: { backgroundColor: palette.canvas },
                // Every tab is mounted ahead of time (see the tab bar), so
                // without this the five screens you are NOT looking at would
                // re-render along with the one you are - during the transition,
                // on the same thread that has to draw it.
                freezeOnBlur: true,
                // Pages push sideways, one screen width, in the direction of
                // travel. Deliberately NOT one of the named presets: both of
                // them crossfade the scene, which left the outgoing page
                // showing through the incoming one. See tabSceneStyle for why
                // the distance is a full width rather than a nudge.
                sceneStyleInterpolator: ({ current }) => ({
                  sceneStyle: tabSceneStyle(current.progress, width),
                }),
                transitionSpec: {
                  animation: "timing",
                  config: { duration: TAB_TRANSITION_MS, easing: TAB_EASING },
                },
              }}
            >
              <Tabs.Screen name="index" options={{ title: "Overview" }} />
              <Tabs.Screen name="ask" options={{ title: "Ask Kavo" }} />
              <Tabs.Screen name="changes" options={{ title: "Changes" }} />
              <Tabs.Screen name="websites" options={{ title: "Websites" }} />
              <Tabs.Screen name="scans" options={{ title: "Scans" }} />
            </Tabs>
          </View>
        </GestureDetector>
        </DrawerFrame>
      </TabBarProvider>
    </AppShellProvider>
  );
}

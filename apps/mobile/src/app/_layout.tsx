import {
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_600SemiBold,
  DMSans_700Bold,
} from "@expo-google-fonts/dm-sans";
import { GeistMono_400Regular, GeistMono_500Medium } from "@expo-google-fonts/geist-mono";
import { useFonts } from "expo-font";
import * as Notifications from "expo-notifications";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { LogoMark } from "@/components/logo";
import {
  clearLastCrash,
  installCrashGuard,
  markBootPending,
  markBackground,
  markBootStable,
  markForeground,
  readForegroundDeath,
  readLastCrash,
  wasLastBootInterrupted,
  type CrashRecord,
} from "@/lib/crash-guard";
import {
  configureNotificationHandler,
  routeForNotification,
} from "@/lib/push";
import { reportScreen } from "@/lib/api";
import { sendCrashReport } from "@/lib/crash-report";
import { addCrumb, currentScreen, noteScreen, trail } from "@/lib/screen-trail";
import { screenName } from "@/lib/screen-name";
import { clearLiveCache } from "@/lib/live-cache";
import { wipeSecureStorage } from "@/lib/secure-storage";
import { fonts, gold } from "@/lib/theme";
import { ThemeProvider, useTheme } from "@/lib/theme-context";

// Record any fatal JS error before the OS kills the process, so the next
// launch can show it instead of crash-looping silently.
installCrashGuard();

// Decide how notifications behave while the app is foregrounded. Registered at
// module scope so it is in place before any notification can be delivered.
configureNotificationHandler();

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash may already be hidden (fast reload) - never fatal.
});

function GoldButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        height: 46,
        paddingHorizontal: 28,
        borderRadius: 999,
        backgroundColor: gold.gold,
        borderWidth: 1,
        borderColor: gold.ink,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: gold.ink }}>{label}</Text>
    </Pressable>
  );
}

function RecoveryShell({
  title,
  message,
  detail,
  onContinue,
  onReset,
}: {
  title: string;
  message: string;
  detail?: string;
  onContinue: () => void;
  onReset: () => void;
}) {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: gold.canvas,
        alignItems: "center",
        justifyContent: "center",
        padding: 28,
        gap: 16,
      }}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          backgroundColor: gold.ink,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <LogoMark size={32} />
      </View>
      <Text
        style={{ fontFamily: fonts.heading, fontSize: 22, color: gold.ink, textAlign: "center" }}
      >
        {title}
      </Text>
      <Text
        style={{
          fontFamily: fonts.body,
          fontSize: 13,
          lineHeight: 19,
          color: gold.dim,
          textAlign: "center",
        }}
      >
        {message}
      </Text>
      {detail ? (
        <ScrollView
          style={{
            maxHeight: 180,
            alignSelf: "stretch",
            borderRadius: 12,
            borderWidth: 1,
            borderColor: "#15151526",
            backgroundColor: gold.paper,
          }}
          contentContainerStyle={{ padding: 12 }}
        >
          <Text style={{ fontFamily: fonts.mono, fontSize: 11, lineHeight: 16, color: gold.ink }}>
            {detail}
          </Text>
        </ScrollView>
      ) : null}
      <GoldButton label="Continue" onPress={onContinue} />
      <Pressable accessibilityRole="button" onPress={onReset} style={{ padding: 8 }}>
        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: gold.dim }}>
          Reset app data and continue
        </Text>
      </Pressable>
    </View>
  );
}

/**
 * Root recovery screen - expo-router renders this instead of crashing the
 * whole app when anything below throws during render.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  // Tell MyKavo what broke, so it can be fixed without a screenshot.
  useEffect(() => {
    sendCrashReport({
      kind: "render",
      message: error.message,
      stack: error.stack ?? "",
      screen: currentScreen() || undefined,
      trail: trail(),
    });
  }, [error]);
  return (
    <RecoveryShell
      title="Something went wrong"
      message="The app hit an unexpected error. Screenshot the details below and report them so it can be fixed."
      detail={`${error.message}\n\n${error.stack ?? ""}`.trim()}
      onContinue={() => void retry()}
      onReset={() => {
        void Promise.all([wipeSecureStorage(), clearLiveCache()]).then(() => retry());
      }}
    />
  );
}

/**
 * Sends the user where a tapped notification points.
 *
 * Two cases, and both matter: the app was already running (listener), or the
 * tap LAUNCHED the app from cold (the response is waiting when we mount).
 * Handling only the first is the common bug - the alert opens the app and
 * dumps you on the overview, leaving you to hunt for what it was about.
 */
function PushBridge() {
  const router = useRouter();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const go = (response: Notifications.NotificationResponse | null) => {
      if (!response || cancelled) return;
      // The same response is returned on every mount until cleared, so guard
      // against navigating twice for one tap.
      const id = response.notification.request.identifier;
      if (handled.current === id) return;
      const route = routeForNotification(
        response.notification.request.content.data as unknown,
      );
      if (!route) return;
      handled.current = id;
      router.push(route as never);
    };

    // Cold start: the tap that opened the app.
    void Notifications.getLastNotificationResponseAsync()
      .then(go)
      .catch(() => {
        // No transport (web/simulator) - nothing to route.
      });

    // Warm: taps while the app is alive.
    const sub = Notifications.addNotificationResponseReceivedListener(go);
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [router]);

  return null;
}

/** Reports each screen the user opens, by name, for MyKavo's usage tracking. */
function ScreenReporter() {
  const pathname = usePathname();
  useEffect(() => {
    noteScreen(pathname);
    if (AppState.currentState === "active") markForeground();
    const name = screenName(pathname);
    if (name) reportScreen(name);
  }, [pathname]);
  return null;
}

function Root() {
  const { palette, theme } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <StatusBar style={theme === "dark" ? "light" : "dark"} />
      <PushBridge />
      <ScreenReporter />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.canvas },
        }}
      >
        <Stack.Screen name="settings" options={{ presentation: "modal", animation: "slide_from_bottom" }} />
      </Stack>
    </View>
  );
}

type SafeModeState =
  | { kind: "safe-mode"; crash: CrashRecord | null; interrupted: boolean }
  | { kind: "normal" };

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
    GeistMono_400Regular,
    GeistMono_500Medium,
  });

  // Boot-health check runs once, synchronously, in the state initializer:
  // if the previous launch crashed (recorded error) or died before
  // stabilizing (sentinel still pending), open in safe mode showing the
  // details instead of walking straight back into the same crash.
  const [safeMode, setSafeMode] = useState<SafeModeState>(() => {
    const crash = readLastCrash();
    const interrupted = wasLastBootInterrupted();
    return crash || interrupted ? { kind: "safe-mode", crash, interrupted } : { kind: "normal" };
  });

  // Read before anything marks this launch as open: did the previous
  // process die while the person was using it (a native crash)?
  const [lastDeath] = useState(() => readForegroundDeath());

  // The last launch crashed, died early or died while open: send what is
  // known, once.
  const reported = useRef(false);
  useEffect(() => {
    if (reported.current) return;
    reported.current = true;
    if (safeMode.kind === "safe-mode") {
      sendCrashReport({
        kind: safeMode.crash ? "fatal" : "interrupted",
        message: safeMode.crash?.message ?? "The last launch closed before it finished starting.",
        stack: safeMode.crash?.stack ?? "",
        at: safeMode.crash?.at || lastDeath?.at || undefined,
        screen: safeMode.crash?.screen ?? lastDeath?.screen,
        trail: lastDeath?.trail,
      });
    } else if (lastDeath) {
      sendCrashReport({
        kind: "native",
        message: "The app closed while it was open, without a JavaScript error.",
        stack: "",
        at: lastDeath.at || undefined,
        screen: lastDeath.screen || undefined,
        trail: lastDeath.trail,
      });
    }
  }, [safeMode, lastDeath]);

  // Foreground marker for the next launch's check (see crash-guard).
  useEffect(() => {
    if (AppState.currentState === "active") markForeground();
    const sub = AppState.addEventListener("change", (state) => {
      addCrumb(`app ${state}`);
      if (state === "active") markForeground();
      else if (state === "background") markBackground();
    });
    return () => sub.remove();
  }, []);

  // While running normally, keep the boot sentinel: pending at start,
  // cleared once the app survives a few seconds in the foreground or is
  // backgrounded normally.
  useEffect(() => {
    if (safeMode.kind !== "normal") return;
    markBootPending();
    const timer = setTimeout(markBootStable, 6000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") markBootStable();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
      markBootStable();
    };
  }, [safeMode.kind]);

  useEffect(() => {
    if (fontsLoaded) void SplashScreen.hideAsync();
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  if (safeMode.kind === "safe-mode") {
    const proceed = () => {
      clearLastCrash();
      markBootStable();
      setSafeMode({ kind: "normal" });
      markBootPending();
      setTimeout(markBootStable, 6000);
    };
    return (
      <RecoveryShell
        title={safeMode.crash ? "The app crashed last time" : "The app closed unexpectedly"}
        message={
          safeMode.crash
            ? "Screenshot the details below and report them so this gets fixed for good, then continue."
            : "The last launch did not finish cleanly. Continue to try again, or reset if this keeps happening."
        }
        detail={
          safeMode.crash
            ? `${safeMode.crash.at}\n${safeMode.crash.message}\n\n${safeMode.crash.stack}`.trim()
            : undefined
        }
        onContinue={proceed}
        onReset={() => {
          void Promise.all([wipeSecureStorage(), clearLiveCache()]).then(proceed);
        }}
      />
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <Root />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

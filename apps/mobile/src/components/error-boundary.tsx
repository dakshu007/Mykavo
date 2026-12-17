/**
 * Containment for render errors, so one broken piece never takes the app
 * down with it.
 *
 * - RouteError: what a screen shows when it throws while rendering. Each tab
 *   and detail screen exports it as its expo-router `ErrorBoundary`, so the
 *   floating tab bar, the menu and every other tab keep working; only the
 *   broken screen is replaced, with a Try again button.
 * - Boundary: the same idea at a smaller scale, for one item inside a
 *   screen: one Ask Kavo message, one answer's formatting, one proposal
 *   card. A bad answer shows a quiet inline note instead of a blank app.
 *
 * Both report the error to MyKavo (lib/crash-report.ts) so it can be fixed
 * without anyone having to screenshot it.
 */

import type { ErrorBoundaryProps } from "expo-router";
import { Component, useEffect, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { sendCrashReport } from "@/lib/crash-report";
import { currentScreen } from "@/lib/screen-trail";
import { fonts, radius, type } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

/** What was already reported this session: a piece that fails on every re-render reports once. */
const reported = new Set<string>();

function report(error: unknown, where: string): void {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const id = `${where}:${e.message}`;
    if (reported.has(id) || reported.size >= 50) return;
    reported.add(id);
    sendCrashReport({
      kind: "render",
      message: `${where}: ${e.message}`,
      stack: e.stack ?? "",
      screen: currentScreen() || undefined,
    });
  } catch {
    // Reporting must never cause a second error.
  }
}

/* ------------------------------ route level ------------------------------ */

/** A screen's fallback: say what happened, offer Try again. The rest of the app keeps working. */
export function RouteError({ error, retry }: ErrorBoundaryProps) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    report(error, "screen");
  }, [error]);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: palette.canvas,
        alignItems: "center",
        justifyContent: "center",
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 120,
        paddingHorizontal: 28,
        gap: 12,
      }}
    >
      <Text accessibilityRole="header" style={[type.h3, { color: palette.ink, textAlign: "center" }]}>
        This screen hit a problem
      </Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: palette.inkSecondary, textAlign: "center" }}>
        The rest of MyKavo still works. Try again, or switch to another tab. The problem has been reported.
      </Text>
      <Pressable
        onPress={() => void retry()}
        accessibilityRole="button"
        style={({ pressed }) => ({
          marginTop: 8,
          height: 46,
          paddingHorizontal: 24,
          borderRadius: radius.pill,
          backgroundColor: palette.primary,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 15, color: palette.primaryContrast }}>Try again</Text>
      </Pressable>
    </View>
  );
}

/* ------------------------------- item level ------------------------------ */

interface BoundaryProps {
  children: ReactNode;
  /** What to show instead. `reset` renders the children again. */
  fallback: (reset: () => void) => ReactNode;
  /** Clears the error when it changes (new content may render fine). */
  resetKey?: unknown;
  /** Names the piece in the report: "ask message", "proposal card"... */
  where: string;
}

interface BoundaryState {
  error: Error | null;
  key: unknown;
}

export class Boundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    // New content (a streamed answer grew, a proposal moved on): try again.
    if (!Object.is(props.resetKey, state.key)) return { key: props.resetKey, error: null };
    return null;
  }

  componentDidCatch(error: Error): void {
    report(error, this.props.where);
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (this.state.error) return this.props.fallback(this.reset);
    return this.props.children;
  }
}

/** The inline note a Boundary shows inside the chat. */
export function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { palette } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={{ borderRadius: radius.tile, backgroundColor: palette.surface, padding: 14, gap: 8 }}
    >
      <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: palette.inkSecondary }}>{message}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} accessibilityRole="button" hitSlop={6} style={{ alignSelf: "flex-start" }}>
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: palette.ink, textDecorationLine: "underline" }}>
            Try again
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

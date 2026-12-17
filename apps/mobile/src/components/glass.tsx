/**
 * A liquid-glass surface for floating chrome (the tab bar, its round button,
 * the chat composer).
 *
 * Where the OS offers real liquid glass (iOS 26+), expo-glass-effect's
 * GlassView draws it. Everywhere else - Android, older iOS, the web preview -
 * GlassView is a plain View (see its non-iOS build), so this draws its own
 * glass instead: a translucent tint, a hairline edge and a soft highlight
 * along the top that fades out, which together read as a pane of frosted
 * glass catching the light. No blur view: on Android a live blur needs a
 * blur-target wrapper around the whole screen and costs a full-screen pass
 * every frame, which is the opposite of "runs without stuttering".
 *
 * The shadow uses `boxShadow`, which is drawn only OUTSIDE the shape. An
 * Android elevation shadow under a translucent view shows through it as a
 * grey smudge; an outset box shadow cannot.
 */

import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { LinearGradient } from "expo-linear-gradient";
import { type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { useTheme } from "@/lib/theme-context";

/** Read once: availability cannot change while the app runs. */
let liquidGlass: boolean | null = null;
function hasLiquidGlass(): boolean {
  if (liquidGlass === null) {
    try {
      // Both: some iOS 26 builds report liquid glass but lack the API and
      // crash on GlassView (expo/expo#40911). Android always takes the
      // fallback below (both return false there).
      liquidGlass = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
    } catch {
      liquidGlass = false;
    }
  }
  return liquidGlass;
}

/** The soft outset shadow under floating glass, per theme. */
export function glassShadow(theme: "light" | "dark", strong = false): string {
  if (theme === "dark") return strong ? "0px 12px 32px rgba(0,0,0,0.55)" : "0px 8px 22px rgba(0,0,0,0.45)";
  return strong ? "0px 12px 32px rgba(42,36,16,0.16)" : "0px 8px 22px rgba(42,36,16,0.12)";
}

export function GlassSurface({
  radius,
  style,
  children,
  strongShadow = false,
}: {
  radius: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  strongShadow?: boolean;
}) {
  const { palette, theme } = useTheme();
  const shadow = { boxShadow: glassShadow(theme, strongShadow) };

  if (hasLiquidGlass()) {
    return (
      <View style={[{ borderRadius: radius }, shadow, style]}>
        <GlassView
          glassEffectStyle="regular"
          colorScheme={theme}
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
        {children}
      </View>
    );
  }

  return (
    <View
      style={[
        {
          borderRadius: radius,
          backgroundColor: palette.glassTint,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: palette.glassBorder,
        },
        shadow,
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden" }]}
      >
        <LinearGradient
          colors={[palette.glassSheen, "rgba(255,255,255,0)"]}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 0.6 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
      {children}
    </View>
  );
}

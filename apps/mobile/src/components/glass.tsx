/**
 * A liquid-glass surface for floating chrome (the tab bar, its round button,
 * the chat composer).
 *
 * Where the OS offers real liquid glass (iOS 26+), expo-glass-effect's
 * GlassView draws it. Everywhere else - Android, older iOS, the web preview -
 * GlassView is a plain View (see its non-iOS build), so this draws its own
 * pane instead: a near-solid tint and a hairline edge over a soft shadow. No blur view: on Android a live blur needs a
 * blur-target wrapper around the whole screen and costs a full-screen pass
 * every frame, which is the opposite of "runs without stuttering".
 *
 * The shadow uses `boxShadow`, which is drawn only OUTSIDE the shape. An
 * Android elevation shadow under a translucent view shows through it as a
 * grey smudge; an outset box shadow cannot.
 */

import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { floatShadow } from "@/lib/theme";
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
  return floatShadow(theme, strong);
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
      {children}
    </View>
  );
}

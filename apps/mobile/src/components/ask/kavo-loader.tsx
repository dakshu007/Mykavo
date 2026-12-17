/**
 * Kavo at work, and Kavo's mark.
 *
 * The web's loader (apps/web/public/ask/kavo-loader.svg) is an animated SMIL
 * SVG, which react-native-svg does not run. This is the phone's equivalent,
 * built from the same MyKavo logo (components/logo.tsx): the page outline
 * breathes, the spark swells and turns, and a soft yellow glow pulses behind
 * it - one looping value on React Native's native driver, so it runs on the
 * UI thread and costs nothing on the JS thread however long Kavo works. Not
 * Reanimated: several of these run at once in a long answer, inside a list
 * and on a tab that is frozen while hidden, and a plain native-driver loop
 * has no worklets to go wrong there. With reduced motion it is the still mark.
 */

import { useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useReducedMotion } from "@/lib/reduced-motion";
import { gold } from "@/lib/theme";

const PAGE =
  "M5.4 3.3 L13.9 3.3 Q15.6 3.3 14.6 4.45 L3.8 15.45 Q3.25 16 3.8 16.55 L14.6 27.55 Q15.6 28.7 13.9 28.7 L5.4 28.7 Q3.2 28.7 3.2 26.5 L3.2 5.5 Q3.2 3.3 5.4 3.3 Z";
const SPARK =
  "M10.35 16 L19.45 3.4 L15.85 12 L23.7 8.2 L16.55 14.5 L29.1 16 L16.55 17.5 L23.7 23.8 L15.85 20 L19.45 28.6 Z";

function Part({ d, size }: { d: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      <Path d={d} fill={gold.gold} stroke={gold.gold} strokeWidth={0.8} strokeLinejoin="round" />
    </Svg>
  );
}

/** The static mark: the gold logo on its ink tile (the web's KavoMark). */
export function KavoMark({ size = 28 }: { size?: number }) {
  const inner = Math.round(size * 0.72);
  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        backgroundColor: gold.ink,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View style={{ width: inner, height: inner }}>
        <View style={{ position: "absolute" }}>
          <Part d={PAGE} size={inner} />
        </View>
        <View style={{ position: "absolute" }}>
          <Part d={SPARK} size={inner} />
        </View>
      </View>
    </View>
  );
}

export function KavoLoader({ size = 28, label }: { size?: number; label?: string }) {
  const reduced = useReducedMotion();
  // useState, not useRef().current: a ref may not be read during render.
  const [t] = useState(() => new Animated.Value(0));
  const inner = Math.round(size * 0.72);

  useEffect(() => {
    if (reduced) {
      t.setValue(0);
      return;
    }
    const half = { duration: 1100, easing: Easing.inOut(Easing.sin), useNativeDriver: true } as const;
    const loop = Animated.loop(
      Animated.sequence([Animated.timing(t, { ...half, toValue: 1 }), Animated.timing(t, { ...half, toValue: 0 })]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, t]);

  const sparkStyle = {
    transform: [
      { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.84, 1.1] }) },
      { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ["-10deg", "10deg"] }) },
    ],
  };
  const pageStyle = { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) };
  const glowStyle = {
    opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0, 0.42] }),
    transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.15] }) }],
  };

  return (
    <View
      accessibilityRole={label ? "progressbar" : undefined}
      accessibilityLabel={label}
      importantForAccessibility={label ? "yes" : "no-hide-descendants"}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        backgroundColor: gold.ink,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          {
            position: "absolute",
            width: size * 0.9,
            height: size * 0.9,
            borderRadius: size,
            backgroundColor: gold.gold,
          },
          glowStyle,
        ]}
      />
      <View style={{ width: inner, height: inner }}>
        <Animated.View style={[{ position: "absolute" }, pageStyle]}>
          <Part d={PAGE} size={inner} />
        </Animated.View>
        {/* Turns about the spark's own centre (x 19.7 of 32), not the tile's. */}
        <Animated.View style={[{ position: "absolute", transformOrigin: "61% 50%" }, sparkStyle]}>
          <Part d={SPARK} size={inner} />
        </Animated.View>
      </View>
    </View>
  );
}

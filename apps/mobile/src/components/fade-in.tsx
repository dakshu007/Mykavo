/**
 * Fades its content in once, when it first mounts.
 *
 * Deliberately React Native's own Animated (native driver), not a Reanimated
 * layout animation (`entering={FadeIn}`): layout animations are the part of
 * Reanimated with a history of Android-only crashes and glitches inside
 * lists, inside Modals and on screens that are mounted ahead of time and
 * frozen while hidden, which describes every place this is used. An opacity
 * tween on the native driver looks the same and has none of those failure
 * modes. With reduced motion it simply appears.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

import { useReducedMotion } from "@/lib/reduced-motion";

export function FadeIn({
  children,
  duration = 220,
  style,
}: {
  children: ReactNode;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  // useState, not useRef().current: a ref may not be read during render.
  const [opacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) {
      opacity.setValue(1);
      return;
    }
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [opacity, duration, reduced]);

  return <Animated.View style={[style, { opacity }]}>{children}</Animated.View>;
}

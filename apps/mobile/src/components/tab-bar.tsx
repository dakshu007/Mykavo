/**
 * Floating tab bar: a white pill with a grey, thinly outlined capsule that
 * slides under the active tab, and a separate round button beside it for
 * scans (with a live dot while one is running).
 *
 * Two ways to use it:
 *   - Tap a tab.
 *   - Press and HOLD, then sweep across the bar: the capsule follows your
 *     finger, a light tick marks each tab you cross, and lifting switches to
 *     the tab under your thumb. Slide well off the bar and lift to cancel.
 *
 * All of the motion runs on the UI thread. The gestures are worklets that
 * call the pure geometry in lib/tab-geometry.ts directly and drive shared
 * values; JavaScript only hears about it twice per gesture at most - a
 * haptic tick when the finger crosses into another tab, and the navigation
 * when it lifts. So the capsule keeps up with the finger at full frame rate
 * even while the screen behind it is busy rendering.
 *
 * The bar is always there, except while the keyboard is up.
 */

import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import {
  GitCompareArrows,
  Globe,
  House,
  MessageCircle,
  Radar,
  type LucideIcon,
} from "lucide-react-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { Keyboard, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { scanning, useAppShell } from "@/components/app-shell";
import { GlassSurface } from "@/components/glass";
import { CountBadge } from "@/components/ui";
import { useReducedMotion } from "@/lib/reduced-motion";
import {
  BAR_GAP,
  BAR_HEIGHT,
  BAR_PADDING,
  barLayout,
  capsuleOffsetForFinger,
  indexAtPoint,
  itemOffset,
} from "@/lib/tab-geometry";
import { TAB_EASING_UI } from "@/lib/tab-motion";
import { TAB_TRANSITION_MS } from "@/lib/tab-transition";
import { useTheme } from "@/lib/theme-context";

/** Height reserved at the bottom of tab screens so content clears the bar. */
export const TAB_BAR_CLEARANCE = BAR_HEIGHT + 40;

const HiddenContext = createContext<SharedValue<number> | null>(null);

/** True inside the tab group, where the floating bar covers the bottom edge. */
export function useInTabs(): boolean {
  return useContext(HiddenContext) !== null;
}

/** Slides the bar away while the keyboard is up, and back afterwards. */
const HIDE_SPRING = { damping: 26, stiffness: 260, mass: 0.9 } as const;

export function TabBarProvider({ children }: { children: ReactNode }) {
  // 0 = visible, 1 = hidden. A shared value, so the slide never touches JS.
  const hidden = useSharedValue(0);
  const reduced = useReducedMotion();

  // Out of the way while the keyboard is up: on Android a resized window
  // would otherwise lift the bar over the Ask Kavo composer.
  useEffect(() => {
    const setHidden = (next: boolean) =>
      hidden.set(reduced ? withTiming(next ? 1 : 0, { duration: 120 }) : withSpring(next ? 1 : 0, HIDE_SPRING));
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const show = Keyboard.addListener(showEvent, () => setHidden(true));
    const hide = Keyboard.addListener(hideEvent, () => setHidden(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [hidden, reduced]);

  return <HiddenContext.Provider value={hidden}>{children}</HiddenContext.Provider>;
}

/** The tabs drawn in the pill, in order. Every other route is reached from the menu. */
export const BAR_TABS: readonly { name: string; label: string; icon: LucideIcon }[] = [
  { name: "index", label: "Home", icon: House },
  { name: "ask", label: "Ask Kavo", icon: MessageCircle },
  { name: "changes", label: "Changes", icon: GitCompareArrows },
  { name: "websites", label: "Websites", icon: Globe },
];

/**
 * Structural subset of react-navigation's BottomTabBarProps - expo-router 57
 * vendors react-navigation internally, so the full type is not importable.
 */
interface FloatingTabBarProps {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: {
    emit: (event: {
      type: "tabPress";
      target: string;
      canPreventDefault: true;
    }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
    /**
     * Mount a tab's screen without going to it. Optional because a runtime
     * without it must lose the optimisation, not crash.
     */
    preload?: (name: string) => void;
  };
}

/** A tick of feedback: crossing into a tab mid-sweep, or a tap. */
function tick() {
  if (Platform.OS === "web") return;
  void Haptics.selectionAsync().catch(() => {
    // Haptics are a nicety; a device without a motor must not break the bar.
  });
}

/** The drag-start bump, a touch firmer so the hold registers. */
function holdTick() {
  if (Platform.OS === "web") return;
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

/** Under a finger the capsule should feel carried: stiff enough to keep up, damped not to wobble. */
const CARRY_SPRING = { damping: 28, stiffness: 520, mass: 0.6 } as const;
/** Settling onto a tab after release. */
const SETTLE_SPRING = { damping: 24, stiffness: 300, mass: 0.8 } as const;
/** How long a press must be held before it becomes a sweep. */
const HOLD_MS = 170;

/** The selected tab's icon, solid. `hole` is the colour behind it. */
function FilledIcon({ name, ink, hole }: { name: string; ink: string; hole: string }) {
  const line = { stroke: hole, strokeWidth: 1.6, fill: "none" } as const;
  const bold = { stroke: ink, strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;
  return (
    <Svg width={25} height={25} viewBox="0 0 24 24">
      {name === "index" ? (
        <>
          <Path d="M3 10a2 2 0 0 1 .7-1.53l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill={ink} stroke={ink} strokeWidth={1.6} strokeLinejoin="round" />
          <Path d="M9.2 21v-6.5a1.3 1.3 0 0 1 1.3-1.3h3a1.3 1.3 0 0 1 1.3 1.3V21z" fill={hole} />
        </>
      ) : name === "ask" ? (
        <Path d="M3 20.3l1.2-4.3A9 9 0 1 1 8 19.8z" fill={ink} stroke={ink} strokeWidth={2} strokeLinejoin="round" />
      ) : name === "changes" ? (
        <>
          <Circle cx={5} cy={6} r={3.4} fill={ink} />
          <Circle cx={19} cy={18} r={3.4} fill={ink} />
          <Path d="M12 6h5a2 2 0 0 1 2 2v7M15 9l-3-3 3-3M12 18H7a2 2 0 0 1-2-2V9M9 15l3 3-3 3" {...bold} />
        </>
      ) : (
        <>
          <Circle cx={12} cy={12} r={10.4} fill={ink} />
          <Ellipse cx={12} cy={12} rx={4.2} ry={10} {...line} />
          <Path d="M2 12h20" {...line} />
        </>
      )}
    </Svg>
  );
}

/**
 * One tab's icon. Two stacked copies: the outline at rest, and the solid one
 * that fades in as the capsule arrives - derived from the capsule's position,
 * so the icon can never outrun it.
 */
function TabIcon({
  name,
  icon: Icon,
  badge,
  index,
  itemWidth,
  capsuleX,
  capsuleOpacity,
}: {
  name: string;
  icon: LucideIcon;
  badge: number;
  index: number;
  itemWidth: number;
  capsuleX: SharedValue<number>;
  capsuleOpacity: SharedValue<number>;
}) {
  const { palette } = useTheme();
  const offset = itemOffset(index, itemWidth);
  const litStyle = useAnimatedStyle(() => {
    const lit = interpolate(
      capsuleX.get(),
      [offset - itemWidth * 0.7, offset, offset + itemWidth * 0.7],
      [0, 1, 0],
      "clamp",
    );
    return { opacity: lit * capsuleOpacity.get() };
  });
  const restStyle = useAnimatedStyle(() => {
    const lit = interpolate(
      capsuleX.get(),
      [offset - itemWidth * 0.7, offset, offset + itemWidth * 0.7],
      [0, 1, 0],
      "clamp",
    );
    return { opacity: 1 - lit * capsuleOpacity.get() };
  });
  return (
    <View style={{ width: itemWidth, height: BAR_HEIGHT, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={restStyle}>
        <Icon size={24} color={palette.inkSecondary} strokeWidth={1.8} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }, litStyle]}>
        <FilledIcon name={name} ink={palette.ink} hole={palette.capsule} />
      </Animated.View>
      <CountBadge count={badge} style={{ position: "absolute", top: 11, left: itemWidth / 2 + 5 }} />
    </View>
  );
}

export function FloatingTabBar({ state, navigation }: FloatingTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { palette } = useTheme();
  const hidden = useContext(HiddenContext);
  const shell = useAppShell();
  const reduced = useReducedMotion();

  const routes = BAR_TABS.map((tab) => ({
    ...tab,
    route: state.routes.find((r) => r.name === tab.name),
  })).filter((t): t is (typeof BAR_TABS)[number] & { route: { key: string; name: string } } => Boolean(t.route));
  const count = routes.length;
  const { pillWidth, itemWidth } = barLayout(screenWidth, count);

  const activeName = state.routes[state.index]?.name;
  // -1 on a screen that is not in the bar (Scans, Settings...): no capsule.
  const activeIndex = routes.findIndex((t) => t.name === activeName);

  const capsuleX = useSharedValue(itemOffset(Math.max(0, activeIndex), itemWidth));
  const capsuleOpacity = useSharedValue(activeIndex >= 0 ? 1 : 0);
  const activeSV = useSharedValue(activeIndex);
  const hover = useSharedValue(-1);
  const dragging = useSharedValue(0);
  // 0 at rest, 1 while a sweep holds the bar: drives the small lift of the
  // pill and capsule. Its own animated value, set when the drag starts and
  // ends, so the styles below only READ it (an animation started inside
  // useAnimatedStyle restarts every time that style re-runs).
  const lift = useSharedValue(0);

  // Follow the navigator: a tap, a screen swipe, a deep link. Borrows the
  // page transition's length and curve so capsule and page land together.
  useEffect(() => {
    activeSV.set(activeIndex);
    if (dragging.get() === 1) return;
    if (activeIndex >= 0) {
      const target = itemOffset(activeIndex, itemWidth);
      capsuleX.set(
        reduced ? target : withTiming(target, { duration: TAB_TRANSITION_MS, easing: TAB_EASING_UI }),
      );
    }
    capsuleOpacity.set(withTiming(activeIndex >= 0 ? 1 : 0, { duration: reduced ? 0 : 160 }));
  }, [activeIndex, itemWidth, reduced, activeSV, capsuleX, capsuleOpacity, dragging]);

  /**
   * Mount every tab shortly after the bar appears, so the first switch to
   * each one does not wait on its first render mid-transition. After a
   * delay, so the first screen still paints as fast as it can; preloaded
   * screens cost a render only - useLive fetches on focus.
   */
  const navigationRef = useRef(navigation);
  const routesRef = useRef(routes);
  useEffect(() => {
    navigationRef.current = navigation;
    routesRef.current = routes;
  });
  const routeNames = routes.map((t) => t.name).join(",");
  useEffect(() => {
    const timer = setTimeout(() => {
      for (const name of routeNames.split(",")) {
        try {
          navigationRef.current.preload?.(name);
        } catch {
          // Preloading is a hint; a runtime without it just stays lazy.
        }
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [routeNames]);

  /** Switch tabs. Called from the gesture worklets via scheduleOnRN. */
  const commit = useCallback((index: number) => {
    const tab = routesRef.current[index];
    if (!tab) return;
    const event = navigationRef.current.emit({
      type: "tabPress",
      target: tab.route.key,
      canPreventDefault: true,
    });
    if (!event.defaultPrevented) navigationRef.current.navigate(tab.route.name);
  }, []);

  /*
   * The compiler cannot see that .onStart/.onEnd STORE these worklets for the
   * gesture to run later on the UI thread - it sees `commit` (which reads the
   * navigation refs when CALLED, from JS, after a gesture) passed along
   * during render and assumes the worst. The alternative it would accept is
   * rebuilding the gesture whenever navigation changes, which re-attaches it
   * mid-sweep. Narrowed to this one builder.
   */
  /* eslint-disable react-hooks/refs */
  const gesture = useMemo(() => {
    /** Put the capsule back where the navigator says it is (a cancelled sweep). */
    const restWorklet = () => {
      "worklet";
      const active = activeSV.get();
      if (active >= 0) capsuleX.set(withSpring(itemOffset(active, itemWidth), SETTLE_SPRING));
      else capsuleOpacity.set(withTiming(0, { duration: 160 }));
    };

    const sweep = Gesture.Pan()
      .activateAfterLongPress(HOLD_MS)
      .onStart((e) => {
        dragging.set(1);
        if (!reduced) lift.set(withSpring(1, SETTLE_SPRING));
        const index = indexAtPoint(e.x, e.y, count, itemWidth);
        hover.set(index ?? -1);
        capsuleOpacity.set(withTiming(1, { duration: 120 }));
        const x = capsuleOffsetForFinger(e.x, count, itemWidth);
        capsuleX.set(reduced ? x : withSpring(x, CARRY_SPRING));
        scheduleOnRN(holdTick);
      })
      .onUpdate((e) => {
        const index = indexAtPoint(e.x, e.y, count, itemWidth);
        if (index === null) {
          // Off the bar: preview the cancel by returning to the real tab.
          if (hover.get() !== -1) {
            hover.set(-1);
            restWorklet();
          }
          return;
        }
        const x = capsuleOffsetForFinger(e.x, count, itemWidth);
        capsuleX.set(reduced ? x : withSpring(x, CARRY_SPRING));
        if (index !== hover.get()) {
          hover.set(index);
          scheduleOnRN(tick);
        }
      })
      .onEnd(() => {
        const index = hover.get();
        if (index >= 0) {
          const target = itemOffset(index, itemWidth);
          capsuleX.set(reduced ? target : withSpring(target, SETTLE_SPRING));
          if (index !== activeSV.get()) scheduleOnRN(commit, index);
        } else {
          restWorklet();
        }
      })
      .onFinalize(() => {
        dragging.set(0);
        hover.set(-1);
        lift.set(reduced ? 0 : withSpring(0, SETTLE_SPRING));
      });

    const tap = Gesture.Tap()
      .maxDuration(600)
      .onEnd((e, success) => {
        if (!success) return;
        const index = indexAtPoint(e.x, e.y, count, itemWidth);
        if (index === null) return;
        const target = itemOffset(index, itemWidth);
        capsuleOpacity.set(withTiming(1, { duration: 120 }));
        capsuleX.set(
          reduced ? target : withTiming(target, { duration: TAB_TRANSITION_MS, easing: TAB_EASING_UI }),
        );
        if (index !== activeSV.get()) {
          scheduleOnRN(tick);
          scheduleOnRN(commit, index);
        }
      });

    // Whichever recognises first wins: a quick tap ends before the hold
    // activates; a hold activates the sweep and cancels the tap.
    return Gesture.Race(sweep, tap);
  }, [count, itemWidth, reduced, commit, activeSV, capsuleX, capsuleOpacity, dragging, hover, lift]);
  /* eslint-enable react-hooks/refs */

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(hidden ? hidden.get() : 0, [0, 1], [0, BAR_HEIGHT + 60]) }],
  }));

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.03 * lift.get() }],
  }));

  const capsuleStyle = useAnimatedStyle(() => ({
    opacity: capsuleOpacity.get(),
    transform: [{ translateX: capsuleX.get() }, { scaleY: 1 + 0.06 * lift.get() }],
  }));

  const openChanges = shell?.overview.data?.stats.openChanges ?? 0;
  const live = scanning(shell?.overview.data ?? null);
  const onScans = activeName === "scans";
  const fadeHeight = insets.bottom + 12 + BAR_HEIGHT + 26;

  return (
    <>
    <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, right: 0, bottom: 0, height: fadeHeight }, barStyle]}>
      <LinearGradient
        colors={[`${palette.canvas}00`, `${palette.canvas}e6`, palette.canvas]}
        locations={[0, 0.6, 1]}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
    <Animated.View
      pointerEvents="box-none"
      style={[
        {
          position: "absolute",
          left: 0,
          right: 0,
          bottom: insets.bottom + 12,
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "center",
          gap: BAR_GAP,
        },
        barStyle,
      ]}
    >
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessibilityRole="tablist"
          style={[{ width: pillWidth, height: BAR_HEIGHT }, pillStyle]}
        >
          <GlassSurface radius={BAR_HEIGHT / 2} strongShadow style={StyleSheet.absoluteFill} />
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: "absolute",
                top: BAR_PADDING,
                left: 0,
                width: itemWidth,
                height: BAR_HEIGHT - BAR_PADDING * 2,
                borderRadius: (BAR_HEIGHT - BAR_PADDING * 2) / 2,
                backgroundColor: palette.capsule,
                borderWidth: 1,
                borderColor: palette.capsuleLine,
              },
              capsuleStyle,
            ]}
          />
          <View style={{ flexDirection: "row", paddingHorizontal: BAR_PADDING }}>
            {routes.map((tab, index) => (
              <View
                key={tab.route.key}
                accessible
                accessibilityRole="tab"
                accessibilityLabel={tab.name === "changes" && openChanges > 0 ? `${tab.label}, ${openChanges} open` : tab.label}
                accessibilityState={{ selected: index === activeIndex }}
                onAccessibilityTap={() => commit(index)}
              >
                <TabIcon
                  name={tab.name}
                  icon={tab.icon}
                  badge={tab.name === "changes" ? openChanges : 0}
                  index={index}
                  itemWidth={itemWidth}
                  capsuleX={capsuleX}
                  capsuleOpacity={capsuleOpacity}
                />
              </View>
            ))}
          </View>
        </Animated.View>
      </GestureDetector>

      <Pressable
        onPress={() => {
          tick();
          navigation.navigate("scans");
        }}
        accessibilityRole="button"
        accessibilityLabel={live ? "Scans, one is running" : "Scans"}
        accessibilityState={{ selected: onScans }}
        style={({ pressed }) => ({ transform: [{ scale: pressed && !reduced ? 0.94 : 1 }] })}
      >
        <GlassSurface
          radius={BAR_HEIGHT / 2}
          strongShadow
          style={{ width: BAR_HEIGHT, height: BAR_HEIGHT, alignItems: "center", justifyContent: "center" }}
        >
          {onScans ? (
            <View
              style={{
                position: "absolute",
                top: BAR_PADDING,
                left: BAR_PADDING,
                right: BAR_PADDING,
                bottom: BAR_PADDING,
                borderRadius: BAR_HEIGHT / 2,
                backgroundColor: palette.capsule,
                borderWidth: 1,
                borderColor: palette.capsuleLine,
              }}
            />
          ) : null}
          {/* In a View of its own so it stacks above the capsule. */}
          <View>
            <Radar size={24} color={onScans ? palette.ink : palette.inkSecondary} strokeWidth={onScans ? 2.3 : 1.8} />
          </View>
          {live ? (
            <View
              style={{
                position: "absolute",
                top: 15,
                right: 15,
                width: 11,
                height: 11,
                borderRadius: 6,
                borderWidth: 2,
                borderColor: onScans ? palette.capsule : palette.chrome,
                backgroundColor: palette.success,
              }}
            />
          ) : null}
        </GlassSurface>
      </Pressable>
    </Animated.View>
    </>
  );
}

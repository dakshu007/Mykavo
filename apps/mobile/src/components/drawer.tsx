/**
 * The menu: the whole screen slides aside as a rounded, dimmed card and the
 * list of everywhere you can go sits behind it.
 *
 * React Native's own Animated on the native driver moves the card, so the
 * slide never waits on JavaScript and no worklets are involved. Close it with
 * a tap on the card, a flick to the left, or Android's back button.
 */

import { usePathname, useRouter, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  ChartNoAxesColumn,
  ExternalLink,
  GitCompareArrows,
  Globe,
  History,
  House,
  LayoutGrid,
  MessageCircle,
  PenLine,
  Plus,
  Settings,
  type LucideIcon,
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Animated, BackHandler, Easing, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Directions, Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAppShell } from "@/components/app-shell";
import { KavoPal } from "@/components/kavo-pal";
import { CountBadge, Divider } from "@/components/ui";
import { UserAvatar } from "@/components/user-avatar";
import { API_BASE } from "@/lib/auth";
import { useReducedMotion } from "@/lib/reduced-motion";
import { fonts } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

const SLIDE_MS = 280;

function Item({
  icon: Icon,
  label,
  active = false,
  badge = 0,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="menuitem"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 48,
        paddingHorizontal: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: active ? palette.capsuleLine : "transparent",
        backgroundColor: active ? palette.canvas : pressed ? palette.capsule : "transparent",
      })}
    >
      <Icon size={20} color={palette.ink} strokeWidth={active ? 2.2 : 1.8} />
      <Text numberOfLines={1} style={{ flex: 1, fontFamily: active ? fonts.bodySemiBold : fonts.bodyMedium, fontSize: 16, lineHeight: 22, color: palette.ink }}>
        {label}
      </Text>
      <CountBadge count={badge} />
    </Pressable>
  );
}

function DrawerList({ width, onGo, onClose }: { width: number; onGo: (href: Href) => void; onClose: () => void }) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const shell = useAppShell();
  const me = shell?.me ?? null;
  const workspace = me?.workspaces.find((w) => w.isActive)?.name;

  return (
    <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, width, paddingTop: insets.top + 14, paddingBottom: insets.bottom + 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 22, paddingBottom: 14 }}>
        <KavoPal size={40} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3, color: palette.ink }}>MyKavo</Text>
          {workspace ? (
            <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: palette.inkSecondary }}>
              {workspace}
            </Text>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12, gap: 2 }} showsVerticalScrollIndicator={false}>
        <Item icon={House} label="Home" active={pathname === "/"} onPress={() => onGo("/")} />
        <Item icon={MessageCircle} label="Ask Kavo" active={pathname === "/ask"} onPress={() => onGo("/ask")} />
        <Item icon={GitCompareArrows} label="Changes" active={pathname === "/changes"} badge={shell?.overview.data?.stats.openChanges} onPress={() => onGo("/changes")} />
        <Item icon={Globe} label="Websites" active={pathname === "/websites"} onPress={() => onGo("/websites")} />
        <Item icon={History} label="Scan history" active={pathname === "/scans"} onPress={() => onGo("/scans")} />
        <Divider style={{ marginVertical: 10, marginHorizontal: 14, backgroundColor: palette.capsuleLine, opacity: 0.35 }} />
        <Item icon={Plus} label="Add a website" onPress={() => onGo("/website/new")} />
        {me?.aiWriter ? <Item icon={PenLine} label="AI Writer" onPress={() => onGo("/writer")} /> : null}
        <Item icon={ChartNoAxesColumn} label="Search Console" onPress={() => onGo("/search-console")} />
        {shell?.admin ? <Item icon={LayoutGrid} label="Admin" badge={shell.attention} onPress={() => onGo("/admin")} /> : null}
        <Divider style={{ marginVertical: 10, marginHorizontal: 14, backgroundColor: palette.capsuleLine, opacity: 0.35 }} />
        <Item icon={Settings} label="Settings" onPress={() => onGo("/settings")} />
        <Item
          icon={ExternalLink}
          label="Open mykavo.app"
          onPress={() => {
            onClose();
            void WebBrowser.openBrowserAsync(`${API_BASE}/dashboard`).catch(() => undefined);
          }}
        />
      </ScrollView>
      {me ? (
        <Pressable
          onPress={() => onGo("/settings")}
          accessibilityRole="button"
          accessibilityLabel="Your account"
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 22, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}
        >
          <UserAvatar name={me.user.name} image={me.user.image} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontFamily: fonts.bodyMedium, fontSize: 15, lineHeight: 20, color: palette.ink }}>
              {me.user.name}
            </Text>
            <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: palette.inkSecondary }}>
              {me.plan.name}
            </Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

export function DrawerFrame({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { palette, theme } = useTheme();
  const { width: screen } = useWindowDimensions();
  const router = useRouter();
  const reduced = useReducedMotion();
  const width = Math.min(330, Math.round(screen * 0.8));

  // 0 = shut, 1 = open. `shown` outlives `open` by the closing slide.
  const [slide] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);

  useEffect(() => {
    const animation = Animated.timing(slide, {
      toValue: open ? 1 : 0,
      duration: reduced ? 0 : SLIDE_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !open) setShown(false);
    });
    return () => animation.stop();
  }, [open, reduced, slide]);

  useEffect(() => {
    if (!open || Platform.OS === "web") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  const go = useCallback(
    (href: Href) => {
      onClose();
      router.navigate(href);
    },
    [onClose, router],
  );

  // runOnJS(true): plain callbacks on the JS thread, no worklet to go wrong.
  const flickShut = useMemo(
    () => Gesture.Fling().direction(Directions.LEFT).runOnJS(true).onStart(onClose),
    [onClose],
  );

  return (
    <View style={{ flex: 1, backgroundColor: shown ? palette.drawer : palette.canvas }}>
      {shown ? <DrawerList width={width} onGo={go} onClose={onClose} /> : null}
      <Animated.View
        importantForAccessibility={open ? "no-hide-descendants" : "auto"}
        style={{
          flex: 1,
          backgroundColor: palette.canvas,
          borderRadius: shown ? 32 : 0,
          overflow: "hidden",
          transform: [
            { translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, width] }) },
            { scale: slide.interpolate({ inputRange: [0, 1], outputRange: [1, 0.95] }) },
          ],
        }}
      >
        {children}
        {shown ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: theme === "dark" ? "#000000" : "#4a4842", opacity: slide.interpolate({ inputRange: [0, 1], outputRange: [0, 0.4] }) }]}
          />
        ) : null}
      </Animated.View>
      {/* Beside the card rather than inside it, so a screen reader can still find it. */}
      {open ? (
        <GestureDetector gesture={flickShut}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close the menu"
            style={{ position: "absolute", top: 0, bottom: 0, right: 0, left: width }}
          />
        </GestureDetector>
      ) : null}
    </View>
  );
}

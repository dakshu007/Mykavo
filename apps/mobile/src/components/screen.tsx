/**
 * Screen scaffold: safe-area padded scroll surface on the warm canvas, with
 * the floating header - round buttons either side (the menu in tab screens,
 * back everywhere else) and a centred title - and built-in pull-to-refresh
 * wiring for useLive.
 *
 * Inside the tab group it also feeds scroll offsets to the floating tab bar
 * (hide on scroll down, return on scroll up) and reserves clearance so
 * content is never trapped behind the bar.
 */

import { useRouter } from "expo-router";
import { ChevronLeft, Menu } from "lucide-react-native";
import { type ReactNode } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAppMenu } from "@/components/app-menu";
import { TAB_BAR_CLEARANCE, useTabBar } from "@/components/tab-bar";
import { slot } from "@/components/ui";
import { useReducedMotion } from "@/lib/reduced-motion";
import { fonts, type } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

/** Diameter of the floating header buttons. */
export const HEADER_BUTTON = 52;

/**
 * A large round floating button, the reference's header circles: white on
 * the cream canvas with a soft outset shadow. Pass `children` for a custom
 * glyph, or `badge` for a dot.
 */
export function HeaderButton({
  onPress,
  label,
  children,
  active = false,
}: {
  onPress: () => void;
  label: string;
  children: ReactNode;
  active?: boolean;
}) {
  const { palette, theme } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => ({
        width: HEADER_BUTTON,
        height: HEADER_BUTTON,
        borderRadius: HEADER_BUTTON / 2,
        backgroundColor: active ? palette.primary : palette.chrome,
        alignItems: "center",
        justifyContent: "center",
        boxShadow:
          theme === "dark"
            ? "0px 6px 18px rgba(0,0,0,0.45)"
            : pressed
              ? "0px 2px 8px rgba(42,36,16,0.10)"
              : "0px 6px 18px rgba(42,36,16,0.10)",
        transform: [{ scale: pressed && !reduced ? 0.95 : 1 }],
      })}
    >
      {children}
    </Pressable>
  );
}

/** The menu (tab screens) or back (everything else) circle, or nothing. */
function LeadingButton() {
  const { palette } = useTheme();
  const menu = useAppMenu();
  const router = useRouter();
  if (menu) {
    return (
      <HeaderButton onPress={menu.open} label="Open the menu">
        <Menu size={22} color={palette.ink} strokeWidth={2} />
      </HeaderButton>
    );
  }
  return (
    <HeaderButton
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
      label="Back"
    >
      <ChevronLeft size={24} color={palette.ink} strokeWidth={2} />
    </HeaderButton>
  );
}

/** The floating header row: leading circle, centred title, trailing slot. */
export function ScreenHeader({
  title,
  subtitle,
  left,
  right,
}: {
  title?: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
}) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: HEADER_BUTTON, gap: 8 }}>
      <View style={{ flex: 1, alignItems: "flex-start" }}>{left ? slot(left) : <LeadingButton />}</View>
      {title !== undefined ? (
        <View style={{ flexShrink: 1, alignItems: "center", maxWidth: "62%" }}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[type.headerTitle, { color: palette.ink, textAlign: "center" }]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.body,
                fontSize: 13,
                lineHeight: 18,
                color: palette.inkSecondary,
                textAlign: "center",
              }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={{ flex: 1, alignItems: "flex-end" }}>{slot(right)}</View>
    </View>
  );
}

export function Screen({
  title,
  subtitle,
  headerRight,
  headerLeft,
  refreshing,
  onRefresh,
  children,
  contentStyle,
  scrollable = true,
}: {
  title?: string;
  subtitle?: string;
  headerRight?: ReactNode;
  /** Replaces the menu/back circle. */
  headerLeft?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  scrollable?: boolean;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBar = useTabBar();

  const bottomPadding = tabBar ? TAB_BAR_CLEARANCE + insets.bottom : 32;

  const handleScroll = tabBar
    ? (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        tabBar.onScroll(event.nativeEvent.contentOffset.y);
      }
    : undefined;

  const header =
    title !== undefined ? (
      <View style={{ marginBottom: 12 }}>
        <ScreenHeader title={title} subtitle={subtitle} left={headerLeft} right={headerRight} />
      </View>
    ) : null;

  if (!scrollable) {
    return (
      <View
        style={[
          {
            flex: 1,
            backgroundColor: palette.canvas,
            paddingTop: insets.top + 10,
            paddingHorizontal: 18,
            paddingBottom: bottomPadding,
          },
          contentStyle,
        ]}
      >
        {header}
        {children}
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.canvas }}
      contentContainerStyle={[
        {
          paddingTop: insets.top + 10,
          paddingHorizontal: 18,
          paddingBottom: bottomPadding,
          gap: 18,
        },
        contentStyle,
      ]}
      onScroll={handleScroll}
      scrollEventThrottle={16}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing ?? false}
            onRefresh={onRefresh}
            tintColor={palette.inkSecondary}
          />
        ) : undefined
      }
    >
      {header}
      {children}
    </ScrollView>
  );
}

/**
 * Screen scaffold: content scrolls edge to edge under floating chrome - a
 * round button on the left (the menu in tab screens, back everywhere else),
 * Kavo or the title in the middle, and a small pill on the right - with a
 * soft fade at the top so nothing collides with it.
 */

import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ChevronLeft, LayoutGrid, TextAlignStart } from "lucide-react-native";
import { type ReactNode } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAppShell } from "@/components/app-shell";
import { KavoPal } from "@/components/kavo-pal";
import { TAB_BAR_CLEARANCE, useInTabs } from "@/components/tab-bar";
import { slot } from "@/components/ui";
import { UserAvatar } from "@/components/user-avatar";
import { useReducedMotion } from "@/lib/reduced-motion";
import { floatShadow, fonts, type } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

/** Diameter of the floating header buttons. */
export const HEADER_BUTTON = 48;
/** Kavo's circle, a little larger so it stands out as the way to everything. */
const AVATAR = 62;
/** Space above the chrome, under the status bar. */
const CHROME_TOP = 4;
/** Where content starts below the chrome. */
export const CHROME_HEIGHT = CHROME_TOP + AVATAR + 14;

/** A round floating button: white, with a soft shadow. */
export function HeaderButton({
  onPress,
  label,
  children,
}: {
  onPress: () => void;
  label: string;
  children: ReactNode;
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
        backgroundColor: palette.chrome,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: floatShadow(theme),
        transform: [{ scale: pressed && !reduced ? 0.94 : 1 }],
      })}
    >
      {children}
    </Pressable>
  );
}

/** Two or more actions sharing one floating pill. */
export function HeaderPill({ children }: { children: ReactNode }) {
  const { palette, theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: HEADER_BUTTON,
        borderRadius: HEADER_BUTTON / 2,
        backgroundColor: palette.chrome,
        paddingHorizontal: 5,
        boxShadow: floatShadow(theme),
      }}
    >
      {children}
    </View>
  );
}

export function HeaderPillItem({
  onPress,
  label,
  dot = false,
  children,
}: {
  onPress: () => void;
  label: string;
  /** Something is waiting behind this button. */
  dot?: boolean;
  children: ReactNode;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={dot ? `${label}, needs attention` : label}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({ width: 44, height: HEADER_BUTTON, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
    >
      {children}
      {dot ? (
        <View
          style={{
            position: "absolute",
            top: 9,
            right: 7,
            width: 11,
            height: 11,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: palette.chrome,
            backgroundColor: palette.critical,
          }}
        />
      ) : null}
    </Pressable>
  );
}

/** The menu (tab screens) or back (everything else) circle. */
function LeadingButton() {
  const { palette } = useTheme();
  const shell = useAppShell();
  const router = useRouter();
  if (shell) {
    return (
      <HeaderButton onPress={shell.openMenu} label="Open the menu">
        <TextAlignStart size={22} color={palette.ink} strokeWidth={2} />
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

/** Admin (operators only) and the account, top right of every tab. */
function AccountPill() {
  const { palette } = useTheme();
  const router = useRouter();
  const shell = useAppShell();
  if (!shell?.me) return null;
  const { user } = shell.me;
  return (
    <HeaderPill>
      {shell.admin ? (
        <HeaderPillItem onPress={() => router.push("/admin")} label="Admin" dot={shell.attention > 0}>
          <LayoutGrid size={21} color={palette.ink} strokeWidth={1.9} />
        </HeaderPillItem>
      ) : null}
      <Pressable
        onPress={() => router.push("/settings")}
        accessibilityRole="button"
        accessibilityLabel="Settings and account"
        hitSlop={6}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
      >
        <UserAvatar name={user.name} image={user.image} size={38} />
      </Pressable>
    </HeaderPill>
  );
}

/** Kavo in a white circle; tapping it opens everything Kavo is watching. */
function KavoButton({ busy }: { busy: boolean }) {
  const { palette, theme } = useTheme();
  const router = useRouter();
  const reduced = useReducedMotion();
  return (
    <Pressable
      onPress={() => router.push("/kavo")}
      accessibilityRole="button"
      accessibilityLabel="Kavo: everything at a glance"
      style={({ pressed }) => ({
        width: AVATAR,
        height: AVATAR,
        borderRadius: AVATAR / 2,
        backgroundColor: palette.chrome,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: floatShadow(theme),
        transform: [{ scale: pressed && !reduced ? 0.94 : 1 }],
      })}
    >
      <KavoPal size={42} busy={busy} />
    </Pressable>
  );
}

/**
 * The floating chrome row and the fade behind it. Absolutely positioned:
 * render it AFTER the scrolling content it floats over.
 */
export function TopChrome({
  title,
  subtitle,
  kavo = false,
  busy = false,
  left,
  right,
  centre,
}: {
  title?: string;
  subtitle?: string;
  /** Kavo instead of a title. */
  kavo?: boolean;
  busy?: boolean;
  left?: ReactNode;
  right?: ReactNode;
  /** Anything else in the middle. */
  centre?: ReactNode;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const shell = useAppShell();
  const c = palette.canvas;
  return (
    <>
      <LinearGradient
        pointerEvents="none"
        // Denser behind a title, which text must never run through.
        colors={kavo ? [`${c}f2`, `${c}b3`, `${c}00`] : [c, `${c}f5`, `${c}00`]}
        locations={kavo ? [0, 0.55, 1] : [0, 0.72, 1]}
        style={{ position: "absolute", top: 0, left: 0, right: 0, height: insets.top + CHROME_HEIGHT + 8 }}
      />
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          top: insets.top + CHROME_TOP,
          left: 16,
          right: 16,
          height: AVATAR,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <View pointerEvents="box-none" style={{ flex: 1, alignItems: "flex-start" }}>
          {left !== undefined ? slot(left) : <LeadingButton />}
        </View>
        {centre ? (
          slot(centre)
        ) : kavo ? (
          <KavoButton busy={busy} />
        ) : title !== undefined ? (
          <View pointerEvents="none" style={{ flexShrink: 1, alignItems: "center", maxWidth: "58%" }}>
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
                style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 17, color: palette.inkSecondary, textAlign: "center" }}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : null}
        <View pointerEvents="box-none" style={{ flex: 1, alignItems: "flex-end" }}>
          {right !== undefined ? slot(right) : shell ? <AccountPill /> : null}
        </View>
      </View>
    </>
  );
}

export function Screen({
  title,
  subtitle,
  kavo = false,
  headerLeft,
  headerRight,
  refreshing,
  onRefresh,
  children,
  contentStyle,
  footer,
}: {
  title?: string;
  subtitle?: string;
  /** Kavo's avatar in the header instead of a title. */
  kavo?: boolean;
  /** Instead of the menu or back circle; null for nothing. */
  headerLeft?: ReactNode;
  headerRight?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  /** Floats over the bottom of the content (add buttons, the ask pill). */
  footer?: ReactNode;
}) {
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const inTabs = useInTabs();
  const top = insets.top + CHROME_HEIGHT;
  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          {
            paddingTop: top,
            paddingHorizontal: 16,
            paddingBottom: (inTabs ? TAB_BAR_CLEARANCE : 28) + insets.bottom,
            gap: 20,
          },
          contentStyle,
        ]}
        scrollIndicatorInsets={{ top }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing ?? false}
              onRefresh={onRefresh}
              // Below the floating chrome, or the spinner hides behind it.
              progressViewOffset={top}
              tintColor={palette.inkSecondary}
              colors={[palette.ink]}
              progressBackgroundColor={palette.chrome}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
      <TopChrome title={title} subtitle={subtitle} kavo={kavo} left={headerLeft} right={headerRight} />
      {slot(footer)}
    </View>
  );
}

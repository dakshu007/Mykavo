/**
 * Bottom sheet: a rounded card that rises from the bottom over a dimmed
 * backdrop. Used for the app menu, the conversation list and the model
 * picker. Tap the backdrop or press back to close.
 *
 * The rise is a Reanimated layout animation, so it runs on the UI thread,
 * and Reanimated's default ReduceMotion.System turns it into a cut for
 * anyone who asked the OS for less motion.
 */

import { X } from "lucide-react-native";
import { type ReactNode } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fonts, type } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  scroll = true,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  /** Wrap the content in a ScrollView (off for sheets that hold their own list). */
  scroll?: boolean;
}) {
  const { palette, theme } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Animated.View
        entering={FadeIn.duration(160)}
        style={{ flex: 1, backgroundColor: theme === "dark" ? "rgba(0,0,0,0.55)" : "rgba(21,21,21,0.28)" }}
      >
        <Pressable
          style={{ flex: 1 }}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <Animated.View
          entering={SlideInDown.springify().damping(22).stiffness(220)}
          style={{
            maxHeight: "86%",
            backgroundColor: palette.canvas,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            paddingTop: 10,
            paddingBottom: insets.bottom + 16,
          }}
        >
          <View
            style={{
              alignSelf: "center",
              width: 40,
              height: 5,
              borderRadius: 3,
              backgroundColor: palette.line,
              marginBottom: 6,
            }}
          />
          {title ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingHorizontal: 22,
                paddingTop: 8,
                paddingBottom: 12,
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.h2, { color: palette.ink }]} numberOfLines={1}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text style={{ fontFamily: fonts.body, fontSize: 14, color: palette.inkSecondary }}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={8}
                style={({ pressed }) => ({
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: palette.surface,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <X size={18} color={palette.ink} />
              </Pressable>
            </View>
          ) : null}
          {scroll ? (
            <ScrollView
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8, gap: 4 }}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          ) : (
            <View style={{ paddingHorizontal: 16, flexShrink: 1 }}>{children}</View>
          )}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

/** One tappable row in a sheet: round icon tile, title, optional caption and trailing node. */
export function SheetRow({
  icon,
  title,
  caption,
  trailing,
  onPress,
  disabled = false,
  active = false,
}: {
  icon?: ReactNode;
  title: string;
  caption?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingVertical: 12,
        paddingHorizontal: 10,
        borderRadius: 20,
        backgroundColor: active ? palette.primarySoft : pressed ? palette.surface : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      {icon ? (
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            backgroundColor: active ? palette.primary : palette.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {icon}
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, color: palette.ink }} numberOfLines={1}>
          {title}
        </Text>
        {caption ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: palette.inkSecondary }} numberOfLines={2}>
            {caption}
          </Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  );
}

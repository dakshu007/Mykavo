/**
 * Bottom sheet: a rounded card that rises from the bottom over a dimmed
 * backdrop. Used for the app menu, the conversation list and the model
 * picker. Tap the backdrop or press back to close.
 *
 * The rise is React Native's own Animated on the native driver (the same
 * approach as the filter sheets, which have shipped since 1.0), NOT a
 * Reanimated layout animation: `entering` animations inside a Modal are a
 * known source of Android crashes and of sheets that never appear, because
 * the Modal hosts its content in a separate native window. With reduced
 * motion it is a cut.
 *
 * The content sits in its own GestureHandlerRootView: a Modal is a separate
 * native root on Android, and gesture-handler gestures inside it do nothing
 * (or throw) without one.
 */

import { X } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { slot } from "@/components/ui";
import { useReducedMotion } from "@/lib/reduced-motion";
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
  const { height: windowHeight } = useWindowDimensions();
  const reduced = useReducedMotion();
  // 0 = off screen, 1 = up. useState rather than a ref read during render.
  const [rise] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!visible) {
      rise.setValue(0);
      return;
    }
    if (reduced) {
      rise.setValue(1);
      return;
    }
    rise.setValue(0);
    const animation = Animated.timing(rise, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [visible, reduced, rise]);

  const backdropOpacity = rise.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] });
  const cardTranslate = rise.interpolate({ inputRange: [0, 1], outputRange: [Math.max(400, windowHeight * 0.6), 0] });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: backdropOpacity,
            backgroundColor: theme === "dark" ? "rgba(0,0,0,0.55)" : "rgba(21,21,21,0.28)",
          }}
        />
        <Pressable
          style={{ flex: 1 }}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <Animated.View
          style={{
            maxHeight: "86%",
            backgroundColor: palette.canvas,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            paddingTop: 10,
            paddingBottom: insets.bottom + 16,
            transform: [{ translateY: cardTranslate }],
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
      </GestureHandlerRootView>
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
          {slot(icon)}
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
      {slot(trailing, { fontFamily: fonts.bodyMedium, fontSize: 14, color: palette.inkSecondary })}
    </Pressable>
  );
}

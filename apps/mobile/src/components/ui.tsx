/**
 * Core UI primitives - the React Native counterpart of the web dashboard's
 * ui/card.tsx, ui/button.tsx and ui/badge.tsx. Every color flows through the
 * fx palette; never hardcode colors in screens.
 */

import { LinearGradient } from "expo-linear-gradient";
import { type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";

import { useReducedMotion } from "@/lib/reduced-motion";
import { useTheme } from "@/lib/theme-context";
import { cardShadow, radius, type, fonts } from "@/lib/theme";

/* ------------------------------ text ------------------------------------- */

/**
 * A slot that may receive a string: wrapped in <Text>, because a bare string
 * or number inside a View is a fatal error in Android release builds (and
 * silently fine on the web preview, which is how such bugs ship). Elements
 * pass through untouched. Use it for every ReactNode prop drawn in a View.
 */
export function slot(node: ReactNode, style?: StyleProp<TextStyle>): ReactNode {
  if (typeof node === "string" || typeof node === "number") {
    return node === "" ? null : <Text style={style}>{node}</Text>;
  }
  return node;
}

interface TextProps {
  children: ReactNode;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}

export function Heading({ children, color, style, numberOfLines }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[type.h1, { color: color ?? palette.ink }, style]}>
      {children}
    </Text>
  );
}

export function SectionTitle({ children, color, style, numberOfLines }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[type.h3, { color: color ?? palette.ink }, style]}>
      {children}
    </Text>
  );
}

export function CardTitle({ children, color, style, numberOfLines }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[type.cardTitle, { color: color ?? palette.ink }, style]}
    >
      {children}
    </Text>
  );
}

export function Body({ children, color, style, numberOfLines }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[type.body, { color: color ?? palette.ink }, style]}>
      {children}
    </Text>
  );
}

export function Small({ children, color, style, numberOfLines }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[type.small, { color: color ?? palette.inkSecondary }, style]}
    >
      {children}
    </Text>
  );
}

/** 11px uppercase tracked label - the web `label-micro` utility. */
export function MicroLabel({ children, color, style }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text style={[type.micro, { color: color ?? palette.inkFaint, textTransform: "uppercase" }, style]}>
      {children}
    </Text>
  );
}

/** Mono text for URLs, paths, HTTP statuses, hashes. */
export function Mono({ children, color, style, numberOfLines }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[type.mono, { color: color ?? palette.inkSecondary }, style]}
    >
      {children}
    </Text>
  );
}

/* ------------------------------ surfaces ---------------------------------- */

export function Card({
  children,
  style,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  const { palette, theme } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: palette.card,
          borderRadius: radius.card,
          padding: padded ? 20 : 0,
          overflow: padded ? undefined : "hidden",
        },
        cardShadow(theme),
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Stat tile: micro label on top, large value, optional caption + gradient. */
export function StatTile({
  label,
  value,
  caption,
  gradient,
  style,
}: {
  label: string;
  value: string | number;
  caption?: ReactNode;
  gradient?: [string, string, string];
  style?: StyleProp<ViewStyle>;
}) {
  const { palette, theme } = useTheme();
  const inner = (
    <View style={{ padding: 16, gap: 10, minHeight: 96, justifyContent: "space-between" }}>
      <MicroLabel color={gradient && theme === "light" ? "#16181d99" : undefined}>
        {label}
      </MicroLabel>
      <View style={{ gap: 2 }}>
        <Text
          style={{
            fontFamily: fonts.bodySemiBold,
            fontSize: 26,
            lineHeight: 32,
            color: palette.ink,
          }}
        >
          {value}
        </Text>
        {caption ? <View>{slot(caption, [type.small, { color: palette.inkSecondary }])}</View> : null}
      </View>
    </View>
  );

  if (gradient) {
    return (
      <LinearGradient
        colors={gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[{ borderRadius: radius.tile, flex: 1 }, cardShadow(theme), style]}
      >
        {inner}
      </LinearGradient>
    );
  }
  return (
    <View
      style={[
        { backgroundColor: palette.card, borderRadius: radius.tile, flex: 1 },
        cardShadow(theme),
        style,
      ]}
    >
      {inner}
    </View>
  );
}

/**
 * Large page title, left-aligned under the floating header (the reference's
 * "All tasks"). Optional trailing node for a small action.
 */
export function LargeTitle({ children, trailing }: { children: string; trailing?: ReactNode }) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4 }}>
      <Text accessibilityRole="header" style={[type.display, { color: palette.ink, flex: 1 }]} numberOfLines={2}>
        {children}
      </Text>
      {slot(trailing)}
    </View>
  );
}

/**
 * Rounded-square thumbnail for list rows: a tinted tile with an icon or a
 * letter. `tone` picks a status tint so a row can say "critical" at a glance.
 */
export function Thumb({
  children,
  tone = "neutral",
  size = 56,
}: {
  children: ReactNode;
  tone?: "neutral" | "gold" | "critical" | "warning" | "success" | "ink";
  size?: number;
}) {
  const { palette } = useTheme();
  const bg: Record<typeof tone, string> = {
    neutral: palette.surface,
    gold: palette.primarySoft,
    critical: palette.criticalSoft,
    warning: palette.warningSoft,
    success: palette.successSoft,
    ink: palette.ink,
  };
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius.thumb,
        backgroundColor: bg[tone],
        borderWidth: tone === "neutral" ? 1 : 0,
        borderColor: palette.line,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {slot(children, { fontFamily: fonts.headingSemiBold, fontSize: 20, color: palette.ink })}
    </View>
  );
}

/**
 * A list row in the reference style: thumbnail, a large title, one line of
 * quiet metadata, and an optional trailing node. No card around it - rows
 * sit straight on the canvas with generous spacing.
 */
export function ListRow({
  thumb,
  title,
  meta,
  below,
  trailing,
  onPress,
  accessibilityLabel,
}: {
  thumb?: ReactNode;
  title: string;
  meta?: ReactNode;
  /** Extra content under the meta line (chips, badges). */
  below?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 16,
        paddingVertical: 12,
        paddingHorizontal: 4,
        borderRadius: 20,
        backgroundColor: pressed ? palette.surface : "transparent",
        transform: [{ scale: pressed && !reducedMotion ? 0.99 : 1 }],
      })}
    >
      {slot(thumb)}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 18, lineHeight: 24, color: palette.ink }} numberOfLines={1}>
          {title}
        </Text>
        {typeof meta === "string" || typeof meta === "number" ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: palette.inkSecondary }} numberOfLines={1}>
            {meta}
          </Text>
        ) : (
          meta
        )}
        {slot(below, { fontFamily: fonts.body, fontSize: 14, color: palette.inkSecondary })}
      </View>
      {slot(trailing, { fontFamily: fonts.body, fontSize: 14, color: palette.inkFaint })}
    </Pressable>
  );
}

/** The big round floating action button (bottom right, above the bar). */
export function Fab({
  onPress,
  label,
  children,
  bottom,
}: {
  onPress: () => void;
  label: string;
  children: ReactNode;
  bottom: number;
}) {
  const { palette, theme } = useTheme();
  const reducedMotion = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        position: "absolute",
        right: 18,
        bottom,
        width: 68,
        height: 68,
        borderRadius: 34,
        backgroundColor: palette.primary,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: theme === "dark" ? "0px 10px 26px rgba(0,0,0,0.55)" : "0px 10px 26px rgba(122,92,0,0.30)",
        transform: [{ scale: pressed && !reducedMotion ? 0.94 : 1 }],
      })}
    >
      {children}
    </Pressable>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { palette } = useTheme();
  return <View style={[{ height: 1, backgroundColor: palette.line }, style]} />;
}

/* ------------------------------ buttons ----------------------------------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "dark" | "danger";
type ButtonSize = "sm" | "md" | "lg";

/** Resting shadow per variant - ink-tinted, stronger on the filled buttons. */
function elevation(theme: "light" | "dark", variant: ButtonVariant) {
  const strong = variant === "primary" || variant === "dark";
  return {
    shadowColor: "#151515",
    shadowOpacity: theme === "dark" ? (strong ? 0.5 : 0.3) : strong ? 0.16 : 0.06,
    shadowRadius: strong ? 8 : 3,
    shadowOffset: { width: 0, height: strong ? 2 : 1 },
    elevation: strong ? 3 : 1,
  } as const;
}

export function Button({
  title,
  onPress,
  variant = "primary",
  size = "md",
  disabled = false,
  loading = false,
  icon,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette, theme } = useTheme();
  const reducedMotion = useReducedMotion();

  const height = size === "sm" ? 38 : size === "md" ? 48 : 54;
  const paddingHorizontal = size === "sm" ? 16 : size === "md" ? 22 : 28;
  const fontSize = size === "sm" ? 14 : size === "md" ? 15 : 16;

  const colors: Record<ButtonVariant, { bg: string; text: string; border?: string }> = {
    primary: { bg: palette.primary, text: palette.primaryContrast },
    secondary: { bg: palette.card, text: palette.ink, border: palette.line },
    ghost: { bg: "transparent", text: palette.inkSecondary },
    dark: { bg: palette.ink, text: palette.inkInverse },
    danger: { bg: palette.criticalSoft, text: palette.criticalStrong },
  };
  const c = colors[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        {
          height,
          paddingHorizontal,
          borderRadius: radius.pill,
          backgroundColor: c.bg,
          borderWidth: c.border ? 1 : 0,
          borderColor: c.border,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: disabled || loading ? 0.5 : 1,
          // The shadow is ink-tinted, never gold-tinted: a gold glow under a
          // gold button reads as a blur. It collapses on press so the button
          // feels pressed rather than merely recoloured - and holds still for
          // anyone who asked for reduced motion.
          ...(variant === "ghost" || disabled || loading
            ? null
            : pressed
              ? { shadowOpacity: 0, elevation: 0 }
              : elevation(theme, variant)),
          ...(pressed && !reducedMotion ? { transform: [{ scale: 0.985 }] } : null),
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={c.text} />
      ) : (
        <>
          {icon}
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize, color: c.text }}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

/** Rounded filter/count pill (web ui/badge.tsx Pill). */
export function Pill({
  label,
  active = false,
  onPress,
  style,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette, theme } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [
        {
          borderRadius: radius.pill,
          backgroundColor: active ? palette.ink : palette.card,
          paddingHorizontal: 16,
          paddingVertical: 9,
          borderWidth: active ? 0 : 1,
          borderColor: palette.line,
          opacity: pressed ? 0.85 : 1,
        },
        active ? cardShadow(theme) : null,
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: fonts.bodyMedium,
          fontSize: 14,
          color: active ? palette.inkInverse : palette.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/* ------------------------------ inputs ------------------------------------ */

/** Labeled text field on the fx palette (the dashboard's input pattern). */
export function Field({
  label,
  hint,
  value,
  onChangeText,
  placeholder,
  autoFocus,
  autoCapitalize = "none",
  keyboardType,
  mono = false,
  onSubmitEditing,
  returnKeyType,
}: {
  label: string;
  hint?: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  autoCapitalize?: "none" | "sentences" | "words";
  keyboardType?: "default" | "url" | "email-address";
  mono?: boolean;
  onSubmitEditing?: () => void;
  returnKeyType?: "done" | "go" | "next";
}) {
  const { palette } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, color: palette.ink }}>
          {label}
        </Text>
        {hint ? <Small color={palette.inkFaint}>{hint}</Small> : null}
      </View>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.inkFaint}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        autoFocus={autoFocus}
        keyboardType={keyboardType}
        onSubmitEditing={onSubmitEditing}
        returnKeyType={returnKeyType}
        style={{
          height: 52,
          borderWidth: 1,
          borderColor: palette.line,
          borderRadius: radius.field,
          backgroundColor: palette.card,
          paddingHorizontal: 16,
          fontSize: 16,
          fontFamily: mono ? fonts.mono : fonts.body,
          color: palette.ink,
        }}
      />
    </View>
  );
}

/** Tappable row with a checkbox - the page-selection pattern. */
export function CheckRow({
  checked,
  onToggle,
  title,
  subtitle,
  disabled = false,
}: {
  checked: boolean;
  onToggle: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  disabled?: boolean;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: checked ? 0 : 1.5,
          borderColor: palette.line,
          backgroundColor: checked ? palette.primary : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked ? (
          <Text
            style={{
              fontFamily: fonts.bodyBold,
              fontSize: 13,
              lineHeight: 16,
              color: palette.primaryContrast,
            }}
          >
            {"\u2713"}
          </Text>
        ) : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        {typeof title === "string" || typeof title === "number" ? <CardTitle numberOfLines={1}>{title}</CardTitle> : title}
        {typeof subtitle === "string" || typeof subtitle === "number" ? <Small numberOfLines={1}>{subtitle}</Small> : subtitle}
      </View>
    </Pressable>
  );
}

/* ------------------------------ states ------------------------------------ */

export function EmptyState({
  title,
  message,
  action,
}: {
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  const { palette } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 8, paddingVertical: 40, paddingHorizontal: 24 }}>
      <CardTitle>{title}</CardTitle>
      {message ? (
        <Small style={{ textAlign: "center" }} color={palette.inkSecondary}>
          {message}
        </Small>
      ) : null}
      {action ? <View style={{ marginTop: 8 }}>{slot(action)}</View> : null}
    </View>
  );
}

export function LoadingState() {
  const { palette } = useTheme();
  return (
    <View style={{ paddingVertical: 48, alignItems: "center" }}>
      <ActivityIndicator color={palette.accent} />
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { palette } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 12, paddingVertical: 40, paddingHorizontal: 24 }}>
      <CardTitle color={palette.criticalStrong}>Something went wrong</CardTitle>
      <Small style={{ textAlign: "center" }}>{message}</Small>
      {onRetry ? <Button title="Try again" variant="secondary" size="sm" onPress={onRetry} /> : null}
    </View>
  );
}

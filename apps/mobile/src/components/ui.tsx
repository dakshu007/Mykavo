/**
 * Core UI primitives - the React Native counterpart of the web dashboard's
 * ui/card.tsx, ui/button.tsx and ui/badge.tsx. Every color flows through the
 * fx palette; never hardcode colors in screens.
 */

import { ChevronDown, ChevronRight, ExternalLink, Search, X, type LucideIcon } from "lucide-react-native";
import { Children, Fragment, isValidElement, useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";

import { useReducedMotion } from "@/lib/reduced-motion";
import { useTheme } from "@/lib/theme-context";
import { floatShadow, radius, type, fonts } from "@/lib/theme";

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

/** Small quiet label in sentence case, for the line above a value or a group. */
export function MicroLabel({ children, color, style }: TextProps) {
  const { palette } = useTheme();
  return (
    <Text style={[type.micro, { color: color ?? palette.inkSecondary }, style]}>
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
  list = false,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  /** Holds rows that bring their own vertical space. */
  list?: boolean;
}) {
  const { palette } = useTheme();
  return (
    <View
      style={[
        {
          backgroundColor: palette.card,
          borderRadius: radius.card,
          padding: padded ? 18 : 0,
          paddingVertical: padded ? (list ? 6 : 18) : 0,
          overflow: padded ? undefined : "hidden",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Stat tile: a big number with its quiet label underneath. */
export function StatTile({
  label,
  value,
  caption,
  onPress,
  tone,
  style,
}: {
  label: string;
  value: string | number;
  caption?: ReactNode;
  onPress?: () => void;
  /** Colour of the number, for one that needs attention. */
  tone?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [
        {
          backgroundColor: palette.card,
          borderRadius: radius.card,
          flex: 1,
          paddingHorizontal: 16,
          paddingVertical: 14,
          gap: 2,
          opacity: pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={{ fontFamily: fonts.bodySemiBold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4, color: tone ?? palette.ink }}
      >
        {value}
      </Text>
      <Small numberOfLines={1}>{label}</Small>
      {caption ? <View>{slot(caption, [type.small, { color: palette.inkFaint }])}</View> : null}
    </Pressable>
  );
}

/**
 * A labelled group: the small grey label sits outside the card, an optional
 * action to its right, and an optional footnote under it.
 */
export function Section({
  title,
  action,
  footnote,
  children,
}: {
  title?: string;
  action?: { label: string; onPress: () => void };
  footnote?: string;
  children: ReactNode;
}) {
  const { palette } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {title ? (
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 20 }}>
          <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20, color: palette.inkSecondary }}>
            {title}
          </Text>
          {action ? (
            <Pressable onPress={action.onPress} hitSlop={12} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20, color: palette.inkSecondary }}>{action.label}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {children}
      {footnote ? <Small style={{ paddingHorizontal: 6, fontSize: 13, lineHeight: 18 }}>{footnote}</Small> : null}
    </View>
  );
}

/** A Section whose content folds away when its title is tapped. */
export function FoldSection({
  title,
  count,
  initiallyOpen = true,
  children,
}: {
  title: string;
  count?: number;
  initiallyOpen?: boolean;
  children: ReactNode;
}) {
  const { palette } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(initiallyOpen);
  const [turn] = useState(() => new Animated.Value(initiallyOpen ? 1 : 0));
  useEffect(() => {
    if (reduced) {
      turn.setValue(open ? 1 : 0);
      return;
    }
    const animation = Animated.timing(turn, { toValue: open ? 1 : 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [open, reduced, turn]);
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 6, alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 20, color: palette.inkSecondary }}>
          {count === undefined ? title : `${title} · ${count}`}
        </Text>
        <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["-90deg", "0deg"] }) }] }}>
          <ChevronDown size={15} color={palette.inkSecondary} />
        </Animated.View>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/** A white card of rows with thin inset lines between them. */
export function Group({ children, inset = 52 }: { children: ReactNode; inset?: number }) {
  const items = Children.toArray(children).filter((c) => isValidElement(c));
  if (items.length === 0) return null;
  return (
    <Card padded={false}>
      {items.map((child, i) => (
        <Fragment key={isValidElement(child) && child.key !== null ? child.key : i}>
          {i > 0 ? <Divider style={{ marginLeft: inset, marginRight: 16 }} /> : null}
          {child}
        </Fragment>
      ))}
    </Card>
  );
}

/**
 * One row of a Group: a bare line icon, a title, an optional quiet second
 * line, and a value, switch or chevron at the end.
 */
export function Row({
  icon: Icon,
  leading,
  title,
  caption,
  captionLines = 2,
  value,
  trailing,
  onPress,
  external = false,
  tone,
  disabled = false,
  accessibilityLabel,
}: {
  icon?: LucideIcon;
  /** Instead of an icon: a status ring, a letter, an avatar. */
  leading?: ReactNode;
  title: string;
  caption?: ReactNode;
  captionLines?: number;
  value?: string | number;
  trailing?: ReactNode;
  onPress?: () => void;
  /** Opens the browser: a different glyph at the end. */
  external?: boolean;
  /** Text and icon colour (sign out). */
  tone?: string;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  const { palette } = useTheme();
  const colour = tone ?? palette.ink;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 54,
        paddingHorizontal: 18,
        paddingVertical: 12,
        backgroundColor: pressed ? palette.surface : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      {Icon ? <Icon size={20} color={colour} strokeWidth={1.8} /> : slot(leading)}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: colour }}>
          {title}
        </Text>
        {typeof caption === "string" || typeof caption === "number" ? (
          <Text numberOfLines={captionLines} style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: palette.inkSecondary }}>
            {caption}
          </Text>
        ) : (
          caption
        )}
      </View>
      {value !== undefined ? (
        <Text numberOfLines={1} style={{ maxWidth: "46%", fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: palette.inkSecondary }}>
          {value}
        </Text>
      ) : null}
      {trailing !== undefined ? (
        slot(trailing, { fontFamily: fonts.body, fontSize: 14, color: palette.inkSecondary })
      ) : onPress && !tone ? (
        external ? (
          <ExternalLink size={16} color={palette.inkFaint} strokeWidth={1.8} />
        ) : (
          <ChevronRight size={18} color={palette.inkFaint} strokeWidth={1.8} />
        )
      ) : null}
    </Pressable>
  );
}

/** A small count: ink on yellow, the app's one loud colour. */
export function CountBadge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  const { palette } = useTheme();
  if (count <= 0) return null;
  return (
    <View
      style={[
        {
          minWidth: 20,
          height: 20,
          borderRadius: 10,
          paddingHorizontal: 5,
          backgroundColor: palette.primary,
          alignItems: "center",
          justifyContent: "center",
        },
        style,
      ]}
    >
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bodyBold, fontSize: 11.5, lineHeight: 15, color: palette.primaryContrast }}>
        {count > 99 ? "99+" : count}
      </Text>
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
 * Round thumbnail for list rows: a softly tinted circle with an icon or a
 * letter. `tone` picks a status tint so a row can say "critical" at a glance.
 */
export function Thumb({
  children,
  tone = "neutral",
  size = 44,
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
        borderRadius: size / 2,
        backgroundColor: bg[tone],
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {slot(children, { fontFamily: fonts.headingSemiBold, fontSize: 20, color: palette.ink })}
    </View>
  );
}

/**
 * A roomier row for lists of things (websites, changes): thumbnail, title,
 * one line of quiet metadata, and an optional trailing node. Lives in a Group.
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
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingVertical: 14,
        paddingHorizontal: 16,
        backgroundColor: pressed ? palette.surface : "transparent",
      })}
    >
      {slot(thumb)}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 22, color: palette.ink }} numberOfLines={1}>
          {title}
        </Text>
        {typeof meta === "string" || typeof meta === "number" ? (
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: palette.inkSecondary }} numberOfLines={1}>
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
        width: 60,
        height: 60,
        borderRadius: 30,
        backgroundColor: palette.primary,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: floatShadow(theme, true),
        transform: [{ scale: pressed && !reducedMotion ? 0.94 : 1 }],
      })}
    >
      {children}
    </Pressable>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { palette } = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth * 2, backgroundColor: palette.line }, style]} />;
}

/* ------------------------------ buttons ----------------------------------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "dark" | "danger";
type ButtonSize = "sm" | "md" | "lg";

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
  const { palette } = useTheme();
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
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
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
          ...(pressed && variant !== "ghost" ? { opacity: 0.85 } : null),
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
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => [
        {
          borderRadius: radius.pill,
          backgroundColor: active ? palette.ink : palette.card,
          paddingHorizontal: 16,
          paddingVertical: 9,
          opacity: pressed ? 0.85 : 1,
        },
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
  multiline = false,
  maxLength,
  editable = true,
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
  /** A few lines tall, growing with the text. */
  multiline?: boolean;
  maxLength?: number;
  editable?: boolean;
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
        multiline={multiline}
        maxLength={maxLength}
        editable={editable}
        accessibilityLabel={label}
        style={{
          ...(multiline ? { minHeight: 104, paddingVertical: 14, textAlignVertical: "top" as const } : { height: 52 }),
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
      accessibilityRole="checkbox" accessibilityState={{ checked, disabled }}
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

/** The app's one switch: ink when on. */
export function Toggle({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  const { palette } = useTheme();
  const thumb = value ? palette.inkInverse : "#ffffff";
  return (
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
      accessibilityLabel={accessibilityLabel}
      trackColor={{ false: palette.toggleOff, true: palette.ink }}
      thumbColor={thumb}
      ios_backgroundColor={palette.toggleOff}
      {...({ activeThumbColor: thumb } as object)}
    />
  );
}

/** The rounded search box used by Settings, Admin and long lists. */
export function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, height: 46, borderRadius: 23, backgroundColor: palette.surface, paddingHorizontal: 16 }}>
      <Search size={18} color={palette.inkSecondary} strokeWidth={1.9} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={palette.inkFaint}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel={placeholder}
        style={{ flex: 1, height: 46, padding: 0, fontFamily: fonts.body, fontSize: 16, color: palette.ink }}
      />
      {value ? (
        <Pressable onPress={() => onChange("")} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear the search">
          <X size={18} color={palette.inkSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

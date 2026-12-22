/**
 * The Ask Kavo composer, styled after the reference: one rounded glass pill
 * holding the model chip, a text box that grows with the text, and a round
 * dark button - Send, or Stop while Kavo is answering. An "editing your last
 * question" strip sits above it when an edit is in progress.
 *
 * No microphone: Expo SDK 57 has no speech-to-text without adding a native
 * module, so dictation stays with the keyboard's own mic key.
 */

import { ArrowUp, ChevronDown, Pencil, Square, X } from "lucide-react-native";
import { forwardRef } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { GlassSurface } from "@/components/glass";
import { useReducedMotion } from "@/lib/reduced-motion";
import { fonts, radius } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

const MAX_CHARS = 4000;

export const Composer = forwardRef<
  TextInput,
  {
    value: string;
    onChange: (value: string) => void;
    onSend: () => void;
    onStop: () => void;
    busy: boolean;
    editing: boolean;
    onCancelEdit: () => void;
    modelName: string;
    onModel: () => void;
    placeholder: string;
  }
>(function Composer({ value, onChange, onSend, onStop, busy, editing, onCancelEdit, modelName, onModel, placeholder }, ref) {
  const { palette, theme } = useTheme();
  const reduced = useReducedMotion();
  const canSend = value.trim().length > 0 && !busy;

  return (
    <View style={{ gap: 8 }}>
      {editing ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            borderRadius: radius.field,
            backgroundColor: palette.primarySoft,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <Pencil size={14} color={palette.ink} />
          <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, color: palette.ink }}>
            Editing your last question. Sending replaces it and its answer.
          </Text>
          <Pressable onPress={onCancelEdit} accessibilityRole="button" accessibilityLabel="Cancel the edit" hitSlop={8}>
            <X size={16} color={palette.ink} />
          </Pressable>
        </View>
      ) : null}

      <GlassSurface radius={30} strongShadow style={{ flexDirection: "row", alignItems: "flex-end", paddingLeft: 8, paddingRight: 7, paddingVertical: 7, gap: 6 }}>
        <Pressable
          onPress={onModel}
          accessibilityRole="button"
          accessibilityLabel={`Model: ${modelName}. Change model`}
          style={({ pressed }) => ({
            height: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 12,
            borderRadius: 22,
            backgroundColor: pressed ? palette.line : palette.surface,
          })}
        >
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, color: palette.ink }} numberOfLines={1}>
            {modelName}
          </Text>
          <ChevronDown size={14} color={palette.inkSecondary} />
        </Pressable>

        <TextInput
          ref={ref}
          value={value}
          onChangeText={(text) => onChange(text.slice(0, MAX_CHARS))}
          placeholder={placeholder}
          placeholderTextColor={palette.inkFaint}
          multiline
          maxLength={MAX_CHARS}
          textAlignVertical="center"
          accessibilityLabel="Ask Kavo"
          keyboardAppearance={theme}
          style={{
            flex: 1,
            minHeight: 44,
            maxHeight: 140,
            paddingHorizontal: 6,
            paddingTop: 11,
            paddingBottom: 11,
            fontFamily: fonts.body,
            fontSize: 17,
            lineHeight: 22,
            color: palette.ink,
          }}
        />

        <Pressable
          onPress={busy ? onStop : onSend}
          disabled={!busy && !canSend}
          accessibilityRole="button"
          accessibilityLabel={busy ? "Stop the answer" : "Send"}
          style={({ pressed }) => ({
            width: 46,
            height: 46,
            borderRadius: 23,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: busy || canSend ? palette.ink : palette.surface,
            transform: [{ scale: pressed && !reduced ? 0.92 : 1 }],
          })}
        >
          {busy ? (
            <Square size={15} color={palette.inkInverse} fill={palette.inkInverse} />
          ) : (
            <ArrowUp size={22} color={canSend ? palette.inkInverse : palette.inkFaint} strokeWidth={2.4} />
          )}
        </Pressable>
      </GlassSurface>
    </View>
  );
});

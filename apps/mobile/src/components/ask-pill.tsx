/** Looks like the chat box and opens the chat: one tap from anywhere to a question. */

import { LinearGradient } from "expo-linear-gradient";
import { ArrowUp } from "lucide-react-native";
import { Pressable, Text, View } from "react-native";

import { GlassSurface } from "@/components/glass";
import { KavoPal } from "@/components/kavo-pal";
import { useReducedMotion } from "@/lib/reduced-motion";
import { fonts } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import { useGoToTab } from "@/lib/use-go-to-tab";

export const ASK_PILL_HEIGHT = 56;

export function AskPill({ placeholder = "Message Kavo", bottom }: { placeholder?: string; bottom: number }) {
  const { palette } = useTheme();
  const goToTab = useGoToTab();
  const reduced = useReducedMotion();
  return (
    <>
    <LinearGradient
      pointerEvents="none"
      colors={[`${palette.canvas}00`, `${palette.canvas}f2`, palette.canvas]}
      locations={[0, 0.5, 1]}
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: bottom + ASK_PILL_HEIGHT + 34 }}
    />
    <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 16, bottom, alignItems: "center" }}>
      <Pressable
        onPress={() => goToTab({ pathname: "/ask", params: { focus: "1" } })}
        accessibilityRole="button"
        accessibilityLabel={placeholder}
        style={({ pressed }) => ({ width: "100%", maxWidth: 494, transform: [{ scale: pressed && !reduced ? 0.985 : 1 }] })}
      >
        <GlassSurface
          radius={ASK_PILL_HEIGHT / 2}
          strongShadow
          style={{ height: ASK_PILL_HEIGHT, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 7 }}
        >
          <KavoPal size={28} still />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.body, fontSize: 16, color: palette.inkFaint }}>
            {placeholder}
          </Text>
          <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: palette.ink }}>
            <ArrowUp size={20} color={palette.inkInverse} strokeWidth={2.2} />
          </View>
        </GlassSurface>
      </Pressable>
    </View>
    </>
  );
}

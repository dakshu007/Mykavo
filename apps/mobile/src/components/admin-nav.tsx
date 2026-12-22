/**
 * The row of admin tools at the top of every operator screen: see where you
 * are, and jump to any other tool without going back first.
 */

import { useRouter } from "expo-router";
import {
  Activity,
  Gauge,
  LayoutGrid,
  MailQuestion,
  Megaphone,
  PenLine,
  Radar,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react-native";
import { Pressable, ScrollView, Text } from "react-native";

import { api } from "@/lib/api";
import { adminToolsFor, type AdminToolId } from "@/lib/admin-tools";
import { useLive } from "@/lib/live";
import { fonts } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

export const ADMIN_ICONS: Record<AdminToolId, LucideIcon> = {
  command: Radar,
  infrastructure: Gauge,
  users: Users,
  tracking: Activity,
  "app-requests": MailQuestion,
  "email-marketing": Megaphone,
  automations: Workflow,
  blog: PenLine,
};

export function AdminNav({ current }: { current: AdminToolId }) {
  const { palette } = useTheme();
  const router = useRouter();
  const { data: me } = useLive(api.me, [], { interval: 0, cache: "me" });
  const tools = adminToolsFor(me?.admin);
  if (tools.length < 2) return null;
  // The current tool first, so it is never scrolled out of sight.
  const ordered = [...tools.filter((t) => t.id === current), ...tools.filter((t) => t.id !== current)];

  const chip = (key: string, label: string, Icon: LucideIcon, active: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={onPress}
      disabled={active}
      accessibilityRole="button"
      accessibilityLabel={active ? `${label}, current` : `Go to ${label}`}
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 7,
        height: 38,
        paddingHorizontal: 13,
        borderRadius: 19,
        borderWidth: 1,
        borderColor: active ? palette.capsuleLine : "transparent",
        backgroundColor: active ? palette.capsule : palette.card,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon size={16} color={active ? palette.ink : palette.inkSecondary} strokeWidth={active ? 2.2 : 1.8} />
      <Text style={{ fontFamily: active ? fonts.bodySemiBold : fonts.bodyMedium, fontSize: 14, color: active ? palette.ink : palette.inkSecondary }}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}>
      {chip("hub", "All", LayoutGrid, false, () => router.dismissTo("/admin"))}
      {ordered.map((t) =>
        // replace: hopping between tools never piles screens up behind Back.
        chip(t.id, t.title, ADMIN_ICONS[t.id], t.id === current, () => router.replace(t.href)),
      )}
    </ScrollView>
  );
}

/**
 * Ask Kavo's two sheets:
 *   - ModelSheet: the models the plan allows, and the locked ones with the
 *     plan that unlocks them (the server refuses a locked model anyway).
 *   - ChatsSheet: conversations kept on this phone (pinned first), the
 *     question allowance, and the connected services. Connecting a service
 *     takes an access token and a few fields, which is done on the web.
 */

import * as WebBrowser from "expo-web-browser";
import { Check, EllipsisVertical, Lock, MessageCircle, Pin, Plug, SquarePen } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";

import { Sheet, SheetRow } from "@/components/sheet";
import { askApi } from "@/lib/ask/client";
import { modelHint, planBadge, quotaLabel } from "@/lib/ask/thread";
import type { AskMeta, ConnectionsResponse, LocalConversationMeta, ModelInfo } from "@/lib/ask/types";
import { API_BASE } from "@/lib/auth";
import { timeAgo } from "@/lib/format";
import { fonts, gold, radius } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

function PlanTag({ label }: { label: string }) {
  const { palette } = useTheme();
  return (
    <View style={{ borderRadius: radius.pill, backgroundColor: palette.primarySoft, paddingHorizontal: 9, paddingVertical: 3 }}>
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 12, color: palette.accent }}>{label}</Text>
    </View>
  );
}

export function ModelSheet({
  visible,
  onClose,
  models,
  model,
  onPick,
  meta,
}: {
  visible: boolean;
  onClose: () => void;
  models: ModelInfo;
  model: string;
  onPick: (id: string) => void;
  meta: AskMeta | null;
}) {
  const { palette } = useTheme();
  const [lockedNote, setLockedNote] = useState<string | null>(null);
  return (
    <Sheet
      visible={visible}
      onClose={() => {
        setLockedNote(null);
        onClose();
      }}
      title="Model"
      subtitle={meta ? quotaLabel(meta.questionsLeft, meta.quota) : undefined}
    >
      {models.all.map((m) => {
        const allowed = models.allowed.includes(m.id);
        const badge = allowed ? null : planBadge(m.minPlan);
        const hint = modelHint(m.id);
        return (
          <SheetRow
            key={m.id}
            active={m.id === model}
            icon={allowed ? <MessageCircle size={20} color={m.id === model ? gold.ink : palette.ink} /> : <Lock size={18} color={palette.inkFaint} />}
            title={m.name}
            caption={hint && !m.blurb.toLowerCase().includes(hint.toLowerCase()) ? `${hint} · ${m.blurb}` : m.blurb}
            trailing={m.id === model ? <Check size={20} color={palette.ink} /> : badge ? <PlanTag label={badge} /> : null}
            onPress={() => {
              if (allowed) {
                onPick(m.id);
                setLockedNote(null);
                onClose();
              } else {
                setLockedNote(`${m.name} is available on ${badge ?? "a paid"} ${badge === "Pro" ? "and Agency plans" : "plan and above"}.`);
              }
            }}
          />
        );
      })}
      {lockedNote ? (
        <View style={{ marginTop: 8, borderRadius: radius.tile, backgroundColor: palette.primarySoft, padding: 14, gap: 10 }}>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: palette.ink }}>{lockedNote}</Text>
          <Pressable
            onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/pricing`).catch(() => undefined)}
            accessibilityRole="link"
            style={{ alignSelf: "flex-start", borderRadius: radius.pill, backgroundColor: gold.ink, paddingHorizontal: 16, paddingVertical: 8 }}
          >
            <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: gold.gold }}>See plans</Text>
          </Pressable>
        </View>
      ) : null}
    </Sheet>
  );
}

function Connections({ visible }: { visible: boolean }) {
  const { palette } = useTheme();
  const [data, setData] = useState<ConnectionsResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    askApi
      .connections()
      .then((res) => {
        if (alive) {
          setData(res);
          setFailed(false);
        }
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [visible]);

  const connected = data?.providers.filter((p) => p.connection) ?? [];

  return (
    <View style={{ marginTop: 12, borderRadius: radius.card - 6, backgroundColor: palette.card, padding: 16, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Plug size={18} color={palette.ink} />
        <Text style={{ flex: 1, fontFamily: fonts.bodySemiBold, fontSize: 16, color: palette.ink }}>Connections</Text>
        <View style={{ borderRadius: radius.pill, backgroundColor: palette.surface, paddingHorizontal: 8, paddingVertical: 2 }}>
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 11, color: palette.inkSecondary }}>Beta</Text>
        </View>
      </View>
      {!data && !failed ? <ActivityIndicator color={palette.inkSecondary} /> : null}
      {failed ? (
        <Text style={{ fontFamily: fonts.body, fontSize: 14, color: palette.inkSecondary }}>Could not load your connections.</Text>
      ) : null}
      {data ? (
        connected.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {connected.map((p) => (
              <View key={p.provider} style={{ flexDirection: "row", alignItems: "center", gap: 5, borderRadius: radius.pill, backgroundColor: palette.successSoft, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Check size={13} color={palette.successStrong} />
                <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: palette.successStrong }}>
                  {p.name}
                  {p.connection?.accountLabel ? ` · ${p.connection.accountLabel}` : ""}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: palette.inkSecondary }}>
            Connect GitHub, Netlify, Vercel, Cloudflare and more so Kavo can propose fixes as pull requests and run approved hosting actions.
          </Text>
        )
      ) : null}
      <Pressable
        onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/ask`).catch(() => undefined)}
        accessibilityRole="link"
        style={({ pressed }) => ({ alignSelf: "flex-start", borderRadius: radius.pill, backgroundColor: gold.ink, paddingHorizontal: 16, paddingVertical: 9, opacity: pressed ? 0.85 : 1 })}
      >
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: gold.gold }}>
          {data?.canManage === false ? "View on mykavo.app" : "Manage on mykavo.app"}
        </Text>
      </Pressable>
    </View>
  );
}

export function ChatsSheet({
  visible,
  onClose,
  conversations,
  activeId,
  meta,
  onOpen,
  onNew,
  onPin,
  onDelete,
}: {
  visible: boolean;
  onClose: () => void;
  conversations: LocalConversationMeta[];
  activeId: string | null;
  meta: AskMeta | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onPin: (id: string, pinned: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const { palette } = useTheme();

  const actions = (c: LocalConversationMeta) =>
    Alert.alert(c.title, undefined, [
      { text: c.pinned ? "Unpin" : "Pin to top", onPress: () => onPin(c.id, !c.pinned) },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          Alert.alert("Delete this conversation?", "It is removed from this phone and from MyKavo.", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => onDelete(c.id) },
          ]),
      },
      { text: "Cancel", style: "cancel" },
    ]);

  return (
    <Sheet visible={visible} onClose={onClose} title="Chats" subtitle={meta ? quotaLabel(meta.questionsLeft, meta.quota) : "Kept on this phone"}>
      <SheetRow
        icon={<SquarePen size={20} color={palette.ink} />}
        title="New chat"
        onPress={() => {
          onNew();
          onClose();
        }}
      />
      {conversations.length === 0 ? (
        <Text style={{ fontFamily: fonts.body, fontSize: 14, color: palette.inkSecondary, paddingHorizontal: 10, paddingVertical: 12 }}>
          Your conversations with Kavo appear here. They are kept on this phone.
        </Text>
      ) : (
        conversations.map((c) => (
          <Pressable
            key={c.id}
            onPress={() => {
              onOpen(c.id);
              onClose();
            }}
            onLongPress={() => actions(c)}
            accessibilityRole="button"
            accessibilityHint="Long press to pin or delete"
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingVertical: 12,
              paddingHorizontal: 10,
              borderRadius: 18,
              backgroundColor: c.id === activeId ? palette.primarySoft : pressed ? palette.surface : "transparent",
            })}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ fontFamily: fonts.bodyMedium, fontSize: 16, color: palette.ink }}>
                {c.title}
              </Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 13, color: palette.inkSecondary }}>{timeAgo(new Date(c.updatedAt).toISOString())}</Text>
            </View>
            {c.pinned ? <Pin size={15} color={palette.inkSecondary} /> : null}
            <Pressable onPress={() => actions(c)} accessibilityRole="button" accessibilityLabel={`Options for ${c.title}`} hitSlop={8} style={{ padding: 6 }}>
              <EllipsisVertical size={18} color={palette.inkSecondary} />
            </Pressable>
          </Pressable>
        ))
      )}
      <Connections visible={visible} />
    </Sheet>
  );
}

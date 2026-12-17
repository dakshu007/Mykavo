/**
 * One turn of the Ask Kavo thread, after the web's ask-message.tsx. A
 * question is a dark bubble on the right (editable while it is the latest);
 * an answer is a soft rounded card with Kavo's mark, the checks Kavo ran
 * (a live timeline while it works), the answer itself, any proposals, and a
 * row of actions: copy, thumbs, share and retry.
 *
 * Both are memoised. While an answer streams, only the LAST message object
 * changes identity, so every earlier turn skips rendering entirely.
 */

import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
  ArrowRight,
  Check,
  Copy,
  Pencil,
  Radar,
  RotateCcw,
  Share2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react-native";
import { memo, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, Pressable, Share, Text, View } from "react-native";

import { KavoLoader, KavoMark } from "@/components/ask/kavo-loader";
import { MarkdownView, type ChecklistBinding } from "@/components/ask/markdown-view";
import { ProposalCard } from "@/components/ask/proposal-card";
import { Boundary, InlineError } from "@/components/error-boundary";
import { FadeIn } from "@/components/fade-in";
import type { AnswerTicks } from "@/lib/ask/checklist";
import { FOLLOW_UPS } from "@/lib/ask/thread";
import type { AnswerFeedback, AskErrorView, AssistantView, ProposalView } from "@/lib/ask/types";
import { API_BASE } from "@/lib/auth";
import { fonts, gold, radius } from "@/lib/theme";
import { copyText } from "@/lib/clipboard";
import { useTheme } from "@/lib/theme-context";

export const UserMessage = memo(function UserMessage({ text, onEdit }: { text: string; onEdit?: () => void }) {
  const { palette } = useTheme();
  return (
    <View style={{ alignItems: "flex-end", gap: 4 }}>
      <View
        style={{
          maxWidth: "86%",
          backgroundColor: palette.ink,
          borderRadius: 24,
          borderBottomRightRadius: 8,
          paddingHorizontal: 16,
          paddingVertical: 11,
        }}
      >
        <Text selectable style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: palette.inkInverse }}>
          {text}
        </Text>
      </View>
      {onEdit ? (
        <Pressable
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel="Edit your last question"
          hitSlop={8}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4 }}
        >
          <Pencil size={12} color={palette.inkSecondary} />
          <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: palette.inkSecondary }}>Edit</Text>
        </Pressable>
      ) : null}
    </View>
  );
});

/** Live: each check Kavo ran, ticked off, with the current step spinning. */
function CheckTimeline({ checks, status }: { checks: string[]; status: string }) {
  const { palette } = useTheme();
  const statusIsCheck = checks.includes(status);
  const row = (key: string, text: string, live: boolean) => (
    <FadeIn key={key} duration={220} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
      <View style={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>
        {live ? (
          <ActivityIndicator size="small" color={palette.ink} style={{ transform: [{ scale: 0.7 }] }} />
        ) : (
          <Check size={15} color={palette.success} strokeWidth={2.6} />
        )}
      </View>
      <Text
        style={{
          flex: 1,
          fontFamily: live ? fonts.bodyMedium : fonts.body,
          fontSize: 14,
          lineHeight: 20,
          color: live ? palette.ink : palette.inkSecondary,
        }}
      >
        {text}
        {live ? "..." : ""}
      </Text>
    </FadeIn>
  );
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ borderRadius: radius.tile, backgroundColor: palette.card, padding: 14, gap: 8 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <KavoLoader size={24} />
        <Text style={{ fontFamily: fonts.monoMedium, fontSize: 11, letterSpacing: 1.4, color: palette.inkSecondary, textTransform: "uppercase" }}>
          {checks.length > 0 ? "Kavo is checking..." : "Kavo is on it..."}
        </Text>
      </View>
      {checks.map((c) => row(c, c, c === status))}
      {!statusIsCheck ? row(`status:${status}`, status, true) : null}
    </View>
  );
}

/** Settled: the checks as small chips, the evidence behind the answer. */
function CheckChips({ checks }: { checks: string[] }) {
  const { palette } = useTheme();
  if (checks.length === 0) return null;
  return (
    <View accessibilityLabel="Checks Kavo ran" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {checks.map((c) => (
        <View
          key={c}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            maxWidth: "100%",
            borderRadius: radius.pill,
            backgroundColor: palette.card,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <Check size={12} color={palette.success} strokeWidth={2.6} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: fonts.body, fontSize: 12.5, color: palette.inkSecondary }}>
            {c}
          </Text>
        </View>
      ))}
    </View>
  );
}

function IconAction({
  label,
  onPress,
  active,
  children,
  text,
}: {
  label: string;
  onPress: () => void;
  active?: boolean;
  children: ReactNode;
  text?: string;
}) {
  const { palette } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      hitSlop={4}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: 36,
        paddingHorizontal: 10,
        borderRadius: radius.pill,
        backgroundColor: active ? palette.primarySoft : pressed ? palette.card : "transparent",
      })}
    >
      {children}
      {text ? <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: palette.inkSecondary }}>{text}</Text> : null}
    </Pressable>
  );
}

function ActionRow({
  message: m,
  onRetry,
  onFeedback,
}: {
  message: AssistantView;
  onRetry?: () => void;
  onFeedback: (value: AnswerFeedback | undefined) => void;
}) {
  const { palette } = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", marginLeft: -8 }}>
      {m.text ? (
        <>
          <IconAction
            label={copied ? "Copied" : "Copy the answer"}
            text={copied ? "Copied" : "Copy"}
            onPress={() => {
              void copyText(m.text).then((ok) => {
                if (!ok) return;
                setCopied(true);
                if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check size={15} color={palette.success} /> : <Copy size={15} color={palette.inkSecondary} />}
          </IconAction>
          <IconAction label="Good answer" active={m.feedback === "up"} onPress={() => onFeedback(m.feedback === "up" ? undefined : "up")}>
            <ThumbsUp size={15} color={m.feedback === "up" ? palette.accent : palette.inkSecondary} />
          </IconAction>
          <IconAction label="Not helpful" active={m.feedback === "down"} onPress={() => onFeedback(m.feedback === "down" ? undefined : "down")}>
            <ThumbsDown size={15} color={m.feedback === "down" ? palette.accent : palette.inkSecondary} />
          </IconAction>
          <IconAction label="Share the answer" onPress={() => void Share.share({ message: m.text }).catch(() => undefined)}>
            <Share2 size={15} color={palette.inkSecondary} />
          </IconAction>
        </>
      ) : null}
      {onRetry ? (
        <IconAction label="Ask the same question again" text="Retry" onPress={onRetry}>
          <RotateCcw size={15} color={palette.inkSecondary} />
        </IconAction>
      ) : null}
    </View>
  );
}

function FollowUps({ onPick }: { onPick: (question: string) => void }) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {FOLLOW_UPS.map((f) => (
        <Pressable
          key={f.label}
          onPress={() => onPick(f.question)}
          accessibilityRole="button"
          style={({ pressed }) => ({
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: palette.line,
            backgroundColor: pressed ? palette.surface : palette.card,
            paddingHorizontal: 14,
            paddingVertical: 9,
          })}
        >
          <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, color: palette.ink }}>{f.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A quiet nudge to keep watching the site this conversation was about. */
function WatchSite({ site }: { site: string }) {
  const { palette } = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: radius.tile, borderWidth: 1, borderStyle: "dashed", borderColor: palette.inkFaint, padding: 12 }}>
      <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: palette.primary, alignItems: "center", justifyContent: "center" }}>
        <Radar size={18} color={gold.ink} />
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: palette.inkSecondary }}>
        <Text style={{ fontFamily: fonts.bodySemiBold, color: palette.ink }}>{`Monitor ${site} with MyKavo. `}</Text>
        Get an alert when its tags, redirects, scripts or pages change.
      </Text>
      <Pressable
        onPress={() => router.push({ pathname: "/website/new", params: { url: `https://${site}` } })}
        accessibilityRole="button"
        accessibilityLabel={`Start monitoring ${site}`}
        hitSlop={6}
        style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: gold.ink, alignItems: "center", justifyContent: "center" }}
      >
        <ArrowRight size={17} color={gold.gold} />
      </Pressable>
    </View>
  );
}

/** An answer whose formatting failed, as plain selectable text. */
function PlainAnswer({ text }: { text: string }) {
  const { palette } = useTheme();
  return (
    <Text selectable style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 25, color: palette.ink }}>
      {text}
    </Text>
  );
}

export function ErrorCard({ error }: { error: AskErrorView }) {
  const { palette } = useTheme();
  const upgrade = error.code === "quota" || error.code === "model_locked";
  return (
    <View
      accessibilityRole="alert"
      style={{
        borderRadius: radius.tile,
        padding: 14,
        gap: 10,
        backgroundColor: upgrade ? palette.primarySoft : palette.criticalSoft,
      }}
    >
      <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: upgrade ? palette.ink : palette.criticalStrong }}>
        {error.message}
      </Text>
      {upgrade ? (
        <Pressable
          onPress={() => void WebBrowser.openBrowserAsync(`${API_BASE}/pricing`).catch(() => undefined)}
          accessibilityRole="link"
          style={{ alignSelf: "flex-start", borderRadius: radius.pill, backgroundColor: gold.ink, paddingHorizontal: 16, paddingVertical: 8 }}
        >
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: gold.gold }}>See plans</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const AssistantMessage = memo(function AssistantMessage({
  message: m,
  index,
  isLast,
  thinking,
  watchSite,
  ticks,
  canTick,
  onAsk,
  onRetry,
  onFeedback,
  onToggle,
  onProposalChange,
}: {
  message: AssistantView;
  index: number;
  isLast: boolean;
  /** Kavo is working on this answer. */
  thinking: boolean;
  watchSite: string | null;
  ticks: AnswerTicks | undefined;
  /** Ticks can be stored (the chat has an id). */
  canTick: boolean;
  onAsk: (question: string) => void;
  onRetry?: () => void;
  onFeedback: (index: number, value: AnswerFeedback | undefined) => void;
  onToggle: (index: number, key: string, ticked: boolean) => void;
  onProposalChange: (index: number, view: ProposalView) => void;
}) {
  const { palette } = useTheme();
  const working = Boolean(m.status);
  const finished = !thinking && !working;
  const checklist: ChecklistBinding | undefined =
    finished && canTick ? { ticks, onToggle: (key, ticked) => onToggle(index, key, ticked) } : undefined;

  return (
    <FadeIn duration={240} style={{ backgroundColor: palette.bubble, borderRadius: 26, padding: 16, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        {thinking ? <KavoLoader size={30} /> : <KavoMark size={30} />}
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 15, color: palette.ink }}>Kavo</Text>
      </View>

      {working && !m.text ? <CheckTimeline checks={m.checks} status={m.status ?? ""} /> : <CheckChips checks={m.checks} />}

      {m.text ? (
        // If the formatting ever fails, the answer is still readable as plain text.
        <Boundary where="ask markdown" resetKey={m.text} fallback={() => <PlainAnswer text={m.text} />}>
          <MarkdownView text={m.text} checklist={checklist} />
        </Boundary>
      ) : null}

      {m.proposals?.map((p) => (
        <Boundary
          key={p.id}
          where="ask proposal"
          resetKey={p}
          fallback={(reset) => <InlineError message="This proposed change could not be shown. Open it on mykavo.app." onRetry={reset} />}
        >
          <ProposalCard initial={p} onAsk={onAsk} onChange={(view) => onProposalChange(index, view)} />
        </Boundary>
      ))}

      {working && m.text ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <KavoLoader size={20} />
          <Text style={{ fontFamily: fonts.body, fontSize: 14, color: palette.inkSecondary }}>{m.status}...</Text>
        </View>
      ) : null}

      {m.stopped ? (
        <Text style={{ fontFamily: fonts.body, fontSize: 14, fontStyle: "italic", color: palette.inkSecondary }}>You stopped this answer.</Text>
      ) : null}
      {m.error ? <ErrorCard error={m.error} /> : null}

      {finished && (m.text || m.stopped || m.error) ? (
        <ActionRow message={m} onRetry={onRetry} onFeedback={(v) => onFeedback(index, v)} />
      ) : null}
      {m.feedback === "down" && isLast && finished ? (
        <Text style={{ fontFamily: fonts.body, fontSize: 13, color: palette.inkSecondary }}>
          Thanks. Tell Kavo what was off in your next message and it will try again.
        </Text>
      ) : null}
      {isLast && finished && !m.error && !m.stopped && m.text ? <FollowUps onPick={onAsk} /> : null}
      {isLast && finished && !m.error && m.text && watchSite ? <WatchSite site={watchSite} /> : null}
    </FadeIn>
  );
});

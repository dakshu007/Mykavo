/**
 * Ask Kavo (Beta) - MyKavo's AI website engineer, in the app. The same chat
 * as mykavo.app/ask, against the same endpoints and session, so a
 * conversation, a proposal or an approval here is the one on the web.
 *
 * Layout after the reference: floating round buttons either side of a
 * centred title (chats on the left, new chat on the right), the thread in a
 * bottom-anchored list, and the composer pill floating above the tab bar,
 * lifted with the keyboard on the UI thread.
 *
 * Entry points: the tab, mykavo://ask and https://mykavo.app/ask links
 * (?q= prefills a question, ?c= opens a conversation kept on this phone),
 * and "Ask Kavo about this" on a change.
 */

import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter, type ErrorBoundaryProps } from "expo-router";
import { ArrowDown, Menu, SquarePen } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type ListRenderItemInfo,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextInput,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Composer } from "@/components/ask/composer";
import { KavoMark } from "@/components/ask/kavo-loader";
import { AssistantMessage, UserMessage } from "@/components/ask/message";
import { ChatsSheet, ModelSheet } from "@/components/ask/sheets";
import { Boundary, InlineError, RouteError } from "@/components/error-boundary";
import { FadeIn } from "@/components/fade-in";
import { HeaderButton, ScreenHeader } from "@/components/screen";
import { ticksFor } from "@/lib/ask/checklist";
import { lastUserIndex, quotaLabel, siteFor, STARTERS } from "@/lib/ask/thread";
import type { AnswerFeedback, ChatMessage, ProposalView } from "@/lib/ask/types";
import { useAsk } from "@/lib/ask/use-ask";
import { composerInset } from "@/lib/keyboard-inset";
import { BAR_HEIGHT } from "@/lib/tab-geometry";
import { useKeyboardHeight } from "@/lib/use-keyboard-height";
import { fonts, radius, type } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

interface Row {
  message: ChatMessage;
  index: number;
}

/** A render error in the chat shows here, inside the tab; the bar and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

/** Android has no interactive keyboard dismissal; dragging the thread dismisses it instead. */
const KEYBOARD_DISMISS = Platform.OS === "ios" ? "interactive" : "on-drag";

function BetaPill() {
  const { palette } = useTheme();
  return (
    <View style={{ borderRadius: radius.pill, backgroundColor: palette.primary, paddingHorizontal: 9, paddingVertical: 2 }}>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: palette.primaryContrast }}>BETA</Text>
    </View>
  );
}

function EmptyChat({ onStarter }: { onStarter: (question: string) => void }) {
  const { palette } = useTheme();
  return (
    <ScrollView
      contentContainerStyle={{ flexGrow: 1, justifyContent: "center", paddingHorizontal: 22, paddingVertical: 24, gap: 22 }}
      keyboardShouldPersistTaps="handled"
    >
      <FadeIn duration={320} style={{ alignItems: "center", gap: 16 }}>
        <KavoMark size={64} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontFamily: fonts.mono, fontSize: 12, letterSpacing: 2, color: palette.inkSecondary, textTransform: "uppercase" }}>
            Your AI website engineer
          </Text>
          <BetaPill />
        </View>
        <Text style={[type.display, { color: palette.ink, textAlign: "center" }]}>What should Kavo check?</Text>
        <Text style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: palette.inkSecondary, textAlign: "center" }}>
          Paste your website and Kavo audits it live: SEO tags, indexing, redirects, tracking and scripts. Then ask anything.
        </Text>
      </FadeIn>
      <View style={{ gap: 10 }}>
        {STARTERS.map((s) => (
          <Pressable
            key={s.label}
            onPress={() => onStarter(s.question)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              borderRadius: 22,
              backgroundColor: pressed ? palette.surface : palette.card,
              borderWidth: 1,
              borderColor: palette.line,
              paddingHorizontal: 18,
              paddingVertical: 15,
            })}
          >
            <Text style={{ flex: 1, fontFamily: fonts.bodyMedium, fontSize: 16, color: palette.ink }}>{s.label}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

export default function AskScreen() {
  const { palette, theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string; c?: string }>();
  const ask = useAsk();
  const {
    meta,
    messages,
    busy,
    send,
    stop,
    retry,
    editLast,
    setFeedback,
    toggleCheck,
    proposalChanged,
    newChat,
    openConversation,
    setInput,
  } = ask;

  const inputRef = useRef<TextInput>(null);
  const listRef = useRef<FlatList<Row>>(null);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [showJump, setShowJump] = useState(false);

  /* ---------------------------- entry points ---------------------------- */

  // ?q= : a new chat with the question ready to send ("Ask Kavo about this").
  const q = typeof params.q === "string" ? params.q : undefined;
  useEffect(() => {
    if (!q) return;
    newChat();
    setInput(q.slice(0, 4000));
    router.setParams({ q: undefined });
    const timer = setTimeout(() => inputRef.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [q, newChat, setInput, router]);

  // ?c= : open a conversation, once the per-person storage key is known.
  const c = typeof params.c === "string" ? params.c : undefined;
  const storageKey = meta?.storageKey;
  useEffect(() => {
    if (!c || !storageKey) return;
    void openConversation(c);
    router.setParams({ c: undefined });
  }, [c, storageKey, openConversation, router]);

  /* ------------------------------ thread ------------------------------- */

  const onAsk = useCallback(
    (question: string) => {
      if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      void send(question);
    },
    [send],
  );
  const onFeedback = useCallback((index: number, v: AnswerFeedback | undefined) => setFeedback(index, v), [setFeedback]);
  const onToggle = useCallback((index: number, key: string, ticked: boolean) => toggleCheck(index, key, ticked), [toggleCheck]);
  const onProposalChange = useCallback((index: number, view: ProposalView) => proposalChanged(index, view), [proposalChanged]);

  // Newest first for the inverted list: the latest answer sits at the
  // bottom and stays there while it grows, with no scroll juggling.
  const rows = useMemo<Row[]>(
    () => messages.map((message, index) => ({ message, index })).reverse(),
    [messages],
  );
  const lastIndex = messages.length - 1;
  const lastUser = lastUserIndex(messages);
  const watchSite = useMemo(() => (messages.length > 0 ? siteFor(messages, messages.length) : null), [messages]);
  const convTicks = useMemo(() => (ask.conversationId ? ticksFor(ask.checks, ask.conversationId) : {}), [ask.checks, ask.conversationId]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<Row>) => {
      const { message, index } = item;
      // One message that cannot render shows a note in its place; the rest
      // of the thread, and the app, carry on.
      if (message.role === "user") {
        return (
          <Boundary where="ask question" resetKey={message} fallback={() => <InlineError message="This question could not be shown." />}>
            <UserMessage text={message.text} onEdit={index === lastUser && !busy ? editLast : undefined} />
          </Boundary>
        );
      }
      const isLast = index === lastIndex;
      return (
        <Boundary
          where="ask answer"
          resetKey={message}
          fallback={(reset) => <InlineError message="This answer could not be shown here. Open it on mykavo.app, or ask again." onRetry={reset} />}
        >
          <AssistantMessage
            message={message}
            index={index}
            isLast={isLast}
            thinking={busy && isLast}
            watchSite={isLast ? watchSite : null}
            ticks={convTicks[index]}
            canTick={Boolean(ask.conversationId)}
            onAsk={onAsk}
            onRetry={!busy && lastUser >= 0 && isLast ? retry : undefined}
            onFeedback={onFeedback}
            onToggle={onToggle}
            onProposalChange={onProposalChange}
          />
        </Boundary>
      );
    },
    [lastUser, busy, editLast, lastIndex, watchSite, convTicks, ask.conversationId, onAsk, retry, onFeedback, onToggle, onProposalChange],
  );

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const away = e.nativeEvent.contentOffset.y > 320;
    setShowJump((prev) => (prev === away ? prev : away));
  }, []);

  /* ------------------------------ composer ------------------------------ */

  // Above the floating tab bar at rest (the bar hides while the keyboard is
  // up); just above the keyboard while typing, whether Android resized the
  // window for the keyboard or drew it over the screen (lib/keyboard-inset).
  const barClearance = insets.bottom + 12 + BAR_HEIGHT + 12;
  const keyboardHeight = useKeyboardHeight();
  const [screenHeight, setScreenHeight] = useState(0);
  const [restHeight, setRestHeight] = useState(0);
  const onScreenLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      setScreenHeight(h);
      // The tallest height seen is the yardstick for "shrank": a resize for
      // the keyboard can land before or after the keyboard event, so the
      // height measured "with the keyboard down" is not reliable on its own.
      setRestHeight((prev) => Math.max(prev, h));
    },
    [],
  );
  const composerBottom = composerInset({
    keyboardHeight,
    shrink: restHeight > 0 && screenHeight > 0 ? restHeight - screenHeight : 0,
    rest: barClearance,
  });

  const modelName = ask.models.all.find((m) => m.id === ask.model)?.name ?? "Model";
  const empty = messages.length === 0;
  const current = ask.conversationId ? ask.index.find((x) => x.id === ask.conversationId) : undefined;
  const subtitle = empty
    ? meta
      ? quotaLabel(meta.questionsLeft, meta.quota)
      : "Beta"
    : busy
      ? "Kavo is working"
      : (current?.title ?? watchSite ?? "Beta");

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }} onLayout={onScreenLayout}>
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 18, paddingBottom: 8 }}>
        <ScreenHeader
          title="Ask Kavo"
          subtitle={subtitle}
          left={
            <HeaderButton onPress={() => setChatsOpen(true)} label="Chats">
              <Menu size={22} color={palette.ink} strokeWidth={2} />
            </HeaderButton>
          }
          right={
            <HeaderButton
              onPress={() => {
                newChat();
                inputRef.current?.focus();
              }}
              label="New chat"
            >
              <SquarePen size={21} color={palette.ink} strokeWidth={2} />
            </HeaderButton>
          }
        />
      </View>

      <View style={{ flex: 1 }}>
        {empty ? (
          <EmptyChat
            onStarter={(question) => {
              setInput(question);
              inputRef.current?.focus();
            }}
          />
        ) : (
          <FlatList
            ref={listRef}
            data={rows}
            inverted
            keyExtractor={(row) => String(row.index)}
            renderItem={renderItem}
            onScroll={onScroll}
            scrollEventThrottle={64}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={KEYBOARD_DISMISS}
            contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 16 }}
            ItemSeparatorComponent={() => <View style={{ height: 18 }} />}
            ListHeaderComponent={
              <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: palette.inkFaint, textAlign: "center", marginTop: 14 }}>
                Kavo can make mistakes. Check important changes before you apply them.
              </Text>
            }
            initialNumToRender={6}
            maxToRenderPerBatch={4}
            windowSize={9}
          />
        )}

        {!empty && showJump ? (
          <FadeIn duration={160} style={{ position: "absolute", bottom: 12, alignSelf: "center" }}>
            <Pressable
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              accessibilityRole="button"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                borderRadius: radius.pill,
                backgroundColor: palette.chrome,
                paddingHorizontal: 14,
                paddingVertical: 9,
                boxShadow: theme === "dark" ? "0px 6px 18px rgba(0,0,0,0.5)" : "0px 6px 18px rgba(42,36,16,0.14)",
              }}
            >
              <ArrowDown size={15} color={palette.ink} />
              <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, color: palette.ink }}>
                {busy ? "Kavo is writing" : "Jump to latest"}
              </Text>
            </Pressable>
          </FadeIn>
        ) : null}
      </View>

      <View style={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: composerBottom }}>
        <Composer
          ref={inputRef}
          value={ask.input}
          onChange={setInput}
          onSend={() => onAsk(ask.input)}
          onStop={stop}
          busy={busy}
          editing={ask.editing}
          onCancelEdit={ask.cancelEdit}
          modelName={modelName}
          onModel={() => setModelOpen(true)}
          placeholder={empty ? "Paste your website, or ask anything" : "Ask a follow-up"}
        />
      </View>

      <ChatsSheet
        visible={chatsOpen}
        onClose={() => setChatsOpen(false)}
        conversations={ask.index}
        activeId={ask.conversationId}
        meta={meta}
        onOpen={(id) => void openConversation(id)}
        onNew={newChat}
        onPin={(id, pinned) => void ask.pin(id, pinned)}
        onDelete={(id) => void ask.removeConversation(id)}
      />
      <ModelSheet
        visible={modelOpen}
        onClose={() => setModelOpen(false)}
        models={ask.models}
        model={ask.model}
        onPick={ask.setModel}
        meta={meta}
      />
    </View>
  );
}

/**
 * Kavo's answers, drawn with native views from lib/ask/markdown.ts. Nothing
 * here renders markup: text from a scanned website is only ever text, and
 * links open in the in-app browser.
 *
 * Two extras, as on the web: `> [!CRITICAL]`, `> [!WARNING]`, `> [!TIP]` and
 * `> [!OK]` quotes become coloured callout cards, and task lists become a
 * fix checklist the person can tick (kept on this device by the caller).
 */

import * as WebBrowser from "expo-web-browser";
import {
  Check,
  CircleCheck,
  Copy,
  Lightbulb,
  ListChecks,
  OctagonAlert,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react-native";
import { createContext, memo, useContext, useMemo, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View, type TextStyle } from "react-native";

import { CALLOUT_LABELS, type CalloutKind } from "@/lib/ask/callouts";
import { checklistProgress, isTicked, type AnswerTicks } from "@/lib/ask/checklist";
import { parseMarkdown, taskItems, type Block, type Inline, type ListItem } from "@/lib/ask/markdown";
import { fonts, gold, radius, type FxPalette } from "@/lib/theme";
import { copyText } from "@/lib/clipboard";
import { useTheme } from "@/lib/theme-context";

/** How a rendered answer's checklist reads and stores ticks. Without it, boxes are read-only. */
export interface ChecklistBinding {
  ticks: AnswerTicks | undefined;
  onToggle: (key: string, ticked: boolean) => void;
}

const ChecklistContext = createContext<ChecklistBinding | null>(null);

const BODY: TextStyle = { fontFamily: fonts.body, fontSize: 16, lineHeight: 25 };

function openLink(href: string) {
  void WebBrowser.openBrowserAsync(href).catch(() => undefined);
}

/* --------------------------------- inline --------------------------------- */

function InlineNodes({ nodes, palette, muted }: { nodes: Inline[]; palette: FxPalette; muted?: boolean }) {
  return (
    <>
      {nodes.map((node, i) => {
        switch (node.type) {
          case "text":
            return node.text;
          case "strong":
            return (
              <Text key={i} style={{ fontFamily: fonts.bodySemiBold, color: muted ? undefined : palette.ink }}>
                <InlineNodes nodes={node.children} palette={palette} muted={muted} />
              </Text>
            );
          case "em":
            return (
              <Text key={i} style={{ fontStyle: "italic" }}>
                <InlineNodes nodes={node.children} palette={palette} muted={muted} />
              </Text>
            );
          case "del":
            return (
              <Text key={i} style={{ textDecorationLine: "line-through" }}>
                <InlineNodes nodes={node.children} palette={palette} muted={muted} />
              </Text>
            );
          case "code":
            return (
              <Text
                key={i}
                style={{
                  fontFamily: fonts.mono,
                  fontSize: 14,
                  color: muted ? undefined : palette.ink,
                  backgroundColor: palette.card,
                }}
              >
                {`\u00a0${node.text}\u00a0`}
              </Text>
            );
          case "link":
            return (
              <Text
                key={i}
                accessibilityRole="link"
                onPress={() => openLink(node.href)}
                style={{
                  fontFamily: fonts.bodyMedium,
                  color: muted ? undefined : palette.ink,
                  textDecorationLine: "underline",
                  textDecorationColor: palette.accent,
                }}
              >
                <InlineNodes nodes={node.children} palette={palette} muted={muted} />
              </Text>
            );
        }
      })}
    </>
  );
}

/* --------------------------------- blocks --------------------------------- */

const CALLOUT_ICONS: Record<CalloutKind, LucideIcon> = {
  critical: OctagonAlert,
  warning: TriangleAlert,
  tip: Lightbulb,
  ok: CircleCheck,
};

/** Callout colours per theme: card, left bar and label. Labels clear 4.5:1 on their card. */
function calloutColors(kind: CalloutKind, palette: FxPalette, dark: boolean): { bg: string; bar: string; label: string } {
  switch (kind) {
    case "critical":
      return { bg: palette.criticalSoft, bar: palette.critical, label: palette.criticalStrong };
    case "warning":
      return { bg: palette.warningSoft, bar: palette.warning, label: palette.warningStrong };
    case "tip":
      return dark
        ? { bg: "#102236", bar: "#53a6fb", label: "#84c1ff" }
        : { bg: "#eaf4ff", bar: "#2e90fa", label: "#175cd3" };
    case "ok":
      return { bg: palette.successSoft, bar: palette.success, label: palette.successStrong };
  }
}

function Callout({ kind, blocks, depth }: { kind: CalloutKind; blocks: Block[]; depth: number }) {
  const { palette, theme } = useTheme();
  const c = calloutColors(kind, palette, theme === "dark");
  const Icon = CALLOUT_ICONS[kind];
  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={CALLOUT_LABELS[kind]}
      style={{
        backgroundColor: c.bg,
        borderRadius: radius.tile,
        paddingVertical: 12,
        paddingLeft: 18,
        paddingRight: 14,
        overflow: "hidden",
        gap: 6,
      }}
    >
      <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, backgroundColor: c.bar }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon size={16} color={c.label} />
        <Text style={{ fontFamily: fonts.monoMedium, fontSize: 11, letterSpacing: 1.4, color: c.label, textTransform: "uppercase" }}>
          {CALLOUT_LABELS[kind]}
        </Text>
      </View>
      <Blocks blocks={blocks} depth={depth + 1} />
    </View>
  );
}

function CodeBlock({ lang, text }: { lang: string | null; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ borderRadius: radius.tile, backgroundColor: gold.ink, overflow: "hidden" }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 14,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: "rgba(255,255,255,0.1)",
        }}
      >
        <Text style={{ flex: 1, fontFamily: fonts.mono, fontSize: 11, letterSpacing: 1.2, color: gold.dimOnDark, textTransform: "uppercase" }}>
          {lang ?? "code"}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copied ? "Copied" : "Copy code"}
          hitSlop={8}
          onPress={() => {
            void copyText(text).then((ok) => {
              if (!ok) return;
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 6 }}
        >
          {copied ? <Check size={13} color={gold.gold} /> : <Copy size={13} color={gold.boneSoft} />}
          <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 12, color: gold.boneSoft }}>{copied ? "Copied" : "Copy"}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 14 }}>
        <Text selectable style={{ fontFamily: fonts.mono, fontSize: 13, lineHeight: 20, color: gold.boneSoft }}>
          {text}
        </Text>
      </ScrollView>
    </View>
  );
}

/** Tables, simplified for a phone: a sideways-scrolling grid with fixed-width columns. */
function Table({ header, rows }: { header: Inline[][]; rows: Inline[][][] }) {
  const { palette } = useTheme();
  const cols = Math.max(header.length, ...rows.map((r) => r.length));
  const width = cols <= 2 ? 160 : 140;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={{ borderRadius: radius.tile, borderWidth: 1, borderColor: palette.line, overflow: "hidden", backgroundColor: palette.card }}>
        {[header, ...rows].map((row, r) => (
          <View
            key={r}
            style={{
              flexDirection: "row",
              backgroundColor: r === 0 ? palette.surface : r % 2 === 0 ? palette.canvas : palette.card,
              borderTopWidth: r === 0 ? 0 : 1,
              borderTopColor: palette.line,
            }}
          >
            {Array.from({ length: cols }, (_, c) => (
              <View key={c} style={{ width, paddingHorizontal: 10, paddingVertical: 8 }}>
                <Text
                  style={
                    r === 0
                      ? { fontFamily: fonts.monoMedium, fontSize: 11, letterSpacing: 0.8, color: palette.inkSecondary, textTransform: "uppercase" }
                      : { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: palette.ink }
                  }
                >
                  <InlineNodes nodes={row[c] ?? []} palette={palette} />
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function TaskRow({ item, depth }: { item: ListItem; depth: number }) {
  const { palette } = useTheme();
  const binding = useContext(ChecklistContext);
  const ticked = isTicked(binding?.ticks, item.key, item.task === true);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: ticked, disabled: !binding }}
      disabled={!binding}
      onPress={() => binding?.onToggle(item.key, !ticked)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        backgroundColor: pressed ? palette.surface : "transparent",
      })}
    >
      <View
        style={{
          marginTop: 2,
          width: 22,
          height: 22,
          borderRadius: 7,
          borderWidth: ticked ? 0 : 1.6,
          borderColor: palette.inkFaint,
          backgroundColor: ticked ? palette.success : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {ticked ? <Check size={15} color="#ffffff" strokeWidth={3} /> : null}
      </View>
      <View style={{ flex: 1, opacity: ticked ? 0.55 : 1 }}>
        <Blocks blocks={item.blocks} depth={depth + 1} struck={ticked} />
      </View>
    </Pressable>
  );
}

function TaskList({ list, depth }: { list: Extract<Block, { type: "list" }>; depth: number }) {
  const { palette } = useTheme();
  const binding = useContext(ChecklistContext);
  const items = taskItems(list);
  const { done, total } = checklistProgress(items, binding?.ticks);
  const all = total > 0 && done === total;
  return (
    <View
      style={{
        borderRadius: radius.tile,
        borderWidth: 1,
        borderColor: all ? palette.success : palette.line,
        backgroundColor: palette.card,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 14,
          paddingVertical: 10,
          backgroundColor: palette.surface,
        }}
      >
        <ListChecks size={17} color={palette.ink} />
        <Text accessibilityLiveRegion="polite" style={{ flex: 1, fontFamily: fonts.bodySemiBold, fontSize: 14, color: palette.ink }}>
          {all ? `All ${total} fixed` : `${done} of ${total} fixed`}
        </Text>
        <View style={{ width: 88, height: 6, borderRadius: 3, backgroundColor: palette.line, overflow: "hidden" }}>
          <View
            style={{
              width: `${total ? (done / total) * 100 : 0}%`,
              height: 6,
              borderRadius: 3,
              backgroundColor: all ? palette.success : palette.ink,
            }}
          />
        </View>
      </View>
      {list.items.map((item, i) => (
        <View key={i} style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: palette.line }}>
          {item.task !== null ? (
            <TaskRow item={item} depth={depth} />
          ) : (
            <View style={{ paddingHorizontal: 14, paddingVertical: 10 }}>
              <Blocks blocks={item.blocks} depth={depth + 1} />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function List({ list, depth, struck }: { list: Extract<Block, { type: "list" }>; depth: number; struck?: boolean }) {
  const { palette } = useTheme();
  if (list.items.some((item) => item.task !== null)) return <TaskList list={list} depth={depth} />;
  return (
    <View style={{ gap: 6 }}>
      {list.items.map((item, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 10 }}>
          {list.ordered ? (
            <Text style={[BODY, { fontFamily: fonts.bodySemiBold, color: palette.ink, minWidth: 20 }]}>{`${list.start + i}.`}</Text>
          ) : (
            <View style={{ width: 20, alignItems: "center", paddingTop: 10 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: depth > 0 ? palette.inkFaint : palette.ink }} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Blocks blocks={item.blocks} depth={depth + 1} struck={struck} />
          </View>
        </View>
      ))}
    </View>
  );
}

function BlockView({ block, depth, struck }: { block: Block; depth: number; struck?: boolean }) {
  const { palette } = useTheme();
  const text: TextStyle = {
    ...BODY,
    color: palette.ink,
    ...(struck ? { textDecorationLine: "line-through" as const } : null),
  };
  switch (block.type) {
    case "heading": {
      const size = block.level <= 1 ? 21 : block.level === 2 ? 19 : block.level === 3 ? 17 : 16;
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: depth === 0 ? 6 : 0 }}>
          {block.level === 2 ? (
            <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: palette.primary, borderWidth: 1, borderColor: gold.ink }} />
          ) : null}
          <Text
            accessibilityRole="header"
            style={{ flex: 1, fontFamily: fonts.headingSemiBold, fontSize: size, lineHeight: size + 7, color: palette.ink }}
          >
            <InlineNodes nodes={block.children} palette={palette} />
          </Text>
        </View>
      );
    }
    case "paragraph":
      return (
        <Text selectable style={text}>
          <InlineNodes nodes={block.children} palette={palette} />
        </Text>
      );
    case "list":
      return <List list={block} depth={depth} struck={struck} />;
    case "code":
      return <CodeBlock lang={block.lang} text={block.text} />;
    case "table":
      return <Table header={block.header} rows={block.rows} />;
    case "callout":
      return <Callout kind={block.kind} blocks={block.blocks} depth={depth} />;
    case "quote":
      return (
        <View style={{ borderLeftWidth: 4, borderLeftColor: palette.primary, backgroundColor: palette.primarySoft, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 }}>
          <Blocks blocks={block.blocks} depth={depth + 1} />
        </View>
      );
    case "hr":
      return <View style={{ height: 1, backgroundColor: palette.line, marginVertical: 6 }} />;
  }
}

function Blocks({ blocks, depth, struck }: { blocks: Block[]; depth: number; struck?: boolean }): ReactNode {
  return (
    <View style={{ gap: depth === 0 ? 14 : 8 }}>
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} depth={depth} struck={struck} />
      ))}
    </View>
  );
}

/** One answer. Re-parses only when its text changes; memoised so settled answers never re-render. */
export const MarkdownView = memo(function MarkdownView({
  text,
  checklist,
}: {
  text: string;
  checklist?: ChecklistBinding;
}) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <ChecklistContext.Provider value={checklist ?? null}>
      <Blocks blocks={blocks} depth={0} />
    </ChecklistContext.Provider>
  );
});

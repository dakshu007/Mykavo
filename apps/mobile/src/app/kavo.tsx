/**
 * Kavo: everything at a glance. Opened from the avatar in the header. The big
 * avatar shrinks into a small pill as you scroll, and the page lists what is
 * important, your websites and your tools, with the chat one tap away.
 */

import { useRouter, type ErrorBoundaryProps } from "expo-router";
import { ChartNoAxesColumn, GitCompareArrows, Globe, LayoutGrid, PenLine, Plus, Radar, SquarePen } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ASK_PILL_HEIGHT, AskPill } from "@/components/ask-pill";
import { RouteError } from "@/components/error-boundary";
import { KavoPal } from "@/components/kavo-pal";
import { CHROME_HEIGHT, HEADER_BUTTON, HeaderButton, TopChrome } from "@/components/screen";
import { HealthRing, SeverityRing } from "@/components/status-ring";
import { Card, ErrorState, FoldSection, Group, LoadingState, Row, Section, Small } from "@/components/ui";
import { api } from "@/lib/api";
import { isAdmin } from "@/lib/admin-tools";
import { byUrgency, isImportant } from "@/lib/briefing";
import { hostOf, timeAgo } from "@/lib/format";
import { useLive } from "@/lib/live";
import { useReducedMotion } from "@/lib/reduced-motion";
import { floatShadow, fonts, radius, severityColors } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import { useGoToTab } from "@/lib/use-go-to-tab";
import type { ChangeListItem, OverviewWebsite } from "@/lib/types";

const HERO = 132;
/** Scrolled this far, the pill has taken over from the big avatar. */
const COLLAPSE = 150;

function ChangeRow({ change }: { change: ChangeListItem }) {
  const { palette } = useTheme();
  const router = useRouter();
  const tone = severityColors(palette, change.severity);
  return (
    <Row
      leading={<SeverityRing severity={change.severity} />}
      title={change.title}
      accessibilityLabel={`${tone.label}: ${change.title}, ${change.websiteName}`}
      caption={
        <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: palette.inkSecondary }}>
          <Text style={{ fontFamily: fonts.bodyMedium, color: tone.text }}>{tone.label}</Text>
          {`  ${change.websiteName}${change.pagePath ? ` ${change.pagePath}` : ""}`}
        </Text>
      }
      trailing={<Small color={palette.inkFaint}>{timeAgo(change.detectedAt)}</Small>}
      onPress={() => router.push(`/change/${change.id}`)}
    />
  );
}

function WebsiteCard({ website: w }: { website: OverviewWebsite }) {
  const { palette } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(`/website/${w.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${w.name}, ${w.openChanges} open changes`}
      style={({ pressed }) => ({
        width: 164,
        minHeight: 132,
        borderRadius: radius.card,
        backgroundColor: palette.card,
        padding: 16,
        justifyContent: "space-between",
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <HealthRing health={w.health} />
      <View style={{ gap: 2 }}>
        <Text numberOfLines={1} style={{ fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 22, color: palette.ink }}>
          {w.name}
        </Text>
        <Small numberOfLines={1}>{hostOf(w.url)}</Small>
        <Small numberOfLines={1} color={w.openChanges > 0 ? palette.ink : palette.inkFaint}>
          {w.scanInProgress ? "Scanning now" : w.openChanges > 0 ? `${w.openChanges} open` : "All quiet"}
        </Small>
      </View>
    </Pressable>
  );
}

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function KavoScreen() {
  const { palette, theme } = useTheme();
  const router = useRouter();
  const goToTab = useGoToTab();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { data: me } = useLive(api.me, [], { interval: 0, cache: "me" });
  const { data: overview, error, reload } = useLive(api.overview, [], { cache: "overview", interval: 20000 });
  const { data: changes } = useLive(() => api.changes({ status: "open" }), ["open", undefined, undefined], { cache: "changes", interval: 30000 });

  const [scrollY] = useState(() => new Animated.Value(0));
  const [arrive] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      arrive.setValue(1);
      return;
    }
    const animation = Animated.timing(arrive, { toValue: 1, duration: 320, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [arrive, reduced]);

  const list = (changes?.changes ?? overview?.recentChanges ?? []).filter((c) => c.status === "NEW" || c.status === "REVIEWED");
  const important = list.filter((c) => isImportant(c.severity)).sort(byUrgency).slice(0, 6);
  const open = overview?.stats.openChanges ?? 0;
  const websites = overview?.websites ?? [];
  const status =
    open > 0 ? `${open} ${open === 1 ? "change needs" : "changes need"} a look` : websites.length > 0 ? "All quiet" : "Ready when you are";
  const pillBottom = insets.bottom + 14;

  const collapsed = scrollY.interpolate({ inputRange: [COLLAPSE - 50, COLLAPSE], outputRange: [0, 1], extrapolate: "clamp" });
  const heroFade = scrollY.interpolate({ inputRange: [40, COLLAPSE - 20], outputRange: [1, 0], extrapolate: "clamp" });
  const heroScale = scrollY.interpolate({ inputRange: [-100, 0, COLLAPSE], outputRange: [1.1, 1, 0.5], extrapolate: "clamp" });

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <Animated.ScrollView
        contentContainerStyle={{ paddingTop: insets.top + CHROME_HEIGHT - 14, paddingBottom: pillBottom + ASK_PILL_HEIGHT + 26, gap: 22 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
      >
        <Animated.View style={{ alignItems: "center", gap: 14, opacity: heroFade, transform: [{ scale: Animated.multiply(arrive, heroScale) }] }}>
          <View
            style={{ width: HERO, height: HERO, borderRadius: HERO / 2, backgroundColor: palette.chrome, alignItems: "center", justifyContent: "center", boxShadow: floatShadow(theme) }}
          >
            <KavoPal size={88} />
          </View>
          <View style={{ alignItems: "center", gap: 2 }}>
            <Text accessibilityRole="header" style={{ fontFamily: fonts.bodyBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: palette.ink }}>
              Everything
            </Text>
            <Small>{status}</Small>
          </View>
        </Animated.View>

        {!overview ? (
          error ? <ErrorState message={error.message} onRetry={() => void reload()} /> : <LoadingState />
        ) : (
          <>
            <View style={{ paddingHorizontal: 16, gap: 22 }}>
              <FoldSection title="Important" count={important.length}>
                {important.length > 0 ? (
                  <Group>
                    {important.map((c) => (
                      <ChangeRow key={c.id} change={c} />
                    ))}
                  </Group>
                ) : (
                  <Card>
                    <Small>Nothing critical or high right now.</Small>
                  </Card>
                )}
              </FoldSection>
              <Group>
                <Row icon={GitCompareArrows} title="All changes" value={open > 0 ? open : undefined} onPress={() => goToTab("/changes")} />
                <Row icon={Radar} title="Scan history" onPress={() => goToTab("/scans")} />
              </Group>
            </View>

            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", paddingHorizontal: 22 }}>
                <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.bodyMedium, fontSize: 14, color: palette.inkSecondary }}>
                  Websites
                </Text>
                <Pressable onPress={() => goToTab("/websites")} hitSlop={12} accessibilityRole="button">
                  <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, color: palette.inkSecondary }}>{websites.length > 0 ? `See all ${websites.length}` : "See all"}</Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}>
                {websites.slice(0, 10).map((w) => (
                  <WebsiteCard key={w.id} website={w} />
                ))}
                <Pressable
                  onPress={() => router.push("/website/new")}
                  accessibilityRole="button"
                  accessibilityLabel="Add a website"
                  style={({ pressed }) => ({
                    width: 120,
                    minHeight: 132,
                    borderRadius: radius.card,
                    backgroundColor: palette.soft,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Plus size={22} color={palette.ink} strokeWidth={1.8} />
                  <Small color={palette.ink}>Add</Small>
                </Pressable>
              </ScrollView>
            </View>

            <View style={{ paddingHorizontal: 16 }}>
              <Section title="Tools">
                <Group>
                  <Row icon={Globe} title="Ask Kavo to audit a website" onPress={() => goToTab({ pathname: "/ask", params: { q: "Audit my website: " } })} />
                  {me?.aiWriter ? <Row icon={PenLine} title="AI Writer" onPress={() => router.push("/writer")} /> : null}
                  <Row icon={ChartNoAxesColumn} title="Search Console" onPress={() => router.push("/search-console")} />
                  {isAdmin(me?.admin) ? <Row icon={LayoutGrid} title="Admin" onPress={() => router.push("/admin")} /> : null}
                </Group>
              </Section>
            </View>
          </>
        )}
      </Animated.ScrollView>

      <TopChrome
        centre={
          <Animated.View
            pointerEvents="none"
            style={{
              height: HEADER_BUTTON,
              borderRadius: HEADER_BUTTON / 2,
              backgroundColor: palette.chrome,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingLeft: 12,
              paddingRight: 18,
              boxShadow: floatShadow(theme),
              opacity: collapsed,
              transform: [{ translateY: collapsed.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
            }}
          >
            <KavoPal size={30} still />
            <View>
              <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 15, lineHeight: 19, color: palette.ink }}>Everything</Text>
              <Text style={{ fontFamily: fonts.body, fontSize: 12, lineHeight: 15, color: palette.inkSecondary }}>{open > 0 ? `${open} open` : "All quiet"}</Text>
            </View>
          </Animated.View>
        }
        right={
          <HeaderButton onPress={() => goToTab({ pathname: "/ask", params: { focus: "1" } })} label="New chat with Kavo">
            <SquarePen size={20} color={palette.ink} strokeWidth={1.9} />
          </HeaderButton>
        }
      />
      <AskPill placeholder="Ask about your websites" bottom={pillBottom} />
    </View>
  );
}

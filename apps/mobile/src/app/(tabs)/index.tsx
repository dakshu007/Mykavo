/**
 * Home: a short briefing on what happened and what to open first, then your
 * websites at a glance. The overview itself lives in the app shell (it also
 * feeds the badge on the bar); this screen reads it and refreshes on focus.
 */

import { useFocusEffect, useRouter, type ErrorBoundaryProps } from "expo-router";
import { ChartNoAxesColumn, ChevronRight, CircleAlert, Globe, PenLine, Plus } from "lucide-react-native";
import { useCallback, useRef } from "react";
import { BackHandler, Platform, Text, ToastAndroid, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { useAppShell } from "@/components/app-shell";
import { ASK_PILL_HEIGHT, AskPill } from "@/components/ask-pill";
import { RouteError } from "@/components/error-boundary";
import { Screen } from "@/components/screen";
import { HealthRing } from "@/components/status-ring";
import { Button, CountBadge, ErrorState, Group, LoadingState, Row, Section, StatTile } from "@/components/ui";
import { buildBriefing, type Briefing } from "@/lib/briefing";
import { hostOf } from "@/lib/format";
import { BAR_HEIGHT } from "@/lib/tab-geometry";
import { fonts, radius, websiteStatusColors } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import type { OverviewWebsite } from "@/lib/types";

/** A little hand-drawn page with a note on it. */
function PageDrawing() {
  const { palette } = useTheme();
  const pen = { stroke: palette.ink, strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;
  return (
    <Svg width={46} height={42} viewBox="0 0 46 42">
      <Path d="M4.2 6.1C12 5.2 30.6 5.4 41 5.9c.9 0 1.3.6 1.3 1.5.3 9.2.2 19.6-.2 28.2 0 1-.5 1.4-1.5 1.5-10.900.5-24.600.5-35.200 0-1 0-1.500-.6-1.500-1.500C3.500 26.300 3.500 16 3.300 7.400c0-.8.200-1.200.9-1.300z" fill={palette.card} stroke={palette.ink} strokeWidth={1.5} strokeLinejoin="round" />
      <Path d="M3.600 13.200c11.600-.6 26.400-.4 38.600 0" {...pen} />
      <Circle cx={8.3} cy={9.500} r={1} fill={palette.ink} />
      <Circle cx={12.300} cy={9.500} r={1} fill={palette.ink} />
      <Path d="M10.500 25.500c1.600-3.400 3-4 3.400-2.600.5 1.700-1.100 4.200.4 4.200 1.800 0 2.300-4.600 4.200-4.500 1.500.1.100 4.100 1.700 4.200 1.700.100 2.200-3.700 4-3.600 1.400.100.5 3 2 3.100 2.700.100 5-1.200 8.300-1.400" {...pen} />
    </Svg>
  );
}

function BriefingCard({ briefing, empty }: { briefing: Briefing; empty: boolean }) {
  const { palette } = useTheme();
  const router = useRouter();
  return (
    <View style={{ borderRadius: radius.card + 2, backgroundColor: palette.soft, padding: 18, gap: 8 }}>
      <PageDrawing />
      <Text accessibilityRole="header" style={{ marginTop: 6, fontFamily: fonts.bodyBold, fontSize: 17, lineHeight: 24, color: palette.ink }}>
        {briefing.greeting}
      </Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: palette.ink }}>{briefing.summary}</Text>
      {briefing.points.map((p) => (
        <View key={p.key} style={{ flexDirection: "row", gap: 12, paddingLeft: 6, marginTop: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: palette.ink, marginTop: 9 }} />
          <View style={{ flex: 1 }}>
            <Text
              accessibilityRole="link"
              onPress={() => router.push(p.target.kind === "change" ? `/change/${p.target.id}` : `/website/${p.target.id}`)}
              suppressHighlighting
              style={{ fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 24, color: palette.link, textDecorationLine: "underline" }}
            >
              {p.title}
            </Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: palette.inkSecondary }}>{p.detail}</Text>
          </View>
        </View>
      ))}
      {empty ? (
        <Button
          title="Add a website"
          icon={<Plus size={17} color={palette.primaryContrast} />}
          onPress={() => router.push("/website/new")}
          style={{ marginTop: 10, alignSelf: "flex-start" }}
        />
      ) : null}
    </View>
  );
}

function WebsiteRow({ website: w }: { website: OverviewWebsite }) {
  const { palette } = useTheme();
  const router = useRouter();
  const status = w.scanInProgress
    ? { text: palette.accent, label: "Scanning" }
    : w.health === "down"
      ? { text: palette.criticalStrong, label: "Down" }
      : websiteStatusColors(palette, w.status);
  return (
    <Row
      leading={<HealthRing health={w.health} />}
      title={w.name}
      accessibilityLabel={`${w.name}, ${status.label}, ${w.openChanges} open changes`}
      caption={
        <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 19, color: palette.inkSecondary }}>
          <Text style={{ fontFamily: fonts.bodyMedium, color: status.text }}>{status.label}</Text>
          {`  ${hostOf(w.url)}`}
        </Text>
      }
      trailing={w.openChanges > 0 ? <CountBadge count={w.openChanges} /> : <ChevronRight size={18} color={palette.inkFaint} strokeWidth={1.8} />}
      onPress={() => router.push(`/website/${w.id}`)}
    />
  );
}

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function HomeScreen() {
  const router = useRouter();
  const { palette } = useTheme();
  const insets = useSafeAreaInsets();
  const shell = useAppShell();
  const overview = shell?.overview;
  const reload = overview?.reload;

  // Android: home is the app's root - first back press warns, a second one
  // within 2s exits (covers both the back button and the back gesture).
  // The second press returns false so ANDROID performs the default, clean
  // activity finish - BackHandler.exitApp() is a known source of corrupted
  // React hosts and crash-on-reopen, so it is deliberately not used.
  const lastBackPressRef = useRef(0);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          return false;
        }
        lastBackPressRef.current = now;
        ToastAndroid.show("Press back again to exit MyKavo", ToastAndroid.SHORT);
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  // Fresh every time you come back to Home from another tab.
  useFocusEffect(
    useCallback(() => {
      void reload?.();
    }, [reload]),
  );

  const data = overview?.data ?? null;
  if (!overview || !data) {
    return (
      <Screen kavo refreshing={overview?.refreshing} onRefresh={overview ? () => void overview.refresh() : undefined}>
        {!overview || overview.loading ? (
          <LoadingState />
        ) : (
          <ErrorState message={overview.error?.message ?? "Could not load your overview."} onRetry={() => void overview.reload()} />
        )}
      </Screen>
    );
  }

  const { stats, websites } = data;
  const briefing = buildBriefing(data, shell?.me?.user.name);
  const pillBottom = insets.bottom + 12 + BAR_HEIGHT + 12;

  return (
    <Screen
      kavo
      refreshing={overview.refreshing}
      onRefresh={() => void overview.refresh()}
      contentStyle={{ paddingBottom: pillBottom + ASK_PILL_HEIGHT + 24 }}
      footer={<AskPill bottom={pillBottom} />}
    >
      <Text style={{ textAlign: "center", fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18, color: palette.inkSecondary }}>
        {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
      </Text>

      <BriefingCard briefing={briefing} empty={websites.length === 0} />

      {websites.length > 0 ? (
        <>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <StatTile label="Websites" value={stats.websites} onPress={() => router.navigate("/websites")} />
            <StatTile label="Pages" value={stats.pages} />
            <StatTile label="Open" value={stats.openChanges} onPress={() => router.navigate("/changes")} />
          </View>

          <Section title="Your websites" action={{ label: websites.length > 6 ? `See all ${websites.length}` : "See all", onPress: () => router.navigate("/websites") }}>
            <Group>
              {websites.slice(0, 6).map((w) => (
                <WebsiteRow key={w.id} website={w} />
              ))}
            </Group>
          </Section>
        </>
      ) : null}

      <Section title="Shortcuts">
        <Group>
          <Row icon={Globe} title="Add a website" onPress={() => router.push("/website/new")} />
          {shell?.me?.aiWriter ? <Row icon={PenLine} title="AI Writer" onPress={() => router.push("/writer")} /> : null}
          <Row icon={ChartNoAxesColumn} title="Search Console" onPress={() => router.push("/search-console")} />
          {shell?.admin && shell.attention > 0 ? (
            <Row icon={CircleAlert} title="Admin needs you" trailing={<CountBadge count={shell.attention} />} onPress={() => router.push("/admin")} />
          ) : null}
        </Group>
      </Section>
    </Screen>
  );
}

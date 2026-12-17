/**
 * Overview - the mobile counterpart of the web dashboard overview
 * (apps/web/src/app/dashboard/page.tsx): headline stats, website health
 * rows and the latest open changes. Polls faster while a scan is running,
 * matching the web dashboard's live cadence.
 */

import { useFocusEffect, useRouter, type ErrorBoundaryProps } from "expo-router";
import { ChevronRight, PenLine, Plus } from "lucide-react-native";
import { useCallback, useRef } from "react";
import { BackHandler, Platform, Pressable, Text, ToastAndroid, View } from "react-native";

import { RouteError } from "@/components/error-boundary";
import { KavoMark } from "@/components/ask/kavo-loader";
import { HealthDot, SeverityBadge, WebsiteStatusBadge } from "@/components/badges";
import { Screen } from "@/components/screen";
import {
  Button,
  Card,
  CardTitle,
  Divider,
  EmptyState,
  ErrorState,
  LoadingState,
  Mono,
  Small,
  StatTile,
} from "@/components/ui";
import { api } from "@/lib/api";
import { hostOf, timeAgo } from "@/lib/format";
import { activeInterval, useLive } from "@/lib/live";
import { fonts, gold, radius, severityColors, type Severity } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

/**
 * Compact open-changes count chip tinted by the site's highest open severity
 * (dot + count). The full labeled SeverityBadge lives on the change rows.
 */
function OpenChangesBadge({ severity, count }: { severity: Severity; count: number }) {
  const { palette } = useTheme();
  const c = severityColors(palette, severity);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderRadius: radius.pill,
        backgroundColor: c.bg,
        paddingHorizontal: 10,
        paddingVertical: 4,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.dot }} />
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 12, color: c.text }}>
        {count} open
      </Text>
    </View>
  );
}

/** Card header: CardTitle left + small "View all" action right. */
function CardHeader({ title, onViewAll }: { title: string; onViewAll?: () => void }) {
  const { palette } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 4,
      }}
    >
      <CardTitle>{title}</CardTitle>
      {onViewAll ? (
        <Pressable onPress={onViewAll} hitSlop={8}>
          <Small color={palette.accent}>View all</Small>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function OverviewScreen() {
  const router = useRouter();
  const { palette } = useTheme();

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

  // Cached from the tab shell's own read, so this costs nothing on open.
  const { data: me } = useLive(api.me, [], { interval: 0, cache: "me" });

  const { data, error, loading, refreshing, refresh, reload } = useLive(api.overview, [], {
    cache: "overview",
    interval: (d) => activeInterval(Boolean(d?.websites.some((w) => w.scanInProgress)), 15000),
  });

  if (loading && !data) {
    return (
      <Screen title="Home">
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen title="Home" refreshing={refreshing} onRefresh={() => void refresh()}>
        <ErrorState
          message={error?.message ?? "Could not load your overview."}
          onRetry={() => void reload()}
        />
      </Screen>
    );
  }

  const { stats, websites, recentChanges } = data;

  return (
    <Screen
      title="Home"
      subtitle={data.workspace.name}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      {/* Headline stats - 2x2 tile grid. */}
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <StatTile label="Websites" value={stats.websites} gradient={palette.gradientMint} />
          <StatTile
            label="Open changes"
            value={stats.openChanges}
            gradient={palette.gradientCoral}
          />
        </View>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <StatTile label="Pages monitored" value={stats.pages} />
          <StatTile label="Baselined pages" value={stats.baselinedPages} />
        </View>
      </View>

      <Pressable
        onPress={() => router.navigate("/ask")}
        accessibilityRole="button"
        accessibilityLabel="Open Ask Kavo"
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          padding: 18,
          borderRadius: radius.card,
          backgroundColor: gold.ink,
          opacity: pressed ? 0.9 : 1,
          transform: [{ scale: pressed ? 0.99 : 1 }],
        })}
      >
        <KavoMark size={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 17, color: "#ffffff" }}>Ask Kavo</Text>
            <View style={{ borderRadius: radius.pill, backgroundColor: gold.gold, paddingHorizontal: 7, paddingVertical: 1 }}>
              <Text style={{ fontFamily: fonts.bodyBold, fontSize: 10, color: gold.ink }}>BETA</Text>
            </View>
          </View>
          <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: gold.boneSoft }}>
            Your AI website engineer: audits, fixes and safe deploys
          </Text>
        </View>
        <ChevronRight size={18} color="#ffffff" />
      </Pressable>

      {me?.aiWriter ? (
        <Pressable
          onPress={() => router.push("/writer")}
          accessibilityRole="button"
          accessibilityLabel="Open the AI Writer"
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            padding: 18,
            borderRadius: radius.card,
            backgroundColor: palette.ink,
            opacity: pressed ? 0.85 : 1,
            transform: [{ scale: pressed ? 0.99 : 1 }],
          })}
        >
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: palette.primary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <PenLine size={20} color={palette.primaryContrast} strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, color: palette.inkInverse }}>
              AI Writer
            </Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 13, color: palette.inkInverse, opacity: 0.75 }}>
              Keyword ideas and blog posts that rank
            </Text>
          </View>
          <ChevronRight size={18} color={palette.inkInverse} />
        </Pressable>
      ) : null}

      <Card>
        <CardHeader
          title="Your websites"
          onViewAll={websites.length > 0 ? () => router.push("/(tabs)/websites") : undefined}
        />
        {websites.length === 0 ? (
          <EmptyState
            title="Add your first website"
            message="MyKavo finds its pages, takes a baseline, then tells you the moment something changes."
            action={
              <Button
                title="Add a website"
                size="sm"
                icon={<Plus size={15} color={palette.primaryContrast} />}
                onPress={() => router.push("/website/new")}
              />
            }
          />
        ) : (
          websites.slice(0, 8).map((w, i) => (
            <View key={w.id}>
              {i > 0 ? <Divider /> : null}
              <Pressable
                onPress={() => router.push(`/website/${w.id}`)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 12,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <HealthDot health={w.health} size={10} />
                <View style={{ flex: 1, gap: 3 }}>
                  <CardTitle numberOfLines={1}>{w.name}</CardTitle>
                  <Mono
                    numberOfLines={1}
                    color={palette.inkFaint}
                    style={{ fontSize: 12, lineHeight: 16 }}
                  >
                    {hostOf(w.url)}
                  </Mono>
                  <WebsiteStatusBadge status={w.status} />
                </View>
                <View style={{ alignItems: "flex-end", gap: 4 }}>
                  {w.openChanges > 0 && w.highestOpenSeverity ? (
                    <OpenChangesBadge severity={w.highestOpenSeverity} count={w.openChanges} />
                  ) : null}
                  {w.scanInProgress ? <Small color={palette.accent}>Scanning</Small> : null}
                </View>
                <ChevronRight size={16} color={palette.inkFaint} />
              </Pressable>
            </View>
          ))
        )}
      </Card>

      <Card>
        <CardHeader
          title="Recent changes"
          onViewAll={recentChanges.length > 0 ? () => router.push("/(tabs)/changes") : undefined}
        />
        {recentChanges.length === 0 ? (
          <EmptyState title="No open changes" message="All quiet. Your sites look stable." />
        ) : (
          recentChanges.map((c, i) => (
            <View key={c.id}>
              {i > 0 ? <Divider /> : null}
              <Pressable
                onPress={() => router.push(`/change/${c.id}`)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  paddingVertical: 12,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <SeverityBadge severity={c.severity} />
                  <CardTitle numberOfLines={2}>{c.title}</CardTitle>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Small numberOfLines={1}>{c.websiteName}</Small>
                    <Small color={palette.inkFaint}>{timeAgo(c.detectedAt)}</Small>
                  </View>
                </View>
                <ChevronRight size={16} color={palette.inkFaint} />
              </Pressable>
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}

/**
 * Websites tab - mobile counterpart of the web dashboard's
 * /dashboard/websites table: one row per website on the canvas (initial
 * tile tinted by status, name, host and page count, status and tag chips),
 * and the big round button to add a site.
 */

import { useRouter, type ErrorBoundaryProps } from "expo-router";
import { ChevronRight, Plus } from "lucide-react-native";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RouteError } from "@/components/error-boundary";
import { WebsiteStatusBadge } from "@/components/badges";
import { Screen } from "@/components/screen";
import { Button, Card, EmptyState, ErrorState, Fab, ListRow, LoadingState, Thumb } from "@/components/ui";
import { api } from "@/lib/api";
import { hostOf, isInFuture } from "@/lib/format";
import { useLive } from "@/lib/live";
import { BAR_HEIGHT } from "@/lib/tab-geometry";
import { fonts, radius } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

/** How many tag chips a row shows before collapsing into "+N" (web parity). */
const ROW_TAG_LIMIT = 3;

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function WebsitesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { palette } = useTheme();
  const { data, error, loading, refreshing, refresh, reload } = useLive(api.websites, [], {
    cache: "websites",
    interval: 20000,
  });

  const websites = data?.websites ?? [];

  return (
    <View style={{ flex: 1 }}>
      <Screen
        title="Websites"
        subtitle={data ? `${websites.length} monitored` : undefined}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
      >
        {loading && !data ? (
          <LoadingState />
        ) : error && !data ? (
          <ErrorState message={error.message} onRetry={() => void reload()} />
        ) : websites.length === 0 ? (
          <Card>
            <EmptyState
              title="No websites yet"
              message="Add a site and MyKavo finds its pages, takes a baseline, then tells you when something changes."
              action={
                <Button
                  title="Add your first website"
                  icon={<Plus size={16} color={palette.primaryContrast} />}
                  onPress={() => router.push("/website/new")}
                />
              }
            />
          </Card>
        ) : (
          <View style={{ gap: 4 }}>
            {websites.map((website) => {
              const tags = website.tags ?? [];
              const muted = isInFuture(website.muteAlertsUntil);
              const pageCount = website._count.monitoredPages;
              const tone =
                website.status === "ERROR" ? "critical" : website.status === "ACTIVE" ? "success" : website.status === "PAUSED" ? "neutral" : "gold";
              return (
                <ListRow
                  key={website.id}
                  onPress={() => router.push(`/website/${website.id}`)}
                  accessibilityLabel={`${website.name}, ${hostOf(website.url)}`}
                  thumb={
                    <Thumb tone={tone}>
                      <Text style={{ fontFamily: fonts.headingSemiBold, fontSize: 22, color: palette.ink }}>
                        {(website.name.trim()[0] ?? "?").toUpperCase()}
                      </Text>
                    </Thumb>
                  }
                  title={website.name}
                  meta={`${hostOf(website.url)} · ${pageCount} ${pageCount === 1 ? "page" : "pages"}`}
                  below={
                    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4 }}>
                      <WebsiteStatusBadge status={website.status} />
                      {muted ? (
                        <View style={{ borderRadius: radius.pill, backgroundColor: palette.infoSoft, paddingHorizontal: 8, paddingVertical: 2 }}>
                          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 11, color: palette.info }}>Muted</Text>
                        </View>
                      ) : null}
                      {tags.slice(0, ROW_TAG_LIMIT).map((tag) => (
                        <View key={tag} style={{ borderRadius: radius.pill, backgroundColor: palette.surface, paddingHorizontal: 8, paddingVertical: 2 }}>
                          <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 11, color: palette.inkSecondary }}>{tag}</Text>
                        </View>
                      ))}
                      {tags.length > ROW_TAG_LIMIT ? (
                        <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 11, color: palette.inkFaint }}>
                          +{tags.length - ROW_TAG_LIMIT}
                        </Text>
                      ) : null}
                    </View>
                  }
                  trailing={<ChevronRight size={18} color={palette.inkFaint} />}
                />
              );
            })}
          </View>
        )}
      </Screen>
      <Fab onPress={() => router.push("/website/new")} label="Add a website" bottom={insets.bottom + 12 + BAR_HEIGHT + 18}>
        <Plus size={28} color={palette.primaryContrast} strokeWidth={2.2} />
      </Fab>
    </View>
  );
}

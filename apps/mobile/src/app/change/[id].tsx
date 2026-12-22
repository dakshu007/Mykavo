/**
 * Change detail - mobile counterpart of the web dashboard's
 * dashboard/changes/[id] page: badges + title header, before/after values,
 * screenshots with diff, broken links, notes thread, triage actions and the
 * technical details list.
 */

import { Image } from "expo-image";
import { useLocalSearchParams, type ErrorBoundaryProps } from "expo-router";
import { ArrowRight } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";

import { RouteError } from "@/components/error-boundary";
import { CategoryChip, ChangeStatusBadge, SeverityBadge } from "@/components/badges";
import { KavoPal } from "@/components/kavo-pal";
import { Screen } from "@/components/screen";
import {
  Body,
  Button,
  Card,
  Divider,
  ErrorState,
  LoadingState,
  MicroLabel,
  Mono,
  Small,
  Section,
} from "@/components/ui";
import { api, authedImageSource, diffPath, screenshotPath } from "@/lib/api";
import { changeQuestion } from "@/lib/ask/thread";
import { formatDateTime, pathOf, timeAgo } from "@/lib/format";
import { useLive } from "@/lib/live";
import { categoryLabels, fonts, gold, radius, severityColors, type } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import { useGoToTab } from "@/lib/use-go-to-tab";
import type { ChangeDetail } from "@/lib/types";

/**
 * "Ask Kavo about this": the web's ink strip, opening a new chat with the
 * change prefilled in the web's exact wording, ready to send.
 */
function AskKavoStrip({ change }: { change: ChangeDetail }) {
  const goToTab = useGoToTab();
  const question = changeQuestion({
    id: change.id,
    title: change.title,
    websiteUrl: change.websiteUrl,
    pagePath: change.pageUrl ? pathOf(change.pageUrl) : null,
  });
  return (
    <Pressable
      onPress={() => goToTab({ pathname: "/ask", params: { q: question } })}
      accessibilityRole="button"
      accessibilityLabel="Ask Kavo about this change"
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        borderRadius: radius.card,
        backgroundColor: gold.ink,
        padding: 16,
        opacity: pressed ? 0.9 : 1,
      })}
    >
      <KavoPal size={42} still outlined={false} />
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: "#ffffff" }}>
        Not sure what this means or how to fix it? Kavo can explain the cause and write the fix.
      </Text>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          borderRadius: radius.pill,
          backgroundColor: gold.gold,
          paddingHorizontal: 12,
          paddingVertical: 8,
        }}
      >
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, color: gold.ink }}>Ask Kavo</Text>
        <ArrowRight size={14} color={gold.ink} />
      </View>
    </Pressable>
  );
}

/** Full-width screenshot: tall full-page capture cropped from the top. */
function Screenshot({ path }: { path: string }) {
  const { palette } = useTheme();
  return (
    <Image
      source={authedImageSource(path)}
      contentFit="cover"
      contentPosition="top"
      style={{
        width: "100%",
        aspectRatio: 16 / 10,
        borderRadius: radius.tile,
        backgroundColor: palette.surface,
      }}
    />
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const { palette } = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        paddingVertical: 10,
      }}
    >
      <Small color={palette.inkFaint}>{label}</Small>
      {mono ? (
        <Mono color={palette.ink} numberOfLines={1} style={{ flexShrink: 1 }}>
          {value}
        </Mono>
      ) : (
        <Small color={palette.ink} numberOfLines={1} style={{ flexShrink: 1, textAlign: "right" }}>
          {value}
        </Small>
      )}
    </View>
  );
}

/** The quieter choices, side by side. "Reviewed" only while the change is new. */
const SECONDARY_ACTIONS = [
  { key: "review", title: "Reviewed" },
  { key: "resolve", title: "Resolved" },
  { key: "ignore", title: "Ignore" },
] as const;

function ActionsCard({
  change,
  reload,
}: {
  change: ChangeDetail;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      Alert.alert(err instanceof Error ? err.message : "Something went wrong");
    }
    await reload();
    setBusy(null);
  }

  const isOpen = change.status === "NEW" || change.status === "REVIEWED";
  const isClosed =
    change.status === "APPROVED" || change.status === "RESOLVED" || change.status === "IGNORED";

  return (
    <Section title="Actions">
    <Card>
      <View style={{ gap: 10, marginTop: 0 }}>
        {isOpen ? (
          <Button
            title="Approve change"
            variant="primary"
            loading={busy === "approve"}
            disabled={busy !== null}
            onPress={() => void run("approve", () => api.triageChange(change.id, "approve"))}
          />
        ) : null}
        {change.canUpdateBaseline ? (
          <Button
            title="Approve & update baseline"
            variant="dark"
            loading={busy === "baseline"}
            disabled={busy !== null}
            onPress={() => void run("baseline", () => api.updateBaselineFromChange(change.id))}
          />
        ) : null}
        {isOpen ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(change.status === "NEW" ? SECONDARY_ACTIONS : SECONDARY_ACTIONS.slice(1)).map((a) => (
                <Button
                  key={a.key}
                  title={a.title}
                  variant="secondary"
                  size="sm"
                  loading={busy === a.key}
                  disabled={busy !== null}
                  onPress={() => void run(a.key, () => api.triageChange(change.id, a.key))}
                  style={{ flex: 1 }}
                />
              ))}
          </View>
        ) : null}
        {isClosed ? (
          <Button
            title="Reopen"
            variant="secondary"
            loading={busy === "reopen"}
            disabled={busy !== null}
            onPress={() => void run("reopen", () => api.triageChange(change.id, "reopen"))}
          />
        ) : null}
      </View>
    </Card>
    </Section>
  );
}

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function ChangeDetailScreen() {
  const { palette } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, error, loading, refreshing, refresh, reload } = useLive(
    () => api.changeDetail(id),
    [id],
    { interval: 30000, cache: "change" },
  );

  const change = data?.change ?? null;

  if (!change) {
    return (
      <Screen title="Change" refreshing={refreshing} onRefresh={() => void refresh()}>
        {error && !loading ? (
          <ErrorState message={error.message} onRetry={() => void reload()} />
        ) : (
          <LoadingState />
        )}
      </Screen>
    );
  }

  const pagePath = change.pageUrl ? pathOf(change.pageUrl) : null;
  const hasValues = change.previousValue !== null || change.currentValue !== null;
  const hasShots = change.previousSnapshotId !== null || change.currentSnapshotId !== null;

  return (
    <Screen title="Change" refreshing={refreshing} onRefresh={() => void refresh()}>
      {/* Header */}
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <SeverityBadge severity={change.severity} />
          <CategoryChip category={change.category} />
          <ChangeStatusBadge status={change.status} />
        </View>
        <Text style={[type.h2, { color: palette.ink }]}>{change.title}</Text>
        <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 6 }}>
          <Small>{change.websiteName}</Small>
          {pagePath ? <Mono numberOfLines={1}>{pagePath}</Mono> : <Small>Site-wide</Small>}
          <Small color={palette.inkFaint}>{formatDateTime(change.detectedAt)}</Small>
        </View>
        <Body>{change.description}</Body>
      </View>

      <AskKavoStrip change={change} />

      {/* Before / after values */}
      {hasValues ? (
        <Section title="Before and after">
        <Card>
          <View style={{ gap: 12, marginTop: 0 }}>
            <View style={{ gap: 6 }}>
              <MicroLabel>Baseline</MicroLabel>
              <View
                style={{
                  backgroundColor: palette.successSoft,
                  borderRadius: radius.field,
                  padding: 12,
                }}
              >
                <Mono color={palette.successStrong} numberOfLines={6}>
                  {change.previousValue ?? "-"}
                </Mono>
              </View>
            </View>
            <View style={{ gap: 6 }}>
              <MicroLabel>Current</MicroLabel>
              <View
                style={{
                  backgroundColor: palette.criticalSoft,
                  borderRadius: radius.field,
                  padding: 12,
                }}
              >
                <Mono color={palette.criticalStrong} numberOfLines={6}>
                  {change.currentValue ?? "-"}
                </Mono>
              </View>
            </View>
          </View>
        </Card>
        </Section>
      ) : null}

      {/* Screenshots */}
      {hasShots ? (
        <Section title="Screenshots">
        <Card>
          <View style={{ gap: 14, marginTop: 0 }}>
            {change.previousSnapshotId ? (
              <View style={{ gap: 6 }}>
                <MicroLabel>Before</MicroLabel>
                <Screenshot path={screenshotPath(change.previousSnapshotId)} />
              </View>
            ) : null}
            {change.currentSnapshotId ? (
              <View style={{ gap: 6 }}>
                <MicroLabel>After</MicroLabel>
                <Screenshot path={screenshotPath(change.currentSnapshotId)} />
              </View>
            ) : null}
            {change.hasDiff ? (
              <View style={{ gap: 6 }}>
                <MicroLabel>Diff</MicroLabel>
                <Screenshot path={diffPath(change.id)} />
              </View>
            ) : null}
          </View>
        </Card>
        </Section>
      ) : null}

      {/* Broken links */}
      {change.brokenLinks.length > 0 ? (
        <Section title={`Broken links (${change.brokenLinks.length})`}>
        <Card>
          <View style={{ marginTop: 0 }}>
            {change.brokenLinks.map((link, index) => (
              <View key={link.url}>
                {index > 0 ? <Divider /> : null}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingVertical: 12,
                  }}
                >
                  <Mono numberOfLines={1} color={palette.ink} style={{ flex: 1 }}>
                    {link.url}
                  </Mono>
                  <View
                    style={{
                      borderRadius: radius.pill,
                      backgroundColor: palette.criticalSoft,
                      paddingHorizontal: 10,
                      paddingVertical: 2,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: fonts.bodySemiBold,
                        fontSize: 12,
                        color: palette.criticalStrong,
                      }}
                    >
                      {link.status !== null ? `HTTP ${link.status}` : "Unreachable"}
                    </Text>
                  </View>
                  <Small color={palette.inkFaint}>
                    on {link.pageCount} page{link.pageCount === 1 ? "" : "s"}
                  </Small>
                </View>
              </View>
            ))}
          </View>
        </Card>
        </Section>
      ) : null}

      {/* Notes (read-only in the app) */}
      {change.notes.length > 0 ? (
        <Section title="Notes">
        <Card>
          <View style={{ marginTop: 0 }}>
            {change.notes.map((note, index) => (
              <View key={note.id}>
                {index > 0 ? <Divider /> : null}
                <View style={{ paddingVertical: 12, gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                    <Small color={palette.ink} style={{ fontFamily: fonts.bodySemiBold }}>
                      {note.authorName}
                    </Small>
                    <Small color={palette.inkFaint}>{timeAgo(note.createdAt)}</Small>
                  </View>
                  <Body>{note.body}</Body>
                </View>
              </View>
            ))}
          </View>
        </Card>
        </Section>
      ) : null}

      {/* Triage actions */}
      <ActionsCard change={change} reload={reload} />

      {/* Technical details */}
      <Section title="Details">
      <Card list>
        <View>
          <DetailRow label="Type" value={change.changeType} mono />
          <Divider />
          <DetailRow label="Category" value={categoryLabels[change.category]} />
          <Divider />
          <DetailRow label="Severity" value={severityColors(palette, change.severity).label} />
          <Divider />
          <DetailRow label="Website" value={change.websiteName} />
          <Divider />
          <DetailRow label="Detected" value={formatDateTime(change.detectedAt)} />
        </View>
      </Card>
      </Section>
    </Screen>
  );
}

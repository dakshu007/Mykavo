/**
 * Changes list - mobile counterpart of the web dashboard's
 * dashboard/changes page: a single card list with severity + status badges
 * per row, under one compact row of filters.
 *
 * The filters were three rows of chips, which took the top third of the
 * screen and pushed the first change below the fold - the page spent its best
 * space on controls rather than on the thing you opened it to see. They are
 * now three selects that state their current value; see components/
 * filter-select.tsx.
 */

import { useRouter, type ErrorBoundaryProps } from "expo-router";
import {
  Activity,
  ChevronRight,
  Code,
  FileText,
  Gauge,
  Image as ImageIcon,
  Link2,
  MousePointerClick,
  Search,
  type LucideIcon,
} from "lucide-react-native";
import { memo, useState } from "react";
import { Text, View } from "react-native";

import { RouteError } from "@/components/error-boundary";
import { SeverityBadge, ChangeStatusBadge } from "@/components/badges";
import { FilterSelect, type FilterOption } from "@/components/filter-select";
import { Screen } from "@/components/screen";
import { Button, Card, EmptyState, ErrorState, ListRow, LoadingState, Thumb } from "@/components/ui";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useLive } from "@/lib/live";
import { categoryLabels, fonts, severityColors, type ChangeCategory, type Severity } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import type { ChangeListItem } from "@/lib/types";

type StatusFilter = "open" | "all";

const STATUS_OPTIONS: FilterOption<StatusFilter>[] = [
  { value: "open", label: "Open", hint: "Still needs a decision" },
  { value: "all", label: "All changes", hint: "Including reviewed, approved and ignored" },
];

const SEVERITY_OPTIONS: FilterOption<Severity | undefined>[] = [
  { value: undefined, label: "Any severity" },
  { value: "CRITICAL", label: "Critical", hint: "Something is broken or gone" },
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
  { value: "INFO", label: "Info", hint: "Noted, not alarming" },
];

const CATEGORY_OPTIONS: FilterOption<ChangeCategory | undefined>[] = [
  { value: undefined, label: "Any type" },
  ...(Object.keys(categoryLabels) as ChangeCategory[]).map((value) => ({
    value: value as ChangeCategory | undefined,
    label: categoryLabels[value],
  })),
];

const CATEGORY_ICONS: Record<ChangeCategory, LucideIcon> = {
  AVAILABILITY: Activity,
  VISUAL: ImageIcon,
  SEO: Search,
  CONTENT: FileText,
  LINKS: Link2,
  SCRIPT: Code,
  PERFORMANCE: Gauge,
  CONVERSION: MousePointerClick,
};

function toneFor(severity: Severity): "critical" | "warning" | "gold" | "neutral" {
  if (severity === "CRITICAL" || severity === "HIGH") return "critical";
  if (severity === "MEDIUM") return "warning";
  if (severity === "LOW") return "gold";
  return "neutral";
}

const ChangeRow = memo(function ChangeRow({ change }: { change: ChangeListItem }) {
  const { palette } = useTheme();
  const router = useRouter();
  const Icon = CATEGORY_ICONS[change.category] ?? Activity;
  return (
    <ListRow
      onPress={() => router.push(`/change/${change.id}`)}
      accessibilityLabel={`${severityColors(palette, change.severity).label}: ${change.title}`}
      thumb={
        <Thumb tone={toneFor(change.severity)}>
          <Icon size={22} color={palette.ink} strokeWidth={1.9} />
        </Thumb>
      }
      title={change.title}
      meta={
        <Text numberOfLines={1} style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: palette.inkSecondary }}>
          {change.websiteName}
          {" · "}
          {change.pagePath ?? "Site-wide"}
          {" · "}
          {timeAgo(change.detectedAt)}
        </Text>
      }
      below={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
          <SeverityBadge severity={change.severity} />
          <ChangeStatusBadge status={change.status} />
        </View>
      }
      trailing={<ChevronRight size={18} color={palette.inkFaint} />}
    />
  );
});

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function ChangesScreen() {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [severity, setSeverity] = useState<Severity | undefined>(undefined);
  const [category, setCategory] = useState<ChangeCategory | undefined>(undefined);

  const { data, error, loading, refreshing, refresh, reload } = useLive(
    () => api.changes({ status, severity, category }),
    [status, severity, category],
    { interval: 20000, cache: "changes" },
  );

  const hasRefinement = severity !== undefined || category !== undefined;

  const subtitle = data
    ? `${data.total} ${status === "all" ? "total" : "open"}`
    : undefined;

  let body: React.ReactNode;
  if (loading && !data) {
    body = <LoadingState />;
  } else if (error && !data) {
    body = <ErrorState message={error.message} onRetry={() => void reload()} />;
  } else if (data) {
    let list: React.ReactNode;
    if (data.changes.length === 0) {
      if (data.websites.length === 0) {
        // No website in the workspace has ever produced a change event.
        list = (
          <EmptyState
            title="No changes detected yet"
            message="Once a website is scanned again after its baseline, meaningful changes - visual, SEO, links, scripts, performance - appear here with severity and before-and-after views."
          />
        );
      } else if (hasRefinement) {
        list = (
          <EmptyState
            title="Nothing matches these filters"
            message="Changes were detected, just none with this combination of severity, category, or status."
            action={
              <Button
                title="Clear filters"
                variant="secondary"
                size="sm"
                onPress={() => {
                  setSeverity(undefined);
                  setCategory(undefined);
                }}
              />
            }
          />
        );
      } else {
        list = (
          <EmptyState
            title="You're all caught up"
            message="Everything detected has been approved, resolved, or ignored."
            action={
              <Button
                title="View all changes"
                variant="secondary"
                size="sm"
                onPress={() => setStatus("all")}
              />
            }
          />
        );
      }
    } else {
      list = data.changes.map((change) => <ChangeRow key={change.id} change={change} />);
    }
    body = data.changes.length === 0 ? <Card>{list}</Card> : <View style={{ gap: 4 }}>{list}</View>;
  } else {
    body = <LoadingState />;
  }

  return (
    <Screen
      title="Changes"
      subtitle={subtitle}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 12,
        }}
      >
        <FilterSelect
          label="Status"
          value={status}
          options={STATUS_OPTIONS}
          isDefault={status === "open"}
          onChange={setStatus}
        />
        <FilterSelect
          label="Severity"
          value={severity}
          options={SEVERITY_OPTIONS}
          isDefault={severity === undefined}
          onChange={setSeverity}
        />
        <FilterSelect
          label="Type"
          value={category}
          options={CATEGORY_OPTIONS}
          isDefault={category === undefined}
          onChange={setCategory}
        />
      </View>
      {body}
    </Screen>
  );
}

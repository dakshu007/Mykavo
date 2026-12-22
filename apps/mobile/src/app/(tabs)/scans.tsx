/**
 * Scan history tab - mobile counterpart of the web dashboard's
 * /dashboard/scans table: every scan across the workspace with status,
 * trigger, page counts, duration and start time. Polls faster while a
 * scan is queued or running.
 */

import { useRouter, type ErrorBoundaryProps } from "expo-router";

import { RouteError } from "@/components/error-boundary";
import { Screen } from "@/components/screen";
import { ScanRow } from "@/components/scan-row";
import { Card, EmptyState, ErrorState, Group, LoadingState } from "@/components/ui";
import { api } from "@/lib/api";
import { activeInterval, useLive } from "@/lib/live";

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function ScansScreen() {
  const router = useRouter();
  const { data, error, loading, refreshing, refresh, reload } = useLive(
    () => api.scans(),
    [],
    {
      cache: "scans",
      interval: (d) =>
        activeInterval(
          Boolean(d?.scans.some((s) => s.status === "QUEUED" || s.status === "RUNNING")),
          20000,
        ),
    },
  );

  const scans = data?.scans ?? [];

  return (
    <Screen
      title="Scan history"
      subtitle={scans.length > 0 ? `Last ${scans.length} ${scans.length === 1 ? "scan" : "scans"}` : undefined}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
    >
      {loading && !data ? (
        <LoadingState />
      ) : error && !data ? (
        <ErrorState message={error.message} onRetry={() => void reload()} />
      ) : scans.length === 0 ? (
        <Card>
          <EmptyState
            title="No scans yet"
            message="Run your first scan from a website page"
          />
        </Card>
      ) : (
        <Group>
          {scans.map((scan) => (
            <ScanRow key={scan.id} title={scan.websiteName} scan={scan} onPress={() => router.push(`/scan/${scan.id}`)} />
          ))}
        </Group>
      )}
    </Screen>
  );
}

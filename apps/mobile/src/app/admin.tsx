/**
 * Admin: every operator tool in one place. What needs you comes first, then
 * how MyKavo is doing right now, then all the tools in three groups with a
 * search over them, then what just happened.
 *
 * Operator-only. Each endpoint re-checks the allowlist on the server, so what
 * is shown here is convenience, not the boundary.
 */

import { useRouter, type ErrorBoundaryProps } from "expo-router";
import { CircleCheck, Info, OctagonAlert, TriangleAlert } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ADMIN_ICONS } from "@/components/admin-nav";
import { FEED_ICON } from "@/components/admin";
import { RouteError } from "@/components/error-boundary";
import { Screen } from "@/components/screen";
import { Card, CountBadge, EmptyState, ErrorState, Group, LoadingState, Row, SearchField, Section, Small, StatTile } from "@/components/ui";
import { api } from "@/lib/api";
import { ADMIN_GROUPS, adminToolsFor, searchTools, type AdminTool } from "@/lib/admin-tools";
import { timeAgo } from "@/lib/format";
import { useLive } from "@/lib/live";
import { fonts } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import type { AdminPulse } from "@/lib/types";

const money = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toFixed(n % 1 === 0 ? 0 : 2)}`);

/** What each tool has to say for itself right now, from the live reading. */
function toolNote(tool: AdminTool, pulse: AdminPulse | null): string {
  if (!pulse) return tool.description;
  switch (tool.id) {
    case "command":
      return `${pulse.scans.total24h} scans today, ${pulse.scans.failed24h} failed`;
    case "users":
      return `${pulse.users.total} accounts, ${pulse.users.today} new today`;
    case "tracking":
      return `${pulse.users.online} online, ${pulse.users.activeToday} active today`;
    case "app-requests":
      return pulse.inbox.appRequestsPending > 0 ? `${pulse.inbox.appRequestsPending} waiting for you` : "Nothing waiting";
    case "automations":
      return `${pulse.channels.email24h} emails sent today`;
    default:
      return tool.description;
  }
}

function NeedsYou({ pulse }: { pulse: AdminPulse }) {
  const { palette } = useTheme();
  const router = useRouter();
  const waiting = pulse.inbox.appRequestsPending;
  if (waiting === 0 && pulse.alerts.length === 0) {
    return (
      <Card style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <CircleCheck size={20} color={palette.successStrong} strokeWidth={2} />
        <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 16, lineHeight: 22, color: palette.ink }}>All calm. Nothing needs you.</Text>
      </Card>
    );
  }
  const tone = { critical: palette.criticalStrong, warning: palette.warningStrong, info: palette.inkSecondary } as const;
  const icon = { critical: OctagonAlert, warning: TriangleAlert, info: Info } as const;
  return (
    <Group>
      {waiting > 0 ? (
        <Row
          icon={ADMIN_ICONS["app-requests"]}
          title={`${waiting} app ${waiting === 1 ? "request" : "requests"} to approve`}
          caption="People waiting for the Android app"
          trailing={<CountBadge count={waiting} />}
          onPress={() => router.push("/app-requests")}
        />
      ) : null}
      {pulse.alerts.map((a, i) => {
        const Icon = icon[a.level];
        return (
          <Row
            key={`${a.title}-${i}`}
            leading={<Icon size={20} color={tone[a.level]} strokeWidth={2} />}
            title={a.title}
            caption={a.detail}
            onPress={() => router.push("/usage")}
          />
        );
      })}
    </Group>
  );
}

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function AdminScreen() {
  const { palette } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const me = useLive(api.me, [], { interval: 0, cache: "me" });
  const operator = me.data?.admin?.usage === true;
  const pulse = useLive(api.pulse, [operator], { interval: 30000, cache: "pulse", enabled: operator });

  const tools = adminToolsFor(me.data?.admin);

  if (!me.data) {
    return (
      <Screen title="Admin">
        {me.loading ? <LoadingState /> : <ErrorState message={me.error?.message ?? "Could not load your account."} onRetry={() => void me.reload()} />}
      </Screen>
    );
  }
  if (tools.length === 0) {
    return (
      <Screen title="Admin">
        <Card>
          <EmptyState title="Nothing here for this account" message="These tools are for the people who run MyKavo." />
        </Card>
      </Screen>
    );
  }

  const p = pulse.data;
  const searching = query.trim().length > 0;
  const found = searchTools(tools, query);
  const toolRow = (tool: AdminTool) => (
    <Row
      key={tool.id}
      icon={ADMIN_ICONS[tool.id]}
      title={tool.title}
      caption={toolNote(tool, p)}
      trailing={tool.id === "app-requests" && p && p.inbox.appRequestsPending > 0 ? <CountBadge count={p.inbox.appRequestsPending} /> : undefined}
      onPress={() => router.push(tool.href)}
    />
  );

  return (
    <Screen title="Admin" subtitle={p ? `Updated ${timeAgo(p.generatedAt).toLowerCase()}` : undefined} refreshing={pulse.refreshing} onRefresh={() => void pulse.refresh()}>
      <SearchField value={query} onChange={setQuery} placeholder="Find a tool: revenue, blog, signups" />

      {searching ? (
        found.length > 0 ? (
          <Group>{found.map(toolRow)}</Group>
        ) : (
          <Card>
            <Small>No tool matches that. Try another word.</Small>
          </Card>
        )
      ) : (
        <>
          {operator ? (
            p ? (
              <>
                <Section title="Needs you">
                  <NeedsYou pulse={p} />
                </Section>
                <Section title="Right now">
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <StatTile label={`${p.revenue.paying} paying`} value={`${money(p.revenue.mrrUsd)}/mo`} onPress={() => router.push("/usage")} />
                      <StatTile label={`online, ${p.users.activeToday} today`} value={p.users.online} onPress={() => router.push("/tracking")} />
                    </View>
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <StatTile label="signups today" value={p.users.today} onPress={() => router.push("/users")} />
                      <StatTile
                        label="scans failed today"
                        value={p.scans.failed24h}
                        tone={p.scans.failed24h > 0 ? palette.criticalStrong : undefined}
                        onPress={() => router.push("/usage")}
                      />
                    </View>
                  </View>
                </Section>
              </>
            ) : pulse.error ? (
              <Card>
                <ErrorState message={pulse.error.message} onRetry={() => void pulse.reload()} />
              </Card>
            ) : (
              <LoadingState />
            )
          ) : null}

          {ADMIN_GROUPS.map((group) => {
            const rows = tools.filter((t) => t.group === group);
            return rows.length > 0 ? (
              <Section key={group} title={group}>
                <Group>{rows.map(toolRow)}</Group>
              </Section>
            ) : null;
          })}

          {p && p.feed.length > 0 ? (
            <Section title="Just happened" action={{ label: "See all", onPress: () => router.push("/usage") }}>
              <Group>
                {p.feed.slice(0, 6).map((item) => (
                  <Row
                    key={item.id}
                    icon={FEED_ICON[item.kind]}
                    title={item.title}
                    caption={item.detail}
                    captionLines={1}
                    trailing={<Small color={palette.inkFaint}>{timeAgo(item.at)}</Small>}
                  />
                ))}
              </Group>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}

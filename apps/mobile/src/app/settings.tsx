/**
 * Settings: a page that slides up over the app, with a search over every
 * setting. Account, alerts, workspaces, plan, appearance and the rest.
 * Billing and member management stay on the web dashboard at mykavo.app.
 */

import Constants from "expo-constants";
import { useRouter, type ErrorBoundaryProps } from "expo-router";
import {
  BellRing,
  ChartNoAxesColumn,
  Check,
  CreditCard,
  FileText,
  LayoutGrid,
  LogOut,
  PenLine,
  Scale,
  Send,
  Server,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, Text, View } from "react-native";

import { RouteError } from "@/components/error-boundary";
import { Screen } from "@/components/screen";
import { Card, ErrorState, Group, LoadingState, Row, SearchField, Section, Small, Toggle } from "@/components/ui";
import { UserAvatar } from "@/components/user-avatar";
import { clearLiveCache } from "@/lib/live-cache";
import { api } from "@/lib/api";
import { isAdmin } from "@/lib/admin-tools";
import { API_BASE, authClient } from "@/lib/auth";
import { useLive } from "@/lib/live";
import {
  locallyRegisteredToken,
  pushUnavailableReason,
  registerForPush,
  unregisterFromPush,
} from "@/lib/push";
import { darkPalette, floatShadow, fonts, lightPalette, radius, type FxPalette } from "@/lib/theme";
import { useTheme, type ThemePreference } from "@/lib/theme-context";
import type { WorkspaceRole } from "@/lib/types";

const roleLabels: Record<WorkspaceRole, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
  VIEWER: "Viewer",
};

/**
 * Push alerts toggle.
 *
 * Shows the REASON when enabling fails (no EAS project id, permission denied
 * at OS level, offline) rather than silently flipping back. An alerting
 * product that looks switched on but delivers nothing is worse than one that
 * says plainly why it cannot.
 */
function PushAlerts() {
  const { palette } = useTheme();
  const [enabled, setEnabled] = useState(() => locallyRegisteredToken() !== null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState(false);

  // Decided synchronously, so a build that cannot do push renders the toggle
  // disabled from the first frame instead of offering a switch that fails.
  const [unavailable] = useState(() => pushUnavailableReason());

  async function toggle(next: boolean) {
    if (busy || unavailable) return;
    setBusy(true);
    setProblem(null);
    setTested(false);
    if (next) {
      const result = await registerForPush({ promptIfUndetermined: true });
      if (result.ok) {
        setEnabled(true);
      } else {
        setEnabled(false);
        // "unavailable" is not the user's problem to solve, so it is never
        // raised as an error here - the disabled state below already says so.
        setProblem(result.kind === "actionable" ? result.reason : null);
      }
    } else {
      const ok = await unregisterFromPush();
      if (ok) {
        setEnabled(false);
      } else {
        setProblem("Could not turn alerts off. Check your connection and try again.");
      }
    }
    setBusy(false);
  }

  async function sendTest() {
    if (testing) return;
    setTesting(true);
    setProblem(null);
    setTested(false);
    try {
      await api.sendTestPush();
      setTested(true);
    } catch (err) {
      setProblem(
        err instanceof Error ? err.message : "Could not send a test alert. Please try again.",
      );
    } finally {
      setTesting(false);
    }
  }

  const on = enabled && !unavailable;
  return (
    <Section
      title="Alerts"
      footnote={
        unavailable ??
        (on
          ? "Critical and high-severity changes reach this phone as soon as a scan finds them."
          : "Get a notification the moment a scan finds something important.")
      }
    >
      <Group>
        <Row
          icon={BellRing}
          title="Alerts on this phone"
          trailing={
            busy ? (
              <ActivityIndicator size="small" color={palette.ink} />
            ) : (
              <Toggle value={on} disabled={Boolean(unavailable)} onValueChange={(v) => void toggle(v)} accessibilityLabel="Alerts on this phone" />
            )
          }
        />
        {on ? (
          <Row
            icon={Send}
            title={testing ? "Sending a test alert" : "Send a test alert"}
            caption={tested ? "Sent. It should arrive in a few seconds. If nothing appears, alerts are not reaching this phone." : undefined}
            captionLines={4}
            trailing={testing ? <ActivityIndicator size="small" color={palette.ink} /> : undefined}
            onPress={() => void sendTest()}
          />
        ) : null}
      </Group>
      {problem ? (
        <View style={{ padding: 14, borderRadius: radius.field, backgroundColor: palette.criticalSoft }}>
          <Small color={palette.criticalStrong}>{problem}</Small>
        </View>
      ) : null}
    </Section>
  );
}

/** A tiny drawing of the app in one theme. */
function MiniScreen({ p }: { p: FxPalette }) {
  return (
    <View style={{ flex: 1, backgroundColor: p.canvas, padding: 7, gap: 5 }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: p.primary }} />
      <View style={{ height: 6, width: "70%", borderRadius: 3, backgroundColor: p.capsule }} />
      <View style={{ flex: 1, borderRadius: 6, backgroundColor: p.card, borderWidth: 1, borderColor: p.line }} />
      <View style={{ height: 11, borderRadius: 6, backgroundColor: p.chrome, borderWidth: 1, borderColor: p.line }} />
    </View>
  );
}

const THEMES: readonly { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function Appearance() {
  const { palette, preference, setPreference } = useTheme();
  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 12 }} accessibilityRole="radiogroup">
        {THEMES.map((t) => {
          const active = preference === t.value;
          return (
            <Pressable
              key={t.value}
              onPress={() => setPreference(t.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              style={{ flex: 1, alignItems: "center", gap: 10 }}
            >
              <View
                style={{
                  width: "100%",
                  maxWidth: 104,
                  height: 118,
                  borderRadius: 16,
                  padding: 2.5,
                  borderWidth: 2,
                  borderColor: active ? palette.ink : "transparent",
                }}
              >
                <View style={{ flex: 1, flexDirection: "row", borderRadius: 11, overflow: "hidden", borderWidth: 1, borderColor: palette.line }}>
                  {t.value !== "dark" ? <MiniScreen p={lightPalette} /> : null}
                  {t.value !== "light" ? <MiniScreen p={darkPalette} /> : null}
                </View>
              </View>
              <Text style={{ fontFamily: active ? fonts.bodySemiBold : fonts.bodyMedium, fontSize: 15, color: active ? palette.ink : palette.inkSecondary }}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

/** Closes Settings; also what Android's back button does. */
function DoneButton() {
  const { palette, theme } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
      accessibilityRole="button"
      hitSlop={6}
      style={({ pressed }) => ({
        height: 44,
        borderRadius: 22,
        paddingHorizontal: 18,
        justifyContent: "center",
        backgroundColor: palette.chrome,
        boxShadow: floatShadow(theme),
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, color: palette.ink }}>Done</Text>
    </Pressable>
  );
}

/** One group on the page, and the words that find it. */
interface SettingsBlock {
  key: string;
  words: string;
  node: ReactNode;
}

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function SettingsScreen() {
  const router = useRouter();
  const { palette } = useTheme();
  const [query, setQuery] = useState("");

  const { data, error, loading, refreshing, refresh, reload } = useLive(api.me, [], {
    interval: 0,
    cache: "me",
  });

  const [switching, setSwitching] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSwitchWorkspace(id: string) {
    if (switching) return;
    setSwitching(id);
    try {
      await api.switchWorkspace(id);
    } catch (err) {
      Alert.alert(err instanceof Error ? err.message : "Something went wrong");
      setSwitching(null);
      return;
    }
    await reload();
    setSwitching(null);
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // While still signed in: this phone must not keep getting the account's
      // alerts. Without a connection it gives up quickly and signs out anyway.
      await Promise.race([unregisterFromPush().catch(() => false), new Promise((done) => setTimeout(done, 4000))]);
      await authClient.signOut();
      await clearLiveCache();
      router.replace("/login");
    } catch (err) {
      Alert.alert(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setSigningOut(false);
    }
  }

  if (loading && !data) {
    return (
      <Screen title="Settings" headerLeft={null} headerRight={<DoneButton />}>
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen title="Settings" headerLeft={null} headerRight={<DoneButton />} refreshing={refreshing} onRefresh={() => void refresh()}>
        <ErrorState
          message={error?.message ?? "Could not load your account."}
          onRetry={() => void reload()}
        />
      </Screen>
    );
  }

  const { user, workspaces, plan } = data;
  // Set only while the workspace is on its Pro trial (absent on servers
  // that predate it).
  const trialEnds = plan.trialEndsAt ? new Date(plan.trialEndsAt) : null;
  const trialEndLabel =
    trialEnds && !Number.isNaN(trialEnds.getTime())
      ? trialEnds.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
      : null;
  const limitRows = [
    plan.limits.websites === null
      ? "Unlimited websites"
      : `Up to ${plan.limits.websites} website${plan.limits.websites === 1 ? "" : "s"}${
          trialEndLabel
            ? ` during the trial${typeof plan.paidWebsites === "number" ? ` (Pro has ${plan.paidWebsites})` : ""}`
            : ""
        }`,
    plan.limits.pagesPerSite === null ? "Unlimited pages per site" : `${plan.limits.pagesPerSite} pages per site`,
    plan.limits.scanFrequency === "DAILY" ? "Daily scans" : "Weekly scans",
    plan.limits.seats === null ? "Unlimited seats" : `${plan.limits.seats} seat${plan.limits.seats === 1 ? "" : "s"}`,
    ...(plan.limits.aiExplanationsPerMonth === undefined
      ? []
      : [
          plan.limits.aiExplanationsPerMonth === null
            ? "Unlimited AI explanations"
            : `${plan.limits.aiExplanationsPerMonth} AI explanations a month`,
        ]),
  ];

  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);

  const blocks: SettingsBlock[] = [
    {
      key: "account",
      words: `account profile name email two factor 2fa security ${user.name} ${user.email}`,
      node: (
        <Card style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <UserAvatar name={user.name} image={user.image} size={52} />
          <View style={{ flex: 1, gap: 1 }}>
            <Text numberOfLines={1} style={{ fontFamily: fonts.bodySemiBold, fontSize: 18, lineHeight: 24, color: palette.ink }}>
              {user.name}
            </Text>
            <Small numberOfLines={1}>{user.email}</Small>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 3 }}>
              <ShieldCheck size={14} color={user.twoFactorEnabled ? palette.successStrong : palette.inkFaint} strokeWidth={2} />
              <Small color={user.twoFactorEnabled ? palette.successStrong : palette.inkFaint} style={{ fontSize: 13, lineHeight: 17 }}>
                {user.twoFactorEnabled ? "Two-step sign-in is on" : "Two-step sign-in is off"}
              </Small>
            </View>
          </View>
        </Card>
      ),
    },
    {
      key: "appearance",
      words: "appearance theme dark light system mode colours",
      node: (
        <Section title="Appearance">
          <Appearance />
        </Section>
      ),
    },
    { key: "alerts", words: "alerts notifications push test phone", node: <PushAlerts /> },
    {
      key: "workspace",
      words: `workspace switch team role ${workspaces.map((w) => w.name).join(" ")}`,
      node: (
        <Section title={workspaces.length > 1 ? "Workspaces" : "Workspace"}>
          <Group>
            {workspaces.map((w) => (
              <Row
                key={w.id}
                leading={
                  <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: palette.soft, alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 15, color: palette.ink }}>{(w.name.trim()[0] ?? "?").toUpperCase()}</Text>
                  </View>
                }
                title={w.name}
                caption={roleLabels[w.role]}
                accessibilityLabel={w.isActive ? `${w.name}, active` : `Switch to ${w.name}`}
                trailing={
                  w.isActive ? (
                    <Check size={20} color={palette.ink} strokeWidth={2.2} />
                  ) : switching === w.id ? (
                    <ActivityIndicator size="small" color={palette.ink} />
                  ) : (
                    <Small color={palette.inkFaint}>Switch</Small>
                  )
                }
                onPress={w.isActive || switching !== null ? undefined : () => void handleSwitchWorkspace(w.id)}
              />
            ))}
          </Group>
        </Section>
      ),
    },
    {
      key: "plan",
      words: "plan billing trial limits upgrade invoice price free pro agency",
      node: (
        <Section
          title="Plan"
          footnote={
            trialEndLabel
              ? `Your Pro trial ends on ${trialEndLabel}. If you don't upgrade by then, this workspace moves to Free: 1 website, checked weekly. Your oldest monitored website stays monitored and any others are paused, not deleted. Baselines are kept; Free keeps 30 days of history.`
              : undefined
          }
        >
          <Card padded={false}>
            <View style={{ padding: 18, gap: 9 }}>
              <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 17, lineHeight: 23, color: palette.ink }}>{plan.name}</Text>
              {limitRows.map((row) => (
                <View key={row} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Check size={16} color={palette.successStrong} strokeWidth={2.2} />
                  <Small color={palette.ink} style={{ flex: 1 }}>
                    {row}
                  </Small>
                </View>
              ))}
            </View>
            <View style={{ height: 1, backgroundColor: palette.line, marginHorizontal: 18 }} />
            <Row
              icon={CreditCard}
              title={trialEndLabel ? "Keep Pro" : "Manage billing"}
              caption="Opens mykavo.app"
              external
              onPress={() => open("https://mykavo.app/dashboard/billing")}
            />
          </Card>
        </Section>
      ),
    },
    {
      key: "tools",
      words: "tools insights search console analytics clicks ai writer blog admin operator",
      node: (
        <Section title="Tools">
          <Group>
            <Row icon={ChartNoAxesColumn} title="Search Console" caption="Clicks, impressions and top queries" onPress={() => router.push("/search-console")} />
            {data.aiWriter ? (
              <Row icon={PenLine} title="AI Writer" caption="Keyword ideas, blog posts, WordPress drafts" onPress={() => router.push("/writer")} />
            ) : null}
            {isAdmin(data.admin) ? <Row icon={LayoutGrid} title="Admin" caption="Every tool for running MyKavo" onPress={() => router.push("/admin")} /> : null}
          </Group>
        </Section>
      ),
    },
    {
      key: "about",
      words: "about version backend server licences licenses open source privacy policy terms service legal",
      node: (
        <Section title="About">
          <Group>
            <Row icon={Smartphone} title="Version" value={Constants.expoConfig?.version ?? "unknown"} />
            <Row icon={Server} title="Server" value={API_BASE.replace(/^https?:\/\//, "")} />
            <Row icon={Scale} title="Open source licences" onPress={() => router.push("/licenses")} />
            <Row icon={ShieldCheck} title="Privacy policy" external onPress={() => open("https://mykavo.app/privacy")} />
            <Row icon={FileText} title="Terms of service" external onPress={() => open("https://mykavo.app/terms")} />
          </Group>
        </Section>
      ),
    },
    {
      key: "signout",
      words: "sign out log out logout",
      node: (
        <Group>
          <Row
            icon={LogOut}
            title={signingOut ? "Signing out" : "Sign out"}
            tone={palette.criticalStrong}
            disabled={signingOut}
            trailing={signingOut ? <ActivityIndicator size="small" color={palette.criticalStrong} /> : undefined}
            onPress={() => void handleSignOut()}
          />
        </Group>
      ),
    },
    // Admin accounts cannot be deleted, so the row is not offered to them.
    ...(isAdmin(data.admin)
      ? []
      : [
          {
            key: "delete",
            words: "delete account close remove data erase",
            node: (
              <Group>
                <Row
                  icon={Trash2}
                  title="Delete account"
                  caption="Deletes your account and all of your data"
                  tone={palette.criticalStrong}
                  onPress={() => router.push("/delete-account")}
                />
              </Group>
            ),
          },
        ]),
  ];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = blocks.filter((b) => words.every((w) => b.words.toLowerCase().includes(w)));

  return (
    <Screen title="Settings" headerLeft={null} headerRight={<DoneButton />} refreshing={refreshing} onRefresh={() => void refresh()}>
      <SearchField value={query} onChange={setQuery} placeholder="Search settings" />
      {visible.map((b) => (
        <View key={b.key}>{b.node}</View>
      ))}
      {visible.length === 0 ? (
        <Card>
          <Small>No setting matches that. Try another word.</Small>
        </Card>
      ) : null}
    </Screen>
  );
}

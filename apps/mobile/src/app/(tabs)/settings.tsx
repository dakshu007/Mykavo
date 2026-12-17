/**
 * Settings - account identity, workspace switching, plan limits, appearance
 * and session controls. Scoped to what makes sense on the phone: billing and
 * member management stay on the web dashboard at mykavo.app.
 */

import Constants from "expo-constants";
import { Image } from "expo-image";
import { useRouter, type ErrorBoundaryProps } from "expo-router";
import {
  Activity,
  BarChart3,
  Bell,
  Check,
  ChevronRight,
  MailQuestion,
  Megaphone,
  PenLine,
  Scale,
  Users,
  Workflow,
} from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  Switch,
  Text,
  View,
} from "react-native";

import { RouteError } from "@/components/error-boundary";
import { Screen } from "@/components/screen";
import {
  Button,
  Card,
  CardTitle,
  Divider,
  ErrorState,
  LoadingState,
  Mono,
  Pill,
  Small,
} from "@/components/ui";
import { clearLiveCache } from "@/lib/live-cache";
import { api, authedImageSource } from "@/lib/api";
import { API_BASE, authClient } from "@/lib/auth";
import { useLive } from "@/lib/live";
import {
  locallyRegisteredToken,
  pushUnavailableReason,
  registerForPush,
  unregisterFromPush,
} from "@/lib/push";
import { fonts, radius } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import type { WorkspaceRole } from "@/lib/types";

const roleLabels: Record<WorkspaceRole, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
  VIEWER: "Viewer",
};

/** 44px round avatar: user image when present, initial on primary-soft otherwise. */
function Avatar({ name, image }: { name: string; image: string | null }) {
  const { palette } = useTheme();
  if (image) {
    const source = image.startsWith("http") ? { uri: image } : authedImageSource(image);
    return (
      <Image
        source={source}
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface }}
        contentFit="cover"
      />
    );
  }
  return (
    <View
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: palette.primarySoft,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 18, color: palette.accent }}>
        {name.trim().charAt(0).toUpperCase() || "?"}
      </Text>
    </View>
  );
}

function TwoFactorChip({ enabled }: { enabled: boolean }) {
  const { palette } = useTheme();
  return (
    <View
      style={{
        borderRadius: radius.pill,
        backgroundColor: enabled ? palette.successSoft : palette.infoSoft,
        paddingHorizontal: 10,
        paddingVertical: 4,
        alignSelf: "flex-start",
      }}
    >
      <Text
        style={{
          fontFamily: fonts.bodySemiBold,
          fontSize: 12,
          color: enabled ? palette.successStrong : palette.info,
        }}
      >
        {enabled ? "2FA enabled" : "2FA off"}
      </Text>
    </View>
  );
}

/**
 * Push alerts toggle.
 *
 * Shows the REASON when enabling fails (no EAS project id, permission denied
 * at OS level, offline) rather than silently flipping back. An alerting
 * product that looks switched on but delivers nothing is worse than one that
 * says plainly why it cannot.
 */
function PushAlertsCard() {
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

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <Bell size={18} color={unavailable ? palette.inkFaint : palette.accent} />
        <CardTitle style={{ flex: 1 }} color={unavailable ? palette.inkSecondary : undefined}>
          Alerts on this phone
        </CardTitle>
        {busy ? (
          <ActivityIndicator size="small" color={palette.accent} />
        ) : (
          <Switch
            value={enabled && !unavailable}
            disabled={Boolean(unavailable)}
            onValueChange={(v) => void toggle(v)}
            trackColor={{ false: palette.line, true: palette.primary }}
            thumbColor={enabled && !unavailable ? palette.primaryContrast : palette.card}
          />
        )}
      </View>
      <Small>
        {unavailable
          ? unavailable
          : enabled
            ? "Critical and high-severity changes are pushed to this device as soon as a scan finds them."
            : "Turn on to get a notification the moment a scan finds something important - no need to open the app."}
      </Small>
      {enabled && !unavailable ? (
        <>
          <Button
            title={testing ? "Sending\u2026" : "Send a test alert"}
            variant="secondary"
            size="sm"
            loading={testing}
            onPress={() => void sendTest()}
            style={{ marginTop: 14, alignSelf: "flex-start" }}
          />
          {tested ? (
            <Small color={palette.successStrong} style={{ marginTop: 10 }}>
              Test alert sent. It should arrive in a few seconds - if nothing
              appears, alerts are not reaching this phone.
            </Small>
          ) : null}
        </>
      ) : null}
      {problem ? (
        <View
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: radius.field,
            backgroundColor: palette.criticalSoft,
          }}
        >
          <Small color={palette.criticalStrong}>{problem}</Small>
        </View>
      ) : null}
    </Card>
  );
}

/** A render error here stays on this screen: the bar, the menu and the other tabs keep working. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

export default function SettingsScreen() {
  const router = useRouter();
  const { palette, preference, setPreference } = useTheme();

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
      <Screen title="Settings">
        <LoadingState />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen title="Settings" refreshing={refreshing} onRefresh={() => void refresh()}>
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
  // Operator-only links. The server re-checks the same allowlist on every
  // admin endpoint, so these flags are convenience rather than the boundary -
  // but a row that 404s on tap is its own kind of broken.
  const admin = data.admin;
  const adminLinks = [
    admin?.users && { href: "/users" as const, icon: Users, title: "Users", description: "Who has signed up, and who has activated" },
    admin?.tracking && { href: "/tracking" as const, icon: Activity, title: "Tracking", description: "Who uses MyKavo where, and who is stuck" },
    admin?.appRequests && { href: "/app-requests" as const, icon: MailQuestion, title: "App requests", description: "Approve who gets the Android app" },
    admin?.automations && { href: "/automations" as const, icon: Workflow, title: "Automations", description: "Automated emails and flows, on or off" },
    admin?.marketing && { href: "/email-marketing" as const, icon: Megaphone, title: "Email marketing", description: "Brevo results, audiences and campaigns" },
    admin?.blog && { href: "/blog" as const, icon: PenLine, title: "Blog", description: "Publish and unpublish posts" },
  ].filter((link): link is Exclude<typeof link, false | undefined> => Boolean(link));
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

  return (
    <Screen title="Settings" refreshing={refreshing} onRefresh={() => void refresh()}>
      <Card>
        <CardTitle style={{ marginBottom: 14 }}>Account</CardTitle>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Avatar name={user.name} image={user.image} />
          <View style={{ flex: 1, gap: 2 }}>
            <CardTitle numberOfLines={1}>{user.name}</CardTitle>
            <Small numberOfLines={1}>{user.email}</Small>
          </View>
          <TwoFactorChip enabled={user.twoFactorEnabled} />
        </View>
      </Card>

      <PushAlertsCard />

      <Card>
        <CardTitle style={{ marginBottom: 4 }}>Workspace</CardTitle>
        {workspaces.map((w, i) => (
          <View key={w.id}>
            {i > 0 ? <Divider /> : null}
            <Pressable
              disabled={w.isActive || switching !== null}
              onPress={() => void handleSwitchWorkspace(w.id)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 12,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <CardTitle numberOfLines={1}>{w.name}</CardTitle>
                <Small>{roleLabels[w.role]}</Small>
              </View>
              {w.isActive ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: palette.accent,
                    }}
                  />
                  <Small color={palette.accent}>Active</Small>
                </View>
              ) : switching === w.id ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <Small color={palette.inkFaint}>Switch</Small>
              )}
            </Pressable>
          </View>
        ))}
      </Card>

      <Card>
        <CardTitle style={{ marginBottom: 12 }}>{plan.name}</CardTitle>
        <View style={{ gap: 8 }}>
          {limitRows.map((row) => (
            <View key={row} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Check size={16} color={palette.success} />
              <Small color={palette.ink}>{row}</Small>
            </View>
          ))}
        </View>
        {trialEndLabel ? (
          <Small style={{ marginTop: 12 }}>
            Your Pro trial ends on {trialEndLabel}. If you don&apos;t upgrade by then, this workspace
            moves to Free: 1 website, checked weekly. Your oldest monitored website stays monitored and any
            others are paused, not deleted. Baselines are kept; Free keeps 30 days of history.
          </Small>
        ) : null}
        <Button
          title={trialEndLabel ? "Keep Pro on mykavo.app" : "Manage billing on mykavo.app"}
          variant="secondary"
          onPress={() => void Linking.openURL("https://mykavo.app/dashboard/billing")}
          style={{ marginTop: 16 }}
        />
      </Card>

      <Card>
        <CardTitle style={{ marginBottom: 12 }}>Appearance</CardTitle>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pill
            label="System"
            active={preference === "system"}
            onPress={() => setPreference("system")}
          />
          <Pill label="Light" active={preference === "light"} onPress={() => setPreference("light")} />
          <Pill label="Dark" active={preference === "dark"} onPress={() => setPreference("dark")} />
        </View>
      </Card>

      <Card style={{ marginBottom: 14 }}>
        <CardTitle style={{ marginBottom: 4 }}>Insights</CardTitle>
        <Pressable
          onPress={() => router.push("/search-console")}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <BarChart3 size={16} color={palette.inkSecondary} />
          <View style={{ flex: 1 }}>
            <Small>Search Console analytics</Small>
            <Small color={palette.inkSecondary}>
              Clicks, impressions and top queries
            </Small>
          </View>
          <ChevronRight size={16} color={palette.inkFaint} />
        </Pressable>
        {data.aiWriter ? (
          <>
            <Divider />
            <Pressable
              onPress={() => router.push("/writer")}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                paddingVertical: 12,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <PenLine size={16} color={palette.inkSecondary} />
              <View style={{ flex: 1 }}>
                <Small>AI Writer</Small>
                <Small color={palette.inkSecondary}>Keyword ideas, blog posts, WordPress drafts</Small>
              </View>
              <ChevronRight size={16} color={palette.inkFaint} />
            </Pressable>
          </>
        ) : null}
      </Card>

      {/* Operator-only. The server re-checks the same allowlist on every
          admin endpoint, so this is convenience rather than the boundary -
          but showing a row that 404s on tap is its own kind of broken. */}
      {adminLinks.length > 0 ? (
        <Card style={{ marginBottom: 14 }}>
          <CardTitle style={{ marginBottom: 4 }}>Admin</CardTitle>
          {adminLinks.map((link, index) => {
            const Icon = link.icon;
            return (
              <View key={link.href}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  onPress={() => router.push(link.href)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingVertical: 12,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Icon size={16} color={palette.inkSecondary} />
                  <View style={{ flex: 1 }}>
                    <Small>{link.title}</Small>
                    <Small color={palette.inkSecondary}>{link.description}</Small>
                  </View>
                  <ChevronRight size={16} color={palette.inkFaint} />
                </Pressable>
              </View>
            );
          })}
        </Card>
      ) : null}

      <Card>
        <CardTitle style={{ marginBottom: 4 }}>About</CardTitle>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            paddingVertical: 12,
          }}
        >
          <Small>Backend</Small>
          <Mono numberOfLines={1} style={{ flexShrink: 1 }}>
            {API_BASE}
          </Mono>
        </View>
        <Divider />
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            paddingVertical: 12,
          }}
        >
          <Small>Version</Small>
          <Mono>{Constants.expoConfig?.version ?? "unknown"}</Mono>
        </View>
        <Divider />
        <Pressable
          onPress={() => router.push("/licenses")}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Scale size={16} color={palette.inkSecondary} />
          <Small style={{ flex: 1 }}>Open source licences</Small>
          <ChevronRight size={16} color={palette.inkFaint} />
        </Pressable>
        <Divider />
        <Pressable
          onPress={() => void Linking.openURL("https://mykavo.app/privacy")}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Small style={{ flex: 1 }}>Privacy policy</Small>
          <ChevronRight size={16} color={palette.inkFaint} />
        </Pressable>
        <Divider />
        <Pressable
          onPress={() => void Linking.openURL("https://mykavo.app/terms")}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            paddingVertical: 12,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Small style={{ flex: 1 }}>Terms of service</Small>
          <ChevronRight size={16} color={palette.inkFaint} />
        </Pressable>
      </Card>

      <Button
        title="Sign out"
        variant="danger"
        loading={signingOut}
        onPress={() => void handleSignOut()}
      />
    </Screen>
  );
}

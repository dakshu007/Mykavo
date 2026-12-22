/**
 * Delete an account: what goes, why (optional), type "delete", done. Opened
 * from Settings for the person's own account, and from a person's Tracking
 * screen (`userId`) by an admin acting on a request. The words come from the
 * server, so the app and the web always say the same.
 */

import { useLocalSearchParams, useRouter, type ErrorBoundaryProps } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";

import { RouteError } from "@/components/error-boundary";
import { Screen } from "@/components/screen";
import { Body, Button, Card, ErrorState, Field, Group, LoadingState, Row, Section, Small, Toggle } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { useLive } from "@/lib/live";
import { clearLiveCache } from "@/lib/live-cache";
import { radius } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteError {...props} />;
}

const WORD = "delete";

/** The ring of a one-of-many choice. */
function Choice({ on }: { on: boolean }) {
  const { palette } = useTheme();
  return (
    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 7 : 1.5, borderColor: on ? palette.ink : palette.inkFaint }} />
  );
}

export default function DeleteAccountScreen() {
  const { palette } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ userId?: string; name?: string }>();
  const userId = params.userId ? String(params.userId) : undefined;
  const who = params.name ? String(params.name) : "this person";

  const { data, error, loading, reload } = useLive(() => api.accountDeletion(userId), [userId], { interval: 0 });

  const [reason, setReason] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [typed, setTyped] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const confirmed = typed.trim().toLowerCase() === WORD;

  async function remove() {
    if (busy || !confirmed) return;
    setBusy(true);
    setProblem(null);
    let emailed = false;
    try {
      const result = await api.deleteAccount(
        {
          confirm: typed,
          ...(reason ? { reason } : {}),
          ...(feedback.trim() ? { feedback: feedback.trim() } : {}),
          ...(userId ? { notify } : {}),
        },
        userId,
      );
      emailed = result.emailed === true;
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "The account could not be deleted. Please try again.");
      setBusy(false);
      return;
    }
    if (userId) {
      Alert.alert("Account deleted", emailed ? `We emailed ${who} that it is done.` : notify ? "The email could not be sent, so let them know yourself." : undefined);
      router.dismissTo("/tracking");
      return;
    }
    // The session no longer exists on the server; forget it on the phone too.
    await authClient.signOut().catch(() => undefined);
    await clearLiveCache().catch(() => undefined);
    Alert.alert("Your account is deleted", "We sent a confirmation to your email. Thank you for trying MyKavo.");
    router.replace("/login");
  }

  if (!data) {
    return (
      <Screen title="Delete account">
        {loading ? <LoadingState /> : <ErrorState message={error?.message ?? "Could not load this."} onRetry={() => void reload()} />}
      </Screen>
    );
  }

  if (data.blocked) {
    return (
      <Screen title="Delete account">
        <Card>
          <Body>{data.blocked}</Body>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen title="Delete account" subtitle={userId ? who : undefined}>
      <View style={{ padding: 18, gap: 8, borderRadius: radius.card, backgroundColor: palette.criticalSoft }}>
        <Body color={palette.criticalStrong}>{userId ? "All of their data will be deleted" : "All of your data will be deleted"}</Body>
        {data.consequences.map((line) => (
          <Small key={line} color={palette.ink}>
            {`\u2022  ${line}`}
          </Small>
        ))}
        <Small color={palette.ink}>{"This can't be undone."}</Small>
      </View>

      <Section title={userId ? "Why are they leaving? (optional)" : "Why are you leaving? (optional)"}>
        <Group>
          {data.reasons.map((r) => (
            <Row
              key={r.id}
              title={r.label}
              disabled={busy}
              accessibilityLabel={reason === r.id ? `${r.label}, selected` : r.label}
              leading={<Choice on={reason === r.id} />}
              trailing={<View />}
              onPress={() => setReason(reason === r.id ? null : r.id)}
            />
          ))}
        </Group>
      </Section>

      <View style={{ gap: 8 }}>
        <Field
          label={userId ? "What they told you (optional)" : "What could we have done better? (optional)"}
          value={feedback}
          onChangeText={setFeedback}
          autoCapitalize="sentences"
          multiline
          maxLength={2000}
          editable={!busy}
        />
        <Small color={palette.inkFaint}>
          {userId ? "Kept without their name or email, so leave those out." : "We read every answer. It is kept without your name or email."}
        </Small>
      </View>

      {userId ? (
        <Group>
          <Row
            title="Email them that it is done"
            trailing={<Toggle value={notify} disabled={busy} onValueChange={setNotify} accessibilityLabel="Email them that it is done" />}
          />
        </Group>
      ) : null}

      <Field label={`Type ${WORD} to confirm`} value={typed} onChangeText={setTyped} editable={!busy} returnKeyType="done" />

      {problem ? (
        <View style={{ padding: 14, borderRadius: radius.field, backgroundColor: palette.criticalSoft }}>
          <Small color={palette.criticalStrong}>{problem}</Small>
        </View>
      ) : null}

      <Button title={userId ? "Delete this account" : "Delete my account"} variant="danger" size="lg" disabled={!confirmed} loading={busy} onPress={() => void remove()} />
    </Screen>
  );
}

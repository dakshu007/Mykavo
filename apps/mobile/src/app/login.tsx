/**
 * Sign in - in the app's warm-canvas design language: cream canvas, the
 * MyKavo mark in a large ink circle, a big title, a soft white card with
 * rounded fields, and pill buttons (MyKavo yellow for the one primary
 * action). Handles the same TOTP 2FA challenge flow as the web login form
 * (trust-device on by default). Only the look changed; the auth logic is the
 * same as before.
 */

import { Redirect, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GoogleMark } from "@/components/google-mark";
import { LogoMark } from "@/components/logo";
import {
  authClient,
  fetchAuthConfig,
  signInWithGoogle,
  useSession,
  API_BASE,
} from "@/lib/auth";
import { fonts, gold, radius } from "@/lib/theme";

type Step = "credentials" | "totp" | "backup";

/** The soft white card that holds the form. */
function FormCard({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        borderRadius: 30,
        backgroundColor: gold.elevated,
        padding: 22,
        gap: 16,
        boxShadow: "0px 12px 32px rgba(42,36,16,0.10)",
      }}
    >
      {children}
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  secure = false,
  keyboardType,
  autoFocus = false,
  mono = false,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  secure?: boolean;
  keyboardType?: "email-address" | "number-pad";
  autoFocus?: boolean;
  mono?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: gold.ink, marginLeft: 4 }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={gold.dim}
        secureTextEntry={secure}
        keyboardType={keyboardType}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        style={{
          height: 56,
          borderWidth: 1,
          borderColor: "#15151514",
          borderRadius: 18,
          paddingHorizontal: 18,
          fontSize: 17,
          fontFamily: mono ? fonts.mono : fonts.body,
          color: gold.ink,
          backgroundColor: gold.canvas,
        }}
      />
    </View>
  );
}

function GoldButton({
  title,
  onPress,
  loading = false,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      accessibilityRole="button"
      style={({ pressed }) => ({
        height: 56,
        borderRadius: radius.pill,
        backgroundColor: gold.gold,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: pressed ? "0px 2px 6px rgba(122,92,0,0.25)" : "0px 8px 20px rgba(122,92,0,0.28)",
        transform: [{ scale: pressed ? 0.985 : 1 }],
      })}
    >
      {loading ? (
        <ActivityIndicator color={gold.ink} />
      ) : (
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, color: gold.ink }}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

/**
 * The Google button, deliberately NOT gold.
 *
 * Gold is this app's one primary action, and a screen with two equally loud
 * buttons makes you choose before you have read either. A white pill with a
 * quiet outline reads as the alternative route it is.
 */
function GoogleButton({ onPress, loading }: { onPress: () => void; loading: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      onPress={onPress}
      disabled={loading}
      style={({ pressed }) => ({
        height: 56,
        borderRadius: radius.pill,
        backgroundColor: gold.elevated,
        borderWidth: 1,
        borderColor: "#15151526",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        opacity: pressed || loading ? 0.85 : 1,
      })}
    >
      {loading ? (
        <ActivityIndicator color={gold.ink} />
      ) : (
        <>
          <GoogleMark size={18} />
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, color: gold.ink }}>
            Continue with Google
          </Text>
        </>
      )}
    </Pressable>
  );
}

/** "or" with a rule either side. */
function Divider() {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: "#15151520" }} />
      <Text style={{ fontFamily: fonts.body, fontSize: 12, color: gold.dim }}>or</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: "#15151520" }} />
    </View>
  );
}

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { data: session, isPending } = useSession();

  const [step, setStep] = useState<Step>("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * Shown until the backend says otherwise.
   *
   * Google is configured on mykavo.app, so the common case must not wait on a
   * round trip - a button that appears a second late reads as a glitch, and
   * on a slow connection it might not appear before you have started typing.
   * The fetch only ever takes the button AWAY, for a deployment that has no
   * Google credentials.
   */
  const [googleOffered, setGoogleOffered] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void fetchAuthConfig().then((config) => {
      if (!cancelled && config) setGoogleOffered(config.google);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!isPending && session) {
    return <Redirect href="/(tabs)" />;
  }

  async function startGoogle() {
    setGoogleBusy(true);
    setError(null);
    try {
      const result = await signInWithGoogle();
      if (result.status === "signed-in") {
        router.replace("/(tabs)");
        return;
      }
      // Dismissing the browser is a decision, not a failure - saying
      // "sign-in failed" for it would be simply untrue.
      if (result.status === "failed") setError(result.message);
    } finally {
      setGoogleBusy(false);
    }
  }

  async function submitCredentials() {
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await authClient.signIn.email({
        email: email.trim().toLowerCase(),
        password,
      });
      if (res.error) {
        setError(res.error.message || "Sign in failed. Check your credentials.");
        return;
      }
      const data = res.data as { twoFactorRedirect?: boolean } | null;
      if (data?.twoFactorRedirect) {
        setStep("totp");
        setCode("");
        return;
      }
      router.replace("/(tabs)");
    } catch {
      setError(`Could not reach ${API_BASE}. Check your connection.`);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(kind: "totp" | "backup") {
    const trimmed = code.trim();
    if (!trimmed) {
      setError(kind === "totp" ? "Enter the 6-digit code." : "Enter a backup code.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res =
        kind === "totp"
          ? await authClient.twoFactor.verifyTotp({ code: trimmed, trustDevice })
          : await authClient.twoFactor.verifyBackupCode({ code: trimmed });
      if (res.error) {
        setError(res.error.message || "That code didn't work. Try again.");
        return;
      }
      router.replace("/(tabs)");
    } catch {
      setError("Verification failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: gold.canvas }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 56,
          paddingBottom: insets.bottom + 32,
          paddingHorizontal: 20,
          gap: 30,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ alignItems: "center", gap: 16 }}>
          <View
            style={{
              width: 88,
              height: 88,
              borderRadius: 44,
              backgroundColor: gold.ink,
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0px 12px 28px rgba(21,21,21,0.22)",
            }}
          >
            <LogoMark size={46} />
          </View>
          <View style={{ alignItems: "center", gap: 6 }}>
            <Text
              style={{
                fontFamily: fonts.bodyMedium,
                fontSize: 14,
                lineHeight: 20,
                color: gold.dim,
              }}
            >
              Know what changed. Fix what matters.
            </Text>
            <Text
              style={{
                fontFamily: fonts.heading,
                fontSize: 36,
                lineHeight: 44,
                letterSpacing: -0.8,
                color: gold.ink,
                textAlign: "center",
              }}
            >
              {step === "credentials" ? "Welcome back" : "Two-factor check"}
            </Text>
            <Text style={{ fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: gold.dim, textAlign: "center" }}>
              {step === "credentials"
                ? "Sign in to your MyKavo workspace and Ask Kavo."
                : step === "totp"
                  ? "Enter the 6-digit code from your authenticator app."
                  : "Enter one of your single-use backup codes."}
            </Text>
          </View>
        </View>

        <FormCard>
          {error ? (
            <View
              style={{
                borderRadius: 12,
                backgroundColor: "#fdeaeb",
                borderWidth: 1,
                borderColor: "#e5484d55",
                padding: 12,
              }}
            >
              <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 14, color: "#b91c1c" }}>
                {error}
              </Text>
            </View>
          ) : null}

          {step === "credentials" ? (
            <>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                placeholder="you@agency.com"
                keyboardType="email-address"
              />
              <Field
                label="Password"
                value={password}
                onChangeText={setPassword}
                placeholder="Your password"
                secure
              />
              <GoldButton title="Sign in" onPress={() => void submitCredentials()} loading={busy} />
              {googleOffered ? (
                <>
                  <Divider />
                  <GoogleButton onPress={() => void startGoogle()} loading={googleBusy} />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Field
                label={step === "totp" ? "Authentication code" : "Backup code"}
                value={code}
                onChangeText={setCode}
                placeholder={step === "totp" ? "123456" : "xxxxx-xxxxx"}
                keyboardType={step === "totp" ? "number-pad" : undefined}
                autoFocus
                mono
              />
              {step === "totp" ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontFamily: fonts.body, fontSize: 14, color: gold.ink }}>
                    Trust this device for 30 days
                  </Text>
                  <Switch
                    value={trustDevice}
                    onValueChange={setTrustDevice}
                    trackColor={{ true: gold.gold, false: "#15151522" }}
                    thumbColor={gold.ink}
                  />
                </View>
              ) : null}
              <GoldButton
                title="Verify"
                onPress={() => void submitCode(step === "totp" ? "totp" : "backup")}
                loading={busy}
              />
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setStep(step === "totp" ? "backup" : "totp");
                    setCode("");
                    setError(null);
                  }}
                >
                  <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: gold.dim }}>
                    {step === "totp" ? "Use a backup code" : "Use authenticator code"}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setStep("credentials");
                    setCode("");
                    setError(null);
                  }}
                >
                  <Text style={{ fontFamily: fonts.bodyMedium, fontSize: 13, color: gold.dim }}>
                    Start over
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </FormCard>

        {step === "credentials" ? (
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://mykavo.app/signup")}>
            <Text
              style={{
                fontFamily: fonts.body,
                fontSize: 14,
                color: gold.dim,
                textAlign: "center",
              }}
            >
              New to MyKavo?{" "}
              <Text style={{ fontFamily: fonts.bodySemiBold, color: gold.ink }}>
                Create your account at mykavo.app
              </Text>
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

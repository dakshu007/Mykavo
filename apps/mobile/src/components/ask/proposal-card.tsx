/**
 * A change Kavo proposed, waiting for the person: a GitHub pull request or a
 * GitLab merge request (with each file's before and after), or a hosting
 * action. A port of apps/web/src/components/ask/proposal-card.tsx with the
 * same safety rules, because the same server enforces them:
 *
 *   - Nothing happens until Approve.
 *   - A pull request then walks a checklist read live from the code host
 *     and the hosting provider: opened, checks passed, preview built.
 *   - Merge stays locked until the SERVER's gate (live.pr.gate.ok) is green,
 *     and asks once more, naming the production site, before it merges.
 *   - Afterwards the card watches the production deploy (polling) and offers
 *     a rollback, again behind a confirm.
 */

import * as WebBrowser from "expo-web-browser";
import {
  AlertTriangle,
  Check,
  Circle,
  ExternalLink,
  GitPullRequest,
  Minus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from "lucide-react-native";
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";

import { KavoLoader } from "@/components/ask/kavo-loader";
import { askApi, AskError, type ProposalAction } from "@/lib/ask/client";
import type { ProposalStatus, ProposalView, PullRequestLive, ReadinessSummary } from "@/lib/ask/types";
import { fonts, gold, radius, type FxPalette } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";

const APPROVE_LABELS: Record<string, string> = {
  cloudflare_purge: "Approve and purge cache",
  netlify_redeploy: "Approve and redeploy",
  vercel_redeploy: "Approve and redeploy",
  render_redeploy: "Approve and redeploy",
  webflow_publish: "Approve and publish",
};

const ACTION_HEADINGS: Record<string, string> = {
  cloudflare_purge: "Cloudflare",
  netlify_redeploy: "Netlify",
  vercel_redeploy: "Vercel",
  render_redeploy: "Render",
  webflow_publish: "Webflow",
};

const HOST_NAMES: Record<string, string> = { netlify: "Netlify", vercel: "Vercel" };

/** How often the card re-reads a pull request waiting on checks, and a deploy in progress. */
const POLL_OPEN_MS = 8_000;
const POLL_DEPLOY_MS = 6_000;
/** Polling stops after this long; a Refresh button takes over. */
const POLL_LIMIT_MS = 10 * 60_000;

function short(sha: string | null | undefined): string | null {
  return sha ? sha.slice(0, 7) : null;
}

function ago(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(t).toLocaleDateString();
}

function hostOfUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function open(url: string) {
  void WebBrowser.openBrowserAsync(url).catch(() => undefined);
}

const STATUS_TEXT: Record<ProposalStatus, string> = {
  pending: "Waiting for your approval",
  applying: "Opening",
  applied: "Open",
  merging: "Merging",
  merged: "Deploying",
  live: "Live",
  deploy_failed: "Deploy failed",
  rolling_back: "Rolling back",
  rolled_back: "Rolled back",
  dismissed: "Dismissed",
  failed: "Failed",
};

/* ---------------------------------- bits ---------------------------------- */

function ActionButton({
  label,
  onPress,
  tone = "dark",
  icon,
  busy = false,
  disabled = false,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  tone?: "dark" | "go" | "outline" | "ghost";
  icon?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}) {
  const { palette } = useTheme();
  const styles: Record<typeof tone, { bg: string; text: string; border?: string }> = {
    dark: { bg: gold.ink, text: gold.gold },
    go: { bg: "#12b76a", text: "#ffffff" },
    outline: { bg: "transparent", text: palette.ink, border: palette.line },
    ghost: { bg: "transparent", text: palette.inkSecondary },
  };
  const s = disabled ? { bg: palette.surface, text: palette.inkFaint } : styles[tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: 42,
        paddingHorizontal: 16,
        borderRadius: radius.pill,
        backgroundColor: s.bg,
        borderWidth: "border" in s && s.border ? 1 : 0,
        borderColor: "border" in s ? s.border : undefined,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {busy ? <ActivityIndicator size="small" color={s.text} /> : icon}
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: s.text }}>{label}</Text>
    </Pressable>
  );
}

function Note({ children, color }: { children: ReactNode; color?: string }) {
  const { palette } = useTheme();
  return (
    <Text style={{ fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: color ?? palette.inkSecondary }}>{children}</Text>
  );
}

function ConfirmBox({
  title,
  body,
  confirmLabel,
  tone,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  tone: "go" | "stop";
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { palette } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      style={{ width: "100%", borderRadius: radius.tile, borderWidth: 1, borderColor: palette.ink, backgroundColor: palette.canvas, padding: 14, gap: 8 }}
    >
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 15, color: palette.ink }}>{title}</Text>
      <Note>{body}</Note>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
        <ActionButton
          label={confirmLabel}
          tone={tone === "go" ? "go" : "dark"}
          busy={busy}
          icon={tone === "go" ? <Check size={15} color="#ffffff" /> : <RotateCcw size={15} color={gold.gold} />}
          onPress={onConfirm}
        />
        <ActionButton label="Cancel" tone="ghost" disabled={busy} onPress={onCancel} />
      </View>
    </View>
  );
}

const VERDICT: Record<ReadinessSummary["verdict"], { text: string; tone: "success" | "warning" | "critical" }> = {
  ready: { text: "Ready to ship safely", tone: "success" },
  caution: { text: "Can ship, with care", tone: "warning" },
  blocked: { text: "Not safe to ship", tone: "critical" },
};

function toneColors(p: FxPalette, tone: "success" | "warning" | "critical") {
  return tone === "success"
    ? { bg: p.successSoft, text: p.successStrong }
    : tone === "warning"
      ? { bg: p.warningSoft, text: p.warningStrong }
      : { bg: p.criticalSoft, text: p.criticalStrong };
}

/** What Kavo checked before proposing, and exactly what approving starts. */
function ReadinessPanel({ readiness, base }: { readiness: ReadinessSummary; base: string }) {
  const { palette } = useTheme();
  const t = readiness.target;
  const host = t ? HOST_NAMES[t.provider] : null;
  const v = VERDICT[readiness.verdict];
  const c = toneColors(palette, v.tone);
  const previews = t?.previews === "on" && !t.buildsStopped;
  const steps = [
    `Kavo opens a pull request on a new branch. ${base} is not touched.`,
    previews ? `${host} builds a deploy preview and the checks run.` : "The checks run on the pull request.",
    "You merge from here, only once everything is green.",
    t ? "Kavo watches the production deploy, and you can roll back from here." : "You check the live site after your host deploys it.",
  ];
  return (
    <View style={{ backgroundColor: palette.canvas, padding: 14, gap: 8, borderTopWidth: 1, borderTopColor: palette.line }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: c.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
        <ShieldCheck size={14} color={c.text} />
        <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, color: c.text }}>{v.text}</Text>
      </View>
      <Note>
        {t
          ? `Deploys to ${hostOfUrl(t.url) ?? t.name} on ${host} from ${t.productionBranch ?? base}. Deploy previews ${previews ? "on" : t.previews === "off" ? "off" : "unknown"}.`
          : "Kavo can't see where this deploys."}
      </Note>
      {readiness.cautions.map((caution) => (
        <View key={caution} style={{ flexDirection: "row", gap: 8 }}>
          <AlertTriangle size={14} color={palette.warningStrong} style={{ marginTop: 3 }} />
          <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: palette.warningStrong }}>{caution}</Text>
        </View>
      ))}
      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, lineHeight: 18, color: palette.inkSecondary, marginTop: 4 }}>
        What happens when you approve
      </Text>
      {steps.map((step, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 8 }}>
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, color: palette.ink, width: 16 }}>{i + 1}.</Text>
          <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: palette.inkSecondary }}>{step}</Text>
        </View>
      ))}
    </View>
  );
}

type StepState = "done" | "active" | "waiting" | "failed" | "skipped";

const STEP_WORD: Record<StepState, string> = { done: "done", active: "in progress", failed: "failed", skipped: "not used", waiting: "waiting" };

function Step({ state, title, detail, link }: { state: StepState; title: string; detail?: string | null; link?: { label: string; url: string } | null }) {
  const { palette } = useTheme();
  const bg: Record<StepState, string> = {
    done: "#12b76a",
    active: palette.warningSoft,
    failed: "#d92d20",
    skipped: palette.surface,
    waiting: palette.surface,
  };
  return (
    <View accessible accessibilityLabel={`${title}: ${STEP_WORD[state]}${detail ? `, ${detail}` : ""}`} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
      <View style={{ marginTop: 1, width: 22, height: 22, borderRadius: 11, backgroundColor: bg[state], alignItems: "center", justifyContent: "center" }}>
        {state === "done" ? (
          <Check size={14} color="#ffffff" strokeWidth={3} />
        ) : state === "active" ? (
          <ActivityIndicator size="small" color={palette.warningStrong} style={{ transform: [{ scale: 0.7 }] }} />
        ) : state === "failed" ? (
          <X size={14} color="#ffffff" strokeWidth={3} />
        ) : state === "skipped" ? (
          <Minus size={14} color={palette.inkSecondary} />
        ) : (
          <Circle size={9} color={palette.inkFaint} />
        )}
      </View>
      <Text style={{ flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 22, color: palette.inkSecondary }}>
        <Text style={{ fontFamily: fonts.bodySemiBold, color: palette.ink }}>{title}</Text>
        {detail ? ` · ${detail}` : ""}
        {link ? " · " : ""}
        {link ? (
          <Text accessibilityRole="link" onPress={() => open(link.url)} style={{ fontFamily: fonts.bodySemiBold, color: palette.ink, textDecorationLine: "underline" }}>
            {link.label}
          </Text>
        ) : null}
      </Text>
    </View>
  );
}

/** The four steps between an open pull request and production, read live. */
function MergeChecklist({ view, noun, pr, hostName, note }: { view: ProposalView; noun: string; pr: PullRequestLive | null; hostName: string | null; note: string | null }) {
  const { palette } = useTheme();
  const title = noun === "merge request" ? "Merge request opened" : "Pull request opened";
  const viewLink = view.resultUrl ? { label: "View it", url: view.resultUrl } : null;
  if (!pr) {
    return (
      <View style={{ gap: 8 }}>
        <Step state="done" title={title} link={viewLink} />
        <Note>{note ?? "Reading the checks and the deploy preview..."}</Note>
      </View>
    );
  }
  const c = pr.checks;
  const checks: { state: StepState; detail: string } =
    c.failed > 0
      ? { state: "failed", detail: `${c.failed} failed: ${c.failing.join(", ")}` }
      : c.pending > 0
        ? { state: "active", detail: `${c.pending} of ${c.total} still running` }
        : c.total > 0 && c.readable
          ? { state: "done", detail: `all ${c.total} passed` }
          : !c.readable
            ? pr.hostSaysClean
              ? { state: "done", detail: "the host reports them all passed" }
              : { state: "waiting", detail: "Kavo can't read every check yet" }
            : { state: "skipped", detail: "this repository has no checks" };

  const p = pr.preview;
  const previewLink = p?.url ? { label: "Open preview", url: p.url } : null;
  const preview: { state: StepState; detail: string | null; link?: { label: string; url: string } | null } = !pr.previewsExpected
    ? { state: "skipped", detail: p?.url ? null : hostName ? `${hostName} builds no deploy previews here` : "Kavo can't see a deploy preview for this repository", link: previewLink }
    : !p || p.phase === "none"
      ? { state: "waiting", detail: `waiting for ${hostName ?? "the host"} to start it` }
      : p.phase === "building"
        ? { state: "active", detail: `building on ${hostName ?? "the host"}` }
        : p.phase === "ready"
          ? { state: "done", detail: p.url ? null : "ready", link: previewLink }
          : p.phase === "failed"
            ? { state: "failed", detail: p.error ?? "the build failed" }
            : p.phase === "skipped"
              ? { state: "failed", detail: `${hostName ?? "the host"} skipped it` }
              : { state: "waiting", detail: "can't read it right now" };

  return (
    <View style={{ gap: 8 }}>
      <Step state={pr.state === "open" ? "done" : "failed"} title={title} detail={pr.state === "closed" ? "it was closed" : null} link={pr.state === "closed" ? null : viewLink} />
      <Step state={checks.state} title="Checks passed" detail={checks.detail} />
      <Step state={preview.state} title="Preview built" detail={preview.detail} link={preview.link} />
      <Step state={pr.gate.ok ? "active" : "waiting"} title="Approved by you" detail={pr.gate.ok ? "ready for your go-ahead" : "unlocks when the steps above are green"} />
      {!pr.gate.ok && pr.gate.reason ? (
        <Note>
          <Text style={{ fontFamily: fonts.bodySemiBold, color: palette.ink }}>Merge is locked: </Text>
          {pr.gate.reason}
        </Note>
      ) : null}
      {note ? <Note color={palette.criticalStrong}>{note}</Note> : null}
    </View>
  );
}

/* ---------------------------------- card ---------------------------------- */

export const ProposalCard = memo(function ProposalCard({
  initial,
  onAsk,
  onChange,
}: {
  initial: ProposalView;
  onAsk: (question: string) => void;
  onChange?: (view: ProposalView) => void;
}) {
  const { palette, theme } = useTheme();
  const [view, setView] = useState(initial);
  const [working, setWorking] = useState<ProposalAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [confirm, setConfirm] = useState<"merge" | "rollback" | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const lastStatus = useRef(initial.status);
  // A ref, so a new onChange from the parent never restarts reading and polling.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  /** Keep the stored chat copy in step with status changes (without the live blob). */
  const accept = useCallback((next: ProposalView) => {
    setView(next);
    if (next.status !== lastStatus.current) {
      lastStatus.current = next.status;
      onChangeRef.current?.({ ...next, live: undefined });
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await askApi.proposal(initial.id);
      accept(data.proposal);
    } catch {
      // Offline: keep what we have.
    }
  }, [initial.id, accept]);

  const isPr = view.kind === "pull_request" || view.kind === "gitlab_merge_request";
  const waitingOnChecks = isPr && view.status === "applied" && (!view.live?.pr || (view.live.pr.state === "open" && !view.live.pr.gate.ok));
  const deploying = view.status === "merged" && (!view.live?.production || view.live.production.phase === "building" || view.live.production.phase === "waiting");
  const pollEvery = waitingOnChecks ? POLL_OPEN_MS : deploying ? POLL_DEPLOY_MS : null;

  // Read the current state once (a restored card may be old), and again whenever the status moves on.
  useEffect(() => {
    let alive = true;
    void askApi
      .proposal(initial.id)
      .then((data) => {
        if (alive) accept(data.proposal);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [initial.id, accept, view.status]);

  // Poll while a pull request waits on checks or a deploy is running, for up to 10 minutes.
  useEffect(() => {
    if (pollEvery === null || stale) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > POLL_LIMIT_MS) {
        clearInterval(timer);
        setStale(true);
        return;
      }
      void refresh();
    }, pollEvery);
    return () => clearInterval(timer);
  }, [pollEvery, stale, refresh]);

  async function refreshNow() {
    setRefreshing(true);
    setStale(false);
    await refresh();
    setRefreshing(false);
  }

  async function act(action: ProposalAction, body?: unknown) {
    setWorking(action);
    setError(null);
    setConfirm(null);
    try {
      const data = await askApi.act(view.id, action, body);
      setStale(false);
      accept(data.proposal);
    } catch (err) {
      setError(err instanceof AskError ? err.message : "Connection lost. Please try again.");
      void refresh();
    } finally {
      setWorking(null);
    }
  }

  const isGitlab = view.kind === "gitlab_merge_request" || view.host === "gitlab";
  const noun = isGitlab ? "merge request" : "pull request";
  const approveLabel = isPr ? `Approve and open ${noun}` : (APPROVE_LABELS[view.kind] ?? "Approve");
  const heading = isPr ? (isGitlab ? "Merge request" : "Pull request") : ACTION_HEADINGS[view.kind] ? `${ACTION_HEADINGS[view.kind]} action` : "Hosting action";
  const target = view.readiness?.target ?? null;
  const hostName = target ? HOST_NAMES[target.provider] : null;
  const siteLabel = target ? (hostOfUrl(target.url) ?? target.name) : null;
  const base = view.live?.pr?.baseRef ?? view.readiness?.defaultBranch ?? "the default branch";
  const production = view.live?.production;
  const rollback = view.live?.rollback;
  const liveUrl = production?.siteUrl ?? target?.url ?? null;
  const gateOk = view.live?.pr?.gate.ok === true;
  const statusText = view.status === "applied" && !isPr ? "Done" : STATUS_TEXT[view.status];

  return (
    <View
      style={{
        borderRadius: radius.card - 4,
        borderWidth: 1,
        borderColor: palette.ink,
        backgroundColor: palette.card,
        overflow: "hidden",
        boxShadow: theme === "dark" ? "3px 3px 0px rgba(255,212,0,0.5)" : "3px 3px 0px #151515",
      }}
    >
      {/* Header */}
      <View style={{ flexDirection: "row", gap: 12, padding: 14 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: gold.ink, alignItems: "center", justifyContent: "center" }}>
          {isPr ? <GitPullRequest size={19} color={gold.gold} /> : <Zap size={19} color={gold.gold} />}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 13, lineHeight: 18, color: palette.inkSecondary }}>
            {[heading, view.target, statusText].filter(Boolean).join(" · ")}
          </Text>
          <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 16, lineHeight: 22, color: palette.ink }}>{view.title}</Text>
          <Note>{view.summary.slice(0, 1_200)}</Note>
        </View>
      </View>

      {isPr && view.status === "pending" && view.readiness ? <ReadinessPanel readiness={view.readiness} base={base} /> : null}

      {isPr && view.files && view.files.length > 0 ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.line, padding: 14, gap: 10 }}>
          <Pressable onPress={() => setFilesOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: filesOpen }}>
            <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: palette.ink, textDecorationLine: "underline", textDecorationColor: palette.primary }}>
              {filesOpen ? "Hide" : "Show"} the {view.files.length} {view.files.length === 1 ? "file" : "files"} it changes
            </Text>
          </Pressable>
          {filesOpen
            ? view.files.map((f) => (
                <View key={f.path} style={{ borderRadius: radius.field, borderWidth: 1, borderColor: palette.line, overflow: "hidden" }}>
                  <View style={{ backgroundColor: palette.surface, paddingHorizontal: 10, paddingVertical: 8, gap: 2 }}>
                    <Text style={{ fontFamily: fonts.monoMedium, fontSize: 12.5, color: palette.ink }}>
                      {f.path}
                      {f.isNew ? "  (new file)" : ""}
                    </Text>
                    <Text style={{ fontFamily: fonts.body, fontSize: 12.5, color: palette.inkSecondary }}>{f.reason}</Text>
                    {f.inBuild ? (
                      <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 12.5, color: palette.ink }}>Read this one closely: your build uses this file as soon as the {noun} opens.</Text>
                    ) : null}
                  </View>
                  {f.preview.map((p, i) => (
                    <View key={i}>
                      {p.before ? (
                        <ScrollView horizontal style={{ backgroundColor: palette.criticalSoft }} contentContainerStyle={{ padding: 8 }}>
                          <Text style={{ fontFamily: fonts.mono, fontSize: 11.5, lineHeight: 18, color: palette.criticalStrong }}>{p.before}</Text>
                        </ScrollView>
                      ) : null}
                      <ScrollView horizontal style={{ backgroundColor: palette.successSoft }} contentContainerStyle={{ padding: 8 }}>
                        <Text style={{ fontFamily: fonts.mono, fontSize: 11.5, lineHeight: 18, color: palette.successStrong }}>{p.after}</Text>
                      </ScrollView>
                    </View>
                  ))}
                </View>
              ))
            : null}
        </View>
      ) : null}

      {isPr && view.status === "applied" ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.line, padding: 14 }}>
          <MergeChecklist view={view} noun={noun} pr={view.live?.pr ?? null} hostName={hostName} note={view.live?.note ?? null} />
        </View>
      ) : null}

      {/* Actions */}
      <View style={{ borderTopWidth: 1, borderTopColor: palette.line, padding: 14, flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        {view.status === "pending" ? (
          <>
            <ActionButton label={approveLabel} busy={working === "apply"} disabled={working !== null && working !== "apply"} icon={<Check size={15} color={gold.gold} />} onPress={() => void act("apply")} />
            <ActionButton label="Dismiss" tone="ghost" disabled={working !== null} icon={<X size={15} color={palette.inkSecondary} />} onPress={() => void act("dismiss")} />
            <View style={{ width: "100%" }}>
              <Note>{isPr ? `Nothing changes until you approve. Approving opens a ${noun}; it does not deploy.` : "Nothing changes until you approve."}</Note>
            </View>
          </>
        ) : null}

        {view.status === "applying" || view.status === "merging" || view.status === "rolling_back" ? (
          <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <KavoLoader size={22} />
            <Note>{view.status === "merging" ? "Checking everything once more, then merging..." : view.status === "rolling_back" ? "Rolling back..." : "Working on it..."}</Note>
          </View>
        ) : null}

        {view.status === "applied" && isPr ? (
          confirm === "merge" ? (
            <ConfirmBox
              title={`Merge into ${base} and deploy to production?`}
              body={
                target
                  ? `${hostName} will build ${base} and put it live on ${siteLabel}. Kavo watches the deploy, and you can roll back from this card.`
                  : `Your host will deploy ${base} if it builds from it. Kavo can't see where this deploys, so it can't watch the deploy or roll it back.`
              }
              confirmLabel="Yes, merge and deploy"
              tone="go"
              busy={working === "merge"}
              onConfirm={() => void act("merge")}
              onCancel={() => setConfirm(null)}
            />
          ) : (
            <>
              <ActionButton
                label="Merge and deploy"
                tone="go"
                busy={working === "merge"}
                // The server's gate decides: locked until checks, preview and mergeability are green.
                disabled={working !== null || !gateOk}
                accessibilityHint={view.live?.pr?.gate.reason ?? undefined}
                icon={<ShieldCheck size={15} color={gateOk ? "#ffffff" : palette.inkFaint} />}
                onPress={() => setConfirm("merge")}
              />
              {view.resultUrl ? (
                <ActionButton label={`View ${noun}`} tone="outline" icon={<ExternalLink size={14} color={palette.ink} />} onPress={() => open(view.resultUrl ?? "")} />
              ) : null}
              {view.live?.pr?.preview?.url ? (
                <ActionButton
                  label="Verify the preview"
                  tone="outline"
                  icon={<RefreshCw size={14} color={palette.ink} />}
                  onPress={() =>
                    onAsk(
                      `Audit the deploy preview at ${view.live?.pr?.preview?.url ?? ""} for the ${noun} you opened (${view.resultUrl ?? view.title}) and confirm each fix works before I merge it.`,
                    )
                  }
                />
              ) : null}
              <ActionButton label={stale ? "Check again" : "Refresh"} tone="ghost" busy={refreshing} icon={<RefreshCw size={14} color={palette.inkSecondary} />} onPress={() => void refreshNow()} />
            </>
          )
        ) : null}

        {view.status === "applied" && !isPr ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Check size={16} color={palette.successStrong} />
            <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: palette.successStrong }}>
              {view.kind === "webflow_publish" ? "Publishing started" : view.kind === "cloudflare_purge" ? "Done" : "Deploy started"}
            </Text>
          </View>
        ) : null}

        {view.status === "merged" ? (
          production?.phase === "untracked" ? (
            <>
              <Note>{`Merged into ${base}. Kavo can't see where this deploys, so check the live site once your host has built it.`}</Note>
              <ActionButton label="Check the live site" icon={<RefreshCw size={14} color={gold.gold} />} onPress={() => onAsk("The fixes are merged. Check the live site now and confirm each fix works.")} />
            </>
          ) : stale ? (
            <>
              <Note>{`Still not live after 10 minutes. Open ${hostName ?? "your host"} to look at the deploy, or check again.`}</Note>
              {production?.deployUrl ? <ActionButton label="Open the deploy" tone="outline" icon={<ExternalLink size={14} color={palette.ink} />} onPress={() => open(production.deployUrl ?? "")} /> : null}
              <ActionButton label="Check again" tone="ghost" busy={refreshing} onPress={() => void refreshNow()} />
            </>
          ) : (
            <>
              <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 }}>
                <KavoLoader size={22} />
                <Text style={{ flexShrink: 1, fontFamily: fonts.bodySemiBold, fontSize: 14, color: palette.ink }}>
                  {production?.phase === "building"
                    ? `Deploying to production${hostName ? ` on ${hostName}` : ""}...`
                    : production?.error
                      ? production.error
                      : `Merged. Waiting for ${hostName ?? "your host"} to start the production deploy...`}
                </Text>
              </View>
              {production?.deployUrl ? <ActionButton label="Open the deploy" tone="outline" icon={<ExternalLink size={14} color={palette.ink} />} onPress={() => open(production.deployUrl ?? "")} /> : null}
            </>
          )
        ) : null}

        {view.status === "live" ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: palette.successSoft, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8 }}>
              <Check size={15} color={palette.successStrong} />
              <Text style={{ fontFamily: fonts.bodySemiBold, fontSize: 14, color: palette.successStrong }}>{`Live${liveUrl ? ` on ${hostOfUrl(liveUrl)}` : ""}`}</Text>
            </View>
            <ActionButton
              label="Check the live site"
              icon={<RefreshCw size={14} color={gold.gold} />}
              onPress={() => onAsk(`The fix "${view.title}" is now live${liveUrl ? ` on ${liveUrl}` : ""}. Audit the live site and confirm each fix works.`)}
            />
          </>
        ) : null}

        {view.status === "deploy_failed" ? (
          <>
            <Note color={palette.criticalStrong}>
              {`The production deploy failed${production?.error ? `: ${production.error}` : "."} The failed build was not published, so your site still runs the previous version.`}
            </Note>
            {production?.deployUrl ? <ActionButton label="Open the deploy" tone="outline" icon={<ExternalLink size={14} color={palette.ink} />} onPress={() => open(production.deployUrl ?? "")} /> : null}
            <ActionButton label="Ask Kavo why it failed" onPress={() => onAsk(`The production deploy for "${view.title}" failed. Read the build log, find the cause and propose a fix.`)} />
          </>
        ) : null}

        {(view.status === "live" || view.status === "deploy_failed" || view.status === "merged") && rollback?.available && rollback.to ? (
          confirm === "rollback" ? (
            <ConfirmBox
              title={`Roll back ${siteLabel ?? rollback.siteName ?? "the site"}?`}
              body={`This puts the production deploy from ${ago(rollback.to.at) ?? "before the merge"}${rollback.to.commit ? ` (commit ${short(rollback.to.commit)})` : ""} live again on ${HOST_NAMES[rollback.provider ?? ""] ?? "your host"}. The code stays merged in ${view.target ?? "the repository"}; ask Kavo for a revert to undo it there.${rollback.provider === "vercel" ? " Vercel then stops promoting new production deploys automatically until you promote one again." : ""}`}
              confirmLabel="Yes, roll back"
              tone="stop"
              busy={working === "rollback"}
              onConfirm={() => void act("rollback", { deployId: rollback.to?.id })}
              onCancel={() => setConfirm(null)}
            />
          ) : (
            <ActionButton label="Roll back" tone="outline" disabled={working !== null} icon={<RotateCcw size={14} color={palette.ink} />} onPress={() => setConfirm("rollback")} />
          )
        ) : null}

        {view.status === "rolled_back" ? (
          <>
            <Note>{`Rolled back ${ago(view.rollback?.at) ?? ""}. Production is on the previous version${view.rollback?.commit ? ` (commit ${short(view.rollback.commit)})` : ""}. The code is still merged in ${view.target ?? "the repository"}.`}</Note>
            <ActionButton label="Ask Kavo to revert it in the code" tone="outline" onPress={() => onAsk(`I rolled back "${view.title}". Propose a pull request that reverts it in ${view.target ?? "the repository"}, and explain what went wrong.`)} />
          </>
        ) : null}

        {view.status === "dismissed" ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Trash2 size={14} color={palette.inkFaint} />
            <Text style={{ fontFamily: fonts.body, fontSize: 14, color: palette.inkFaint }}>Dismissed</Text>
          </View>
        ) : null}

        {view.error || error ? (
          <View style={{ width: "100%" }} accessibilityRole="alert">
            <Note color={palette.criticalStrong}>{error ?? view.error}</Note>
          </View>
        ) : null}
      </View>
    </View>
  );
});

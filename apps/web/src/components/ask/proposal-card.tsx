"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  Circle,
  ExternalLink,
  GitPullRequest,
  Loader2,
  Minus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { BrandTile } from "@/components/ask/brand-logos";
import { KavoLoader } from "@/components/ask/kavo-loader";
import type { ProposalView, PullRequestLive, ReadinessSummary } from "@/lib/ask/proposals";

/**
 * A change Kavo proposed, waiting for the person: a GitHub pull request or a
 * GitLab merge request (with each file's before and after), or a hosting
 * action. Nothing happens until they press Approve. A pull request then walks
 * a checklist read live from GitHub or GitLab and the host: opened, checks
 * passed, preview built, approved by you. Merge stays locked until the first
 * three are green, asks once more naming the production site, and afterwards
 * the card watches the production deploy and offers a rollback.
 */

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

/** The service a proposal acts on, for its logo. */
function providerOf(view: ProposalView): string | null {
  if (view.kind === "gitlab_merge_request" || view.host === "gitlab") return "gitlab";
  if (view.kind === "pull_request") return "github";
  const m = /^(cloudflare|netlify|vercel|render|webflow)_/.exec(view.kind);
  return m ? m[1] : null;
}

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

export function ProposalCard({
  initial,
  onAsk,
  onChange,
}: {
  initial: ProposalView;
  onAsk: (question: string) => void;
  onChange?: (view: ProposalView) => void;
}) {
  const [view, setView] = useState(initial);
  const [working, setWorking] = useState<"apply" | "merge" | "dismiss" | "rollback" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(initial.status === "pending");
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
      const res = await fetch(`/api/ask/proposals/${encodeURIComponent(initial.id)}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { proposal: ProposalView };
      accept(data.proposal);
    } catch {
      // offline: keep what we have
    }
  }, [initial.id, accept]);

  /** The Refresh button: read now and restart polling if it had timed out. */
  async function refreshNow() {
    setRefreshing(true);
    setStale(false);
    await refresh();
    setRefreshing(false);
  }

  const isPr = view.kind === "pull_request" || view.kind === "gitlab_merge_request";
  const waitingOnChecks = isPr && view.status === "applied" && (!view.live?.pr || (view.live.pr.state === "open" && !view.live.pr.gate.ok));
  const deploying =
    view.status === "merged" && (!view.live?.production || view.live.production.phase === "building" || view.live.production.phase === "waiting");
  const pollEvery = waitingOnChecks ? POLL_OPEN_MS : deploying ? POLL_DEPLOY_MS : null;

  // Read the current state once (a restored card may be old), and again whenever the status moves on.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/ask/proposals/${encodeURIComponent(initial.id)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { proposal: ProposalView };
        if (alive) accept(data.proposal);
      } catch {
        // offline: keep what we have
      }
    })();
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

  async function act(action: "apply" | "merge" | "dismiss" | "rollback", body?: unknown) {
    setWorking(action);
    setError(null);
    setConfirm(null);
    try {
      const res = await fetch(`/api/ask/proposals/${encodeURIComponent(view.id)}/${action}`, {
        method: "POST",
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      const data = (await res.json()) as { proposal?: ProposalView; error?: string };
      if (!res.ok || !data.proposal) {
        setError(data.error ?? "That didn't work. Please try again.");
        void refresh();
        return;
      }
      setStale(false);
      accept(data.proposal);
    } catch {
      setError("Connection lost. Please try again.");
    } finally {
      setWorking(null);
    }
  }

  const isGitlab = view.kind === "gitlab_merge_request" || view.host === "gitlab";
  const noun = isGitlab ? "merge request" : "pull request";
  const provider = providerOf(view);
  const approveLabel = isPr ? `Approve and open ${noun}` : (APPROVE_LABELS[view.kind] ?? "Approve");
  const heading = isPr
    ? isGitlab
      ? "Merge request"
      : "Pull request"
    : ACTION_HEADINGS[view.kind]
      ? `${ACTION_HEADINGS[view.kind]} action`
      : "Hosting action";
  const target = view.readiness?.target ?? null;
  const hostName = target ? HOST_NAMES[target.provider] : null;
  const siteLabel = target ? (hostOfUrl(target.url) ?? target.name) : null;
  const base = view.live?.pr?.baseRef ?? view.readiness?.defaultBranch ?? "the default branch";
  const production = view.live?.production;
  const rollback = view.live?.rollback;
  const liveUrl = production?.siteUrl ?? target?.url ?? null;

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-kv-ink/12 bg-kv-card shadow-[var(--kv-lift)]">
      <div className="flex items-start gap-3 border-b border-kv-ink/10 px-4 py-3">
        {provider ? (
          <span className="relative mt-0.5 shrink-0">
            <BrandTile provider={provider} size={36} />
            <span className="absolute -bottom-1 -right-1 inline-flex size-[18px] items-center justify-center rounded-md border border-white bg-kv-solid text-[#FFD400]">
              {isPr ? <GitPullRequest className="size-2.5" aria-hidden /> : <Zap className="size-2.5" aria-hidden />}
            </span>
          </span>
        ) : (
          <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-kv-solid text-[#FFD400]">
            {isPr ? <GitPullRequest className="size-4" aria-hidden /> : <Zap className="size-4" aria-hidden />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-kv-mut">
            {heading} · {view.target} · <StatusText status={view.status} isPr={isPr} />
          </p>
          <p className="mt-0.5 text-[15px] font-semibold leading-6 text-kv-ink">{view.title}</p>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-6 text-kv-body">{view.summary.slice(0, 1_200)}</p>
        </div>
      </div>

      {isPr && view.status === "pending" && view.readiness ? <ReadinessPanel readiness={view.readiness} base={base} /> : null}

      {isPr && view.files && view.files.length > 0 ? (
        <div className="border-b border-kv-ink/10 px-4 py-3">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="text-[13px] font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2"
          >
            {open ? "Hide" : "Show"} the {view.files.length} {view.files.length === 1 ? "file" : "files"} it changes
          </button>
          {open ? (
            <ul className="mt-3 space-y-3">
              {view.files.map((f) => (
                <li key={f.path} className="rounded-xl border border-kv-ink/10">
                  <div className="flex flex-wrap items-center gap-2 border-b border-kv-ink/10 bg-kv-side px-3 py-2">
                    <code className="font-mono text-[12.5px] font-semibold">{f.path}</code>
                    {f.isNew ? <span className="rounded bg-kv-green-bg px-1.5 text-[11px] font-semibold text-kv-green">new file</span> : null}
                    <span className="text-[12.5px] text-kv-mut">{f.reason}</span>
                  </div>
                  {f.inBuild ? (
                    <p className="border-b border-kv-ink/10 px-3 py-2 text-[12.5px] leading-5 text-kv-body">
                      <strong className="font-semibold text-kv-ink">Read this one closely.</strong> Your build uses this file as soon as the {noun} opens.
                    </p>
                  ) : null}
                  {f.preview.map((p, i) => (
                    <div key={i} className="grid gap-px bg-kv-ink/10 sm:grid-cols-2" data-lenis-prevent>
                      {p.before ? (
                        <pre tabIndex={0} className="max-h-96 overflow-auto bg-kv-red-bg p-2 font-mono text-[11.5px] leading-5 text-kv-red">{p.before}</pre>
                      ) : null}
                      <pre
                        tabIndex={0}
                        className={`max-h-96 overflow-auto bg-kv-green-bg p-2 font-mono text-[11.5px] leading-5 text-kv-green ${p.before ? "" : "sm:col-span-2"}`}
                      >
                        {p.after}
                      </pre>
                      {p.after.split("\n").length > 20 ? (
                        <p className="bg-kv-side px-3 py-1.5 text-[12px] text-kv-mut sm:col-span-2">{p.after.split("\n").length} lines: scroll to read them all.</p>
                      ) : null}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {isPr && view.status === "applied" ? (
        <div className="border-b border-kv-ink/10 px-4 py-3">
          <MergeChecklist view={view} noun={noun} pr={view.live?.pr ?? null} hostName={hostName} note={view.live?.note ?? null} />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        {view.status === "pending" ? (
          <>
            <button
              type="button"
              disabled={working !== null}
              onClick={() => void act("apply")}
              className="inline-flex items-center gap-1.5 rounded-full bg-kv-solid px-4 py-2 text-[13px] font-semibold text-[#FFD400] disabled:opacity-50"
            >
              {working === "apply" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
              {approveLabel}
            </button>
            <button
              type="button"
              disabled={working !== null}
              onClick={() => void act("dismiss")}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-kv-mut hover:text-kv-ink disabled:opacity-50"
            >
              <X className="size-3.5" aria-hidden /> Dismiss
            </button>
            <span className="text-[12px] text-kv-faint">
              {isPr ? `Nothing changes until you approve. Approving opens a ${noun}; it does not deploy.` : "Nothing changes until you approve."}
            </span>
          </>
        ) : null}

        {view.status === "applying" || view.status === "merging" || view.status === "rolling_back" ? (
          <span className="inline-flex items-center gap-2 text-[13px] text-kv-mut" role="status">
            <KavoLoader size={20} />
            {view.status === "merging" ? "Checking everything once more, then merging..." : view.status === "rolling_back" ? "Rolling back..." : "Working on it..."}
          </span>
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
              <button
                type="button"
                disabled={working !== null || !view.live?.pr?.gate.ok}
                onClick={() => setConfirm("merge")}
                title={view.live?.pr?.gate.reason ?? undefined}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#12B76A] px-4 py-2 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:bg-kv-ink/15 disabled:text-kv-mut"
              >
                {working === "merge" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <ShieldCheck className="size-3.5" aria-hidden />}
                Merge and deploy
              </button>
              {view.resultUrl ? (
                <a
                  href={view.resultUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-kv-ink px-3.5 py-2 text-[13px] font-semibold"
                >
                  View {noun} <ExternalLink className="size-3.5" aria-hidden />
                </a>
              ) : null}
              {view.live?.pr?.preview?.url ? (
                <button
                  type="button"
                  onClick={() =>
                    onAsk(
                      `Audit the deploy preview at ${view.live?.pr?.preview?.url ?? ""} for the ${noun} you opened (${view.resultUrl ?? view.title}) and confirm each fix works before I merge it.`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-kv-ink/20 px-3.5 py-2 text-[13px] font-semibold text-kv-body"
                >
                  <RefreshCw className="size-3.5" aria-hidden /> Verify the preview
                </button>
              ) : null}
              <RefreshButton refreshing={refreshing} stale={stale} onClick={() => void refreshNow()} />
            </>
          )
        ) : null}

        {view.status === "applied" && !isPr ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-kv-green">
            <Check className="size-4" aria-hidden />{" "}
            {view.kind === "webflow_publish" ? "Publishing started" : view.kind === "cloudflare_purge" ? "Done" : "Deploy started"}
          </span>
        ) : null}

        {view.status === "merged" ? (
          production?.phase === "untracked" ? (
            <>
              <p className="w-full text-[13px] leading-6 text-kv-body">
                <Check className="mr-1 inline size-4 text-kv-green" aria-hidden />
                Merged into {base}. Kavo can&apos;t see where this deploys, so check the live site once your host has built it.
              </p>
              <CheckLiveButton onClick={() => onAsk("The fixes are merged. Check the live site now and confirm each fix works.")} />
            </>
          ) : stale ? (
            <>
              <p className="w-full text-[13px] leading-6 text-kv-body">
                Still not live after 10 minutes. Open {hostName ?? "your host"} to look at the deploy, or check again.
              </p>
              {production?.deployUrl ? <OpenLink href={production.deployUrl}>Open the deploy</OpenLink> : null}
              <RefreshButton refreshing={refreshing} stale onClick={() => void refreshNow()} />
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-kv-ink" role="status">
                <KavoLoader size={20} />
                {production?.phase === "building"
                  ? `Deploying to production${hostName ? ` on ${hostName}` : ""}...`
                  : production?.error
                    ? production.error
                    : `Merged. Waiting for ${hostName ?? "your host"} to start the production deploy...`}
              </span>
              {production?.deployUrl ? <OpenLink href={production.deployUrl}>Open the deploy</OpenLink> : null}
            </>
          )
        ) : null}

        {view.status === "live" ? (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-kv-green-bg px-3 py-1.5 text-[13px] font-semibold text-kv-green">
              <Check className="size-4" aria-hidden /> Live{liveUrl ? ` on ${hostOfUrl(liveUrl)}` : ""}
            </span>
            <CheckLiveButton
              onClick={() =>
                onAsk(
                  `The fix "${view.title}" is now live${liveUrl ? ` on ${liveUrl}` : ""}. Audit the live site and confirm each fix works.`,
                )
              }
            />
          </>
        ) : null}

        {view.status === "deploy_failed" ? (
          <>
            <p className="w-full text-[13px] leading-6 text-kv-red" role="alert">
              <AlertTriangle className="mr-1 inline size-4" aria-hidden />
              The production deploy failed{production?.error ? `: ${production.error}` : "."} The failed build was not published, so your site
              still runs the previous version.
            </p>
            {production?.deployUrl ? <OpenLink href={production.deployUrl}>Open the deploy</OpenLink> : null}
            <button
              type="button"
              onClick={() => onAsk(`The production deploy for "${view.title}" failed. Read the build log, find the cause and propose a fix.`)}
              className="inline-flex items-center gap-1.5 rounded-full bg-kv-solid px-3.5 py-2 text-[13px] font-semibold text-[#FFD400]"
            >
              Ask Kavo why it failed
            </button>
          </>
        ) : null}

        {(view.status === "live" || view.status === "deploy_failed" || view.status === "merged") && rollback?.available && rollback.to ? (
          confirm === "rollback" ? (
            <ConfirmBox
              title={`Roll back ${siteLabel ?? rollback.siteName ?? "the site"}?`}
              body={`This puts the production deploy from ${ago(rollback.to.at) ?? "before the merge"}${
                rollback.to.commit ? ` (commit ${short(rollback.to.commit)})` : ""
              } live again on ${HOST_NAMES[rollback.provider ?? ""] ?? "your host"}. The code stays merged in ${view.target}; ask Kavo for a revert to undo it there.${
                rollback.provider === "vercel" ? " Vercel then stops promoting new production deploys automatically until you promote one again." : ""
              }`}
              confirmLabel="Yes, roll back"
              tone="stop"
              busy={working === "rollback"}
              onConfirm={() => void act("rollback", { deployId: rollback.to?.id })}
              onCancel={() => setConfirm(null)}
            />
          ) : (
            <button
              type="button"
              disabled={working !== null}
              onClick={() => setConfirm("rollback")}
              className="inline-flex items-center gap-1.5 rounded-full border border-kv-ink/20 px-3.5 py-2 text-[13px] font-semibold text-kv-body hover:border-kv-red hover:text-kv-red disabled:opacity-50"
            >
              <RotateCcw className="size-3.5" aria-hidden /> Roll back
            </button>
          )
        ) : null}

        {view.status === "rolled_back" ? (
          <>
            <p className="w-full text-[13px] leading-6 text-kv-body">
              <RotateCcw className="mr-1 inline size-4" aria-hidden />
              Rolled back {ago(view.rollback?.at) ?? ""}. Production is on the previous version
              {view.rollback?.commit ? ` (commit ${short(view.rollback.commit)})` : ""}. The code is still merged in {view.target}.
            </p>
            <button
              type="button"
              onClick={() => onAsk(`I rolled back "${view.title}". Propose a pull request that reverts it in ${view.target}, and explain what went wrong.`)}
              className="inline-flex items-center gap-1.5 rounded-full border border-kv-ink/20 px-3.5 py-2 text-[13px] font-semibold text-kv-body"
            >
              Ask Kavo to revert it in the code
            </button>
          </>
        ) : null}

        {view.status === "dismissed" ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-kv-faint">
            <Trash2 className="size-3.5" aria-hidden /> Dismissed
          </span>
        ) : null}

        {view.error || error ? (
          <p className="w-full text-[13px] text-kv-red" role="alert">
            {error ?? view.error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

const VERDICT: Record<ReadinessSummary["verdict"], { text: string; className: string }> = {
  ready: { text: "Ready to ship safely", className: "bg-kv-green-bg text-kv-green" },
  caution: { text: "Can ship, with care", className: "bg-kv-amber-bg text-kv-amber" },
  blocked: { text: "Not safe to ship", className: "bg-kv-red-bg text-kv-red" },
};

/** What Kavo checked before proposing, and exactly what approving starts. */
function ReadinessPanel({ readiness, base }: { readiness: ReadinessSummary; base: string }) {
  const t = readiness.target;
  const host = t ? HOST_NAMES[t.provider] : null;
  const v = VERDICT[readiness.verdict];
  const previews = t?.previews === "on" && !t.buildsStopped;
  return (
    <div className="border-b border-kv-ink/10 bg-kv-bg px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${v.className}`}>
          <ShieldCheck className="size-3.5" aria-hidden /> {v.text}
        </span>
        <span className="text-[12.5px] text-kv-mut">
          {t
            ? `Deploys to ${hostOfUrl(t.url) ?? t.name} on ${host} from ${t.productionBranch ?? base}. Deploy previews ${
                previews ? "on" : t.previews === "off" ? "off" : "unknown"
              }.`
            : "Kavo can't see where this deploys."}
        </span>
      </div>
      {readiness.cautions.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {readiness.cautions.map((c) => (
            <li key={c} className="flex gap-2 text-[12.5px] leading-5 text-kv-amber">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {c}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-kv-mut">What happens when you approve</p>
      <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[12.5px] leading-5 text-kv-body">
        <li>Kavo opens a pull request on a new branch. {base} is not touched.</li>
        <li>{previews ? `${host} builds a deploy preview and the checks run.` : "The checks run on the pull request."}</li>
        <li>You merge from here, only once everything is green.</li>
        <li>{t ? `Kavo watches the production deploy, and you can roll back from here.` : "You check the live site after your host deploys it."}</li>
      </ol>
    </div>
  );
}

type StepState = "done" | "active" | "waiting" | "failed" | "skipped";

function StepIcon({ state }: { state: StepState }) {
  if (state === "done") return <Check className="size-3.5 text-white" aria-hidden />;
  if (state === "active") return <Loader2 className="size-3.5 animate-spin text-kv-amber" aria-hidden />;
  if (state === "failed") return <X className="size-3.5 text-white" aria-hidden />;
  if (state === "skipped") return <Minus className="size-3.5 text-kv-mut" aria-hidden />;
  return <Circle className="size-2.5 text-kv-faint" aria-hidden />;
}

const STEP_BG: Record<StepState, string> = {
  done: "bg-[#12B76A]",
  active: "bg-kv-amber-bg",
  failed: "bg-[#D92D20]",
  skipped: "bg-kv-side",
  waiting: "bg-kv-side",
};

const STEP_WORD: Record<StepState, string> = { done: "done", active: "in progress", failed: "failed", skipped: "not used", waiting: "waiting" };

function Step({ state, title, children }: { state: StepState; title: string; children?: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full ${STEP_BG[state]}`}>
        <StepIcon state={state} />
      </span>
      <div className="min-w-0 text-[13px] leading-6">
        <span className="font-semibold text-kv-ink">{title}</span>
        <span className="sr-only"> ({STEP_WORD[state]})</span>
        {children ? <span className="text-kv-mut"> · {children}</span> : null}
      </div>
    </li>
  );
}

/** The four steps between an open pull request and production, read live. */
function MergeChecklist({
  view,
  noun,
  pr,
  hostName,
  note,
}: {
  view: ProposalView;
  noun: string;
  pr: PullRequestLive | null;
  hostName: string | null;
  note: string | null;
}) {
  const title = noun === "merge request" ? "Merge request opened" : "Pull request opened";
  if (!pr) {
    return (
      <div>
        <ol className="space-y-1.5">
          <Step state="done" title={title}>
            {view.resultUrl ? <OpenLink href={view.resultUrl} inline>View it</OpenLink> : null}
          </Step>
        </ol>
        <p className="mt-2 inline-flex items-center gap-2 text-[12.5px] text-kv-mut" role="status">
          {note ? note : (
            <>
              <Loader2 className="size-3.5 animate-spin" aria-hidden /> Reading the checks and the deploy preview...
            </>
          )}
        </p>
      </div>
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
  const preview: { state: StepState; detail: ReactNode } = !pr.previewsExpected
    ? { state: "skipped", detail: p?.url ? <OpenLink href={p.url} inline>Open preview</OpenLink> : hostName ? `${hostName} builds no deploy previews here` : "Kavo can't see a deploy preview for this repository" }
    : !p || p.phase === "none"
      ? { state: "waiting", detail: `waiting for ${hostName ?? "the host"} to start it` }
      : p.phase === "building"
        ? { state: "active", detail: `building on ${hostName ?? "the host"}` }
        : p.phase === "ready"
          ? { state: "done", detail: p.url ? <OpenLink href={p.url} inline>Open preview</OpenLink> : "ready" }
          : p.phase === "failed"
            ? { state: "failed", detail: p.error ?? "the build failed" }
            : p.phase === "skipped"
              ? { state: "failed", detail: `${hostName ?? "the host"} skipped it` }
              : { state: "waiting", detail: "can't read it right now" };

  return (
    <div>
      <ol className="space-y-1.5">
        <Step state={pr.state === "open" ? "done" : "failed"} title={title}>
          {pr.state === "closed" ? "it was closed" : view.resultUrl ? <OpenLink href={view.resultUrl} inline>View it</OpenLink> : null}
        </Step>
        <Step state={checks.state} title="Checks passed">
          {checks.detail}
        </Step>
        <Step state={preview.state} title="Preview built">
          {preview.detail}
        </Step>
        <Step state={pr.gate.ok ? "active" : "waiting"} title="Approved by you">
          {pr.gate.ok ? "ready for your go-ahead" : "unlocks when the steps above are green"}
        </Step>
      </ol>
      {!pr.gate.ok && pr.gate.reason ? (
        <p className="mt-2 text-[12.5px] leading-5 text-kv-mut">
          <span className="font-semibold text-kv-body">Merge is locked:</span> {pr.gate.reason}
        </p>
      ) : null}
      {note ? <p className="mt-1 text-[12.5px] text-kv-red">{note}</p> : null}
    </div>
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
  return (
    <div className="w-full rounded-xl border border-kv-ink bg-kv-bg p-3" role="alertdialog" aria-label={title}>
      <p className="text-[13.5px] font-semibold text-kv-ink">{title}</p>
      <p className="mt-1 text-[12.5px] leading-5 text-kv-body">{body}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          autoFocus
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold disabled:opacity-50 ${
            tone === "go" ? "bg-[#12B76A] text-white" : "bg-kv-solid text-[#FFD400]"
          }`}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : tone === "go" ? <Check className="size-3.5" aria-hidden /> : <RotateCcw className="size-3.5" aria-hidden />}
          {confirmLabel}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className="rounded-full px-3 py-2 text-[13px] font-semibold text-kv-mut hover:text-kv-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}

function OpenLink({ href, children, inline = false }: { href: string; children: ReactNode; inline?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={
        inline
          ? "inline-flex items-center gap-1 font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2"
          : "inline-flex items-center gap-1.5 rounded-full border border-kv-ink px-3.5 py-2 text-[13px] font-semibold"
      }
    >
      {children} <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

function CheckLiveButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full bg-kv-solid px-3.5 py-2 text-[13px] font-semibold text-[#FFD400]"
    >
      <RefreshCw className="size-3.5" aria-hidden /> Check the live site
    </button>
  );
}

function RefreshButton({ refreshing, stale, onClick }: { refreshing: boolean; stale: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={refreshing}
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[12.5px] font-semibold text-kv-mut hover:text-kv-ink disabled:opacity-50"
    >
      <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} aria-hidden /> {stale ? "Check again" : "Refresh"}
    </button>
  );
}

function StatusText({ status, isPr }: { status: ProposalView["status"]; isPr: boolean }) {
  const text: Record<ProposalView["status"], string> = {
    pending: "Waiting for your approval",
    applying: "Opening",
    applied: isPr ? "Open" : "Done",
    merging: "Merging",
    merged: "Deploying",
    live: "Live",
    deploy_failed: "Deploy failed",
    rolling_back: "Rolling back",
    rolled_back: "Rolled back",
    dismissed: "Dismissed",
    failed: "Failed",
    // Only used by checks of what customers see, which have their own card.
    checking: "Checking",
    checked: "Checked",
    locked: "Not on this plan",
  };
  return <span>{text[status]}</span>;
}

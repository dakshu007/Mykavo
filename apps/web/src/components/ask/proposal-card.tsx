"use client";

import { useEffect, useState } from "react";
import { Check, ExternalLink, GitPullRequest, Loader2, RefreshCw, Trash2, X, Zap } from "lucide-react";
import { BrandTile } from "@/components/ask/brand-logos";
import { KavoLoader } from "@/components/ask/kavo-loader";
import type { ProposalView } from "@/lib/ask/proposals";

/**
 * A change Kavo proposed, waiting for the person: a GitHub pull request or a
 * GitLab merge request (with each file's before and after), or a hosting
 * action. Nothing happens until they press Approve; code goes live only when
 * they merge it.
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
/** The service a proposal acts on, for its logo. */
function providerOf(view: ProposalView): string | null {
  if (view.kind === "gitlab_merge_request" || view.host === "gitlab") return "gitlab";
  if (view.kind === "pull_request") return "github";
  const m = /^(cloudflare|netlify|vercel|render|webflow)_/.exec(view.kind);
  return m ? m[1] : null;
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
  const [working, setWorking] = useState<"apply" | "merge" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(initial.status === "pending");

  // A card restored from this device may be out of date: refresh it once.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/ask/proposals/${encodeURIComponent(initial.id)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { proposal: ProposalView };
        if (alive) setView(data.proposal);
      } catch {
        // offline: keep what we have
      }
    })();
    return () => {
      alive = false;
    };
  }, [initial.id]);

  async function act(action: "apply" | "merge" | "dismiss") {
    setWorking(action);
    setError(null);
    try {
      const res = await fetch(`/api/ask/proposals/${encodeURIComponent(view.id)}/${action}`, { method: "POST" });
      const data = (await res.json()) as { proposal?: ProposalView; error?: string };
      if (!res.ok || !data.proposal) {
        setError(data.error ?? "That didn't work. Please try again.");
        return;
      }
      setView(data.proposal);
      onChange?.(data.proposal);
    } catch {
      setError("Connection lost. Please try again.");
    } finally {
      setWorking(null);
    }
  }

  const isPr = view.kind === "pull_request" || view.kind === "gitlab_merge_request";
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

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-[#151515] bg-white shadow-[3px_3px_0_#151515]">
      <div className="flex items-start gap-3 border-b border-[#151515]/10 px-4 py-3">
        {provider ? (
          <span className="relative mt-0.5 shrink-0">
            <BrandTile provider={provider} size={36} />
            <span className="absolute -bottom-1 -right-1 inline-flex size-[18px] items-center justify-center rounded-md border border-white bg-[#151515] text-[#FFD400]">
              {isPr ? <GitPullRequest className="size-2.5" aria-hidden /> : <Zap className="size-2.5" aria-hidden />}
            </span>
          </span>
        ) : (
          <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#151515] text-[#FFD400]">
            {isPr ? <GitPullRequest className="size-4" aria-hidden /> : <Zap className="size-4" aria-hidden />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6B6B60]">
            {heading} · {view.target} · <StatusText status={view.status} />
          </p>
          <p className="mt-0.5 text-[15px] font-semibold leading-6 text-[#151515]">{view.title}</p>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-6 text-[#3D3D36]">{view.summary.slice(0, 1_200)}</p>
        </div>
      </div>

      {isPr && view.files && view.files.length > 0 ? (
        <div className="border-b border-[#151515]/10 px-4 py-3">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="text-[13px] font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-2"
          >
            {open ? "Hide" : "Show"} the {view.files.length} {view.files.length === 1 ? "file" : "files"} it changes
          </button>
          {open ? (
            <ul className="mt-3 space-y-3">
              {view.files.map((f) => (
                <li key={f.path} className="rounded-xl border border-[#151515]/10">
                  <div className="flex flex-wrap items-center gap-2 border-b border-[#151515]/10 bg-[#F3F1E6] px-3 py-2">
                    <code className="font-mono text-[12.5px] font-semibold">{f.path}</code>
                    {f.isNew ? <span className="rounded bg-[#D1FADF] px-1.5 text-[11px] font-semibold text-[#05603A]">new file</span> : null}
                    <span className="text-[12.5px] text-[#6B6B60]">{f.reason}</span>
                  </div>
                  {f.preview.map((p, i) => (
                    <div key={i} className="grid gap-px bg-[#151515]/10 sm:grid-cols-2" data-lenis-prevent>
                      {p.before ? (
                        <pre className="overflow-x-auto bg-[#FFF1F0] p-2 font-mono text-[11.5px] leading-5 text-[#7A271A]">{p.before}</pre>
                      ) : null}
                      <pre
                        className={`overflow-x-auto bg-[#ECFDF3] p-2 font-mono text-[11.5px] leading-5 text-[#05603A] ${p.before ? "" : "sm:col-span-2"}`}
                      >
                        {p.after}
                      </pre>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        {view.status === "pending" ? (
          <>
            <button
              type="button"
              disabled={working !== null}
              onClick={() => void act("apply")}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#151515] px-4 py-2 text-[13px] font-semibold text-[#FFD400] disabled:opacity-50"
            >
              {working === "apply" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
              {approveLabel}
            </button>
            <button
              type="button"
              disabled={working !== null}
              onClick={() => void act("dismiss")}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-semibold text-[#6B6B60] hover:text-[#151515] disabled:opacity-50"
            >
              <X className="size-3.5" aria-hidden /> Dismiss
            </button>
            <span className="text-[12px] text-[#9C9E93]">Nothing changes until you approve.</span>
          </>
        ) : null}

        {view.status === "applying" || view.status === "merging" ? (
          <span className="inline-flex items-center gap-2 text-[13px] text-[#6B6B60]">
            <KavoLoader size={20} /> Working on it...
          </span>
        ) : null}

        {view.status === "applied" && isPr ? (
          <>
            {view.resultUrl ? (
              <a
                href={view.resultUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#151515] px-3.5 py-2 text-[13px] font-semibold"
              >
                View {noun} <ExternalLink className="size-3.5" aria-hidden />
              </a>
            ) : null}
            <button
              type="button"
              onClick={() =>
                onAsk(
                  `Check the deploy preview for the ${noun} you opened (${view.resultUrl ?? view.title}) and confirm each fix works before I merge it.`,
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-[#151515]/20 px-3.5 py-2 text-[13px] font-semibold text-[#3D3D36]"
            >
              <RefreshCw className="size-3.5" aria-hidden /> Verify the preview
            </button>
            <button
              type="button"
              disabled={working !== null}
              onClick={() => {
                if (window.confirm(`Merge this ${noun}? If your site deploys from this branch, the changes go live.`)) void act("merge");
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#12B76A] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50"
            >
              {working === "merge" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
              Merge and deploy
            </button>
          </>
        ) : null}

        {view.status === "applied" && !isPr ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#05603A]">
            <Check className="size-4" aria-hidden /> {view.kind === "webflow_publish" ? "Publishing started" : view.kind === "cloudflare_purge" ? "Done" : "Deploy started"}
          </span>
        ) : null}

        {view.status === "merged" ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#05603A]">
              <Check className="size-4" aria-hidden /> Merged. Your host will deploy it shortly.
            </span>
            <button
              type="button"
              onClick={() => onAsk("The fixes are merged and deploying. Check the live site again in a few minutes and confirm they worked.")}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#151515]/20 px-3.5 py-2 text-[13px] font-semibold text-[#3D3D36]"
            >
              <RefreshCw className="size-3.5" aria-hidden /> Check the live site
            </button>
          </>
        ) : null}

        {view.status === "dismissed" ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[#9C9E93]">
            <Trash2 className="size-3.5" aria-hidden /> Dismissed
          </span>
        ) : null}

        {view.error || error ? (
          <p className="w-full text-[13px] text-[#B42318]" role="alert">
            {error ?? view.error}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function StatusText({ status }: { status: ProposalView["status"] }) {
  const text: Record<ProposalView["status"], string> = {
    pending: "Waiting for your approval",
    applying: "Opening",
    applied: "Open",
    merging: "Merging",
    merged: "Merged",
    dismissed: "Dismissed",
    failed: "Failed",
  };
  return <span>{text[status]}</span>;
}

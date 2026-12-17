import {
  AlertTriangle,
  Check,
  CircleDot,
  FileCode2,
  GitPullRequest,
  Loader2,
  OctagonAlert,
  RotateCcw,
  Search,
} from "lucide-react";
import { BrandMark, BrandTile } from "@/components/ask/brand-logos";
import { LogoTile } from "@/components/brand/logo";

/**
 * A live-looking Ask Kavo conversation, built in HTML and CSS rather than a
 * screenshot: the person hands Kavo their site audit, Kavo reads it, checks
 * the live page and the code, flags what is broken, lists the fixes and
 * opens a pull request that waits behind the checks gate for approval.
 *
 * The site, issues and pull request are an illustration, labelled as such,
 * not a customer's data. Decorative motion only (a pulsing dot and spinner),
 * and none of it under prefers-reduced-motion.
 */

function CheckChip({ label, done = true }: { label: string; done?: boolean }) {
  return (
    <li className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#151515]/10 bg-[#FBFAF3] px-2.5 py-1 text-[11.5px] font-medium text-[#3D3D36]">
      {done ? (
        <Check className="size-3 shrink-0 text-[#12B76A]" aria-hidden />
      ) : (
        <Search className="size-3 shrink-0 text-[#6B6B60]" aria-hidden />
      )}
      <span className="truncate">{label}</span>
    </li>
  );
}

function Callout({ tone, title, body }: { tone: "critical" | "warning"; title: string; body: string }) {
  const critical = tone === "critical";
  return (
    <div
      className={`rounded-xl border-l-4 px-3.5 py-2.5 ${
        critical ? "border-[#E5484D] bg-[#FDECEC]" : "border-[#F59E0B] bg-[#FEF4E2]"
      }`}
    >
      <p
        className={`flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] ${
          critical ? "text-[#B42318]" : "text-[#93370D]"
        }`}
      >
        {critical ? (
          <OctagonAlert className="size-3.5" aria-hidden />
        ) : (
          <AlertTriangle className="size-3.5" aria-hidden />
        )}
        {critical ? "Critical" : "Warning"}
      </p>
      <p className="mt-1 text-[13px] font-semibold leading-5 text-[#151515]">{title}</p>
      <p className="mt-0.5 text-[12.5px] leading-5 text-[#3D3D36]">{body}</p>
    </div>
  );
}

const FIXES = [
  { text: "Remove noindex from /pricing", done: true },
  { text: "Point 14 links from /old-plans to /pricing", done: true },
  { text: "Add a canonical tag to /blog/*", done: true },
  { text: "Shorten 9 titles over 60 characters", done: false },
];

const GATE = [
  { label: "Pull request is mergeable", state: "ok" as const },
  { label: "4 of 4 checks passed", state: "ok" as const },
  { label: "Deploy preview is built", state: "ok" as const },
  { label: "Your approval", state: "wait" as const },
];

export function AskKavoPreview() {
  return (
    <figure className="relative">
      <div className="overflow-hidden rounded-2xl border-2 border-[#151515] bg-white shadow-[8px_8px_0_#151515]">
        {/* Window chrome */}
        <div className="flex items-center gap-3 border-b border-[#151515]/10 bg-[#F3F1E6] px-4 py-2.5">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-[#151515]/20" />
            <span className="size-2.5 rounded-full bg-[#151515]/20" />
            <span className="size-2.5 rounded-full bg-[#151515]/20" />
          </span>
          <span className="min-w-0 flex-1 truncate rounded-md bg-white px-2.5 py-1 text-center font-mono text-[11px] text-[#6B6B60]">
            mykavo.app/ask
          </span>
          <span className="hidden items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B6B60] sm:inline-flex">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full rounded-full bg-[#12B76A] opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2 rounded-full bg-[#12B76A]" />
            </span>
            Opus 5.5
          </span>
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {/* The conversation */}
          <div className="space-y-4 p-4 sm:p-6">
            <div className="ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-[#151515] px-3.5 py-2.5 text-[13px] leading-5 text-white">
              Go through the latest site audit for yourstore.com and fix what matters most.
            </div>

            <div className="flex gap-3">
              <LogoTile size={28} className="mt-0.5 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-3">
                <ul className="flex flex-wrap gap-1.5" aria-label="What Kavo checked">
                  <CheckChip label="Reading the site audit" />
                  <CheckChip label="Auditing yourstore.com/pricing" />
                  <CheckChip label="Reading the GitHub repository" />
                  <CheckChip label="Searching the code" />
                </ul>
                <p className="text-[13.5px] leading-6 text-[#151515]">
                  <strong>Your audit found 3 errors that cost traffic now.</strong> I confirmed each on the live site
                  and found where it comes from in your code.
                </p>
                <Callout
                  tone="critical"
                  title="/pricing is set to noindex"
                  body={'app/pricing/page.tsx exports robots: { index: false }, so Google is dropping the page.'}
                />
                <Callout
                  tone="warning"
                  title="14 links point to /old-plans, which returns 404"
                  body="They sit in the header and footer navigation, so every page leaks visitors to a dead end."
                />
                <div>
                  <p className="text-[13px] font-semibold text-[#151515]">Fix list</p>
                  <ul className="mt-1.5 space-y-1">
                    {FIXES.map((f) => (
                      <li key={f.text} className="flex items-start gap-2 text-[12.5px] leading-5 text-[#3D3D36]">
                        <span
                          aria-hidden
                          className={`mt-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded border ${
                            f.done ? "border-[#151515] bg-[#FFD400]" : "border-[#151515]/30 bg-white"
                          }`}
                        >
                          {f.done ? <Check className="size-2.5 text-[#151515]" strokeWidth={3} /> : null}
                        </span>
                        <span>
                          {f.text}
                          {f.done ? <span className="sr-only"> (in the pull request)</span> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* The approval card */}
          <div className="border-t border-[#151515]/10 bg-[#FBFAF3] p-4 sm:p-6 lg:border-l lg:border-t-0">
            <div className="rounded-xl border border-[#151515] bg-white shadow-[4px_4px_0_#151515]">
              <div className="flex items-start gap-3 border-b border-[#151515]/10 p-3.5">
                <BrandTile provider="github" size={32} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B6B60]">
                    <GitPullRequest className="size-3" aria-hidden /> Pull request · waiting for you
                  </p>
                  <p className="mt-0.5 text-[13.5px] font-semibold leading-5 text-[#151515]">
                    Fix noindex, broken links and canonicals
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[#6B6B60]">kavo/fix-audit-issues → main</p>
                </div>
              </div>
              <ul className="space-y-1 border-b border-[#151515]/10 px-3.5 py-2.5" aria-label="Files changed">
                {["app/pricing/page.tsx", "components/site-nav.tsx", "app/blog/[slug]/page.tsx"].map((f) => (
                  <li key={f} className="flex items-center gap-2 font-mono text-[11.5px] text-[#3D3D36]">
                    <FileCode2 className="size-3.5 shrink-0 text-[#6B6B60]" aria-hidden />
                    <span className="truncate">{f}</span>
                  </li>
                ))}
              </ul>
              <div className="px-3.5 py-3">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6B6B60]">
                  Before it can merge
                </p>
                <ul className="mt-2 space-y-1.5">
                  {GATE.map((g) => (
                    <li key={g.label} className="flex items-center gap-2 text-[12.5px] text-[#151515]">
                      {g.state === "ok" ? (
                        <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-[#12B76A]">
                          <Check className="size-2.5 text-white" strokeWidth={3} aria-hidden />
                        </span>
                      ) : (
                        <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-[#151515]">
                          <CircleDot className="size-2 text-[#151515]" aria-hidden />
                        </span>
                      )}
                      <span className={g.state === "wait" ? "font-semibold" : undefined}>{g.label}</span>
                      <span className="sr-only">{g.state === "ok" ? ": passed" : ": waiting"}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3.5 grid gap-2 sm:grid-cols-2">
                  <span className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#151515] bg-[#FFD400] px-3 py-2 text-[12.5px] font-semibold text-[#151515] shadow-[2px_2px_0_#151515]">
                    Merge and deploy
                  </span>
                  <span className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#151515]/20 bg-white px-3 py-2 text-[12.5px] font-medium text-[#151515]">
                    Open preview
                  </span>
                </div>
              </div>
            </div>

            {/* After the merge: the production deploy, watched */}
            <div className="mt-4 rounded-xl border border-[#151515]/12 bg-white p-3.5">
              <p className="flex items-center gap-2 text-[12.5px] font-semibold text-[#151515]">
                <BrandMark provider="vercel" size={13} />
                Production deploy
                <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-[#FFF3B0] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#151515]">
                  <Loader2 className="size-3 motion-safe:animate-spin" aria-hidden /> Watching
                </span>
              </p>
              <p className="mt-1.5 text-[12px] leading-5 text-[#6B6B60]">
                Kavo audits the live site once it is up, and says it is fixed only then.
              </p>
              <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#151515]">
                <RotateCcw className="size-3.5" aria-hidden /> Roll back ready if anything looks wrong
              </p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-4 text-center font-mono text-[11px] text-[#6B6B60]">
        An illustration of an Ask Kavo conversation. yourstore.com is an example site.
      </figcaption>
    </figure>
  );
}

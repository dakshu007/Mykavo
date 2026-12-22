"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Loader2, RefreshCw, ScanSearch, X } from "lucide-react";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { mainUrl } from "@/lib/ask/host";
import { pagePath } from "@/lib/ask/ui-keywords";
import {
  SEVERITY_LABEL,
  fixPrompt,
  planPrompt,
  reachLine,
  scoreLine,
  sinceLine,
  type SeoArea,
  type SeoBoardData,
  type SeoFix,
  type SeoSite,
} from "@/lib/ask/ui-seo";

/**
 * SEO Engineer: a full-site audit as a working list. It runs the crawl, puts
 * what to fix first at the top (with the Google traffic at stake when Search
 * Console is connected), hands any issue to Kavo with a click, and shows what
 * is gone once the site is checked again.
 */

const POLL_MS = 4_000;
/** About 25 minutes: longer than a crawl may take, plus its wait in line. */
const POLL_LIMIT = 375;
const FIRST_ROWS = 8;

const AREAS: { id: SeoArea; label: string }[] = [
  { id: "visitors", label: "Visitors" },
  { id: "sales", label: "Sales" },
  { id: "trust", label: "Trust" },
  { id: "ai", label: "AI answers" },
];

const primary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-kv-solid px-3.5 py-2 text-[13px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-40";
const quiet =
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink disabled:opacity-40";

const count = (n: number) => n.toLocaleString("en-US");
/** "/pricing", or "the homepage" rather than a lone slash. */
const pageName = (url: string) => (pagePath(url) === "/" ? "the homepage" : pagePath(url));

export function SeoEngineer({
  websiteId,
  busy,
  onAsk,
  onKeywords,
  onClose,
}: {
  /** The site to open on; the one audited last otherwise. */
  websiteId: string | null;
  busy: boolean;
  /** Starts a fresh conversation with this question. */
  onAsk: (question: string) => void;
  /** Opens the keyword board, to connect Search Console. */
  onKeywords: (websiteId: string) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [wanted, setWanted] = useState(websiteId);
  const [data, setData] = useState<SeoBoardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);

  const load = useCallback(async (id: string | null) => {
    const turn = ++asked.current;
    try {
      const res = await fetch(`/api/ask/seo${id ? `?website=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const next = (await res.json()) as SeoBoardData;
      // A slower answer for a site they have already left is dropped.
      if (turn !== asked.current) return;
      setData(next);
      setFailed(false);
    } catch {
      if (turn === asked.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(wanted), 0);
    return () => window.clearTimeout(timer);
  }, [load, wanted]);

  const site = data?.site ?? null;
  const siteId = site?.id ?? null;
  const running = Boolean(data?.running);
  useEffect(() => {
    if (!running || !siteId) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > POLL_LIMIT) window.clearInterval(timer);
      else if (!document.hidden) void load(siteId);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, siteId, load]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !box.current) return;
      const stops = Array.from(box.current.querySelectorAll<HTMLElement>("button:not(:disabled):not([tabindex='-1']), a[href], select, input"));
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  async function runAudit() {
    if (!siteId) return;
    setStarting(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/websites/${encodeURIComponent(siteId)}/site-audit`, { method: "POST" });
      // 409: one is already running, which is what they wanted.
      if (!res.ok && res.status !== 409) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error);
      }
      await load(siteId);
    } catch (err) {
      setProblem(err instanceof Error && err.message ? err.message : "The audit didn't start. Please try again.");
    } finally {
      setStarting(false);
    }
  }

  const outOfAudits = data?.audits.limit !== null && data !== null && data.audits.used >= (data.audits.limit ?? 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="seo-engineer-title"
        className="ask-drawer flex h-full w-full max-w-[580px] flex-col border-l border-kv-ink bg-kv-bg text-kv-ink"
      >
        <header className="flex items-center gap-3 px-5 pb-3 pt-4">
          <ScanSearch className="size-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 id="seo-engineer-title" className="text-[17px] font-semibold leading-6">
              SEO Engineer
            </h2>
            {data && data.sites.length > 1 && site ? (
              <SitePicker
                sites={data.sites}
                value={site.id}
                onChange={(id) => {
                  setProblem(null);
                  setData(null);
                  setWanted(id);
                }}
              />
            ) : (
              <p className="truncate text-[12.5px] leading-4 text-kv-mut">{site?.host ?? "What to fix first, and why"}</p>
            )}
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 hover:bg-kv-ink/6 focus-visible:outline-2 focus-visible:outline-kv-ink"
            aria-label="Close SEO Engineer"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-lenis-prevent>
          {problem ? (
            <p role="alert" className="mx-5 mb-3 mt-1 rounded-lg bg-kv-red-bg px-3 py-2 text-[13px] leading-5 text-kv-red">
              {problem}
            </p>
          ) : null}
          {failed && !data ? (
            <Note>
              <p>Your audit didn&apos;t load.</p>
              <button type="button" className={`${primary} mt-3`} onClick={() => void load(wanted)}>
                Try again
              </button>
            </Note>
          ) : !data ? (
            <Note>
              <Loader2 className="mx-auto size-5 animate-spin motion-reduce:animate-none" aria-hidden />
              <p className="mt-2" role="status">
                Opening your audit
              </p>
            </Note>
          ) : !site ? (
            <Note>
              <p className="font-semibold text-kv-ink">Add your website first.</p>
              <p>Kavo audits the websites you monitor with MyKavo.</p>
              <a href={mainUrl("/dashboard/websites/new")} className={`${primary} mt-4`}>
                Add a website
              </a>
            </Note>
          ) : (
            <>
              {data.running ? <Crawling running={data.running} host={site.host} again={data.audit !== null} /> : null}
              {!data.running && data.failed ? (
                <p className="mx-5 mb-3 rounded-lg bg-kv-amber-bg px-3 py-2 text-[13px] leading-5 text-kv-amber">
                  The last audit didn&apos;t finish. The site may have been down or blocking us. {data.canRun ? "You can run it again." : ""}
                </p>
              ) : null}
              {data.audit && data.plan ? (
                <Plan
                  key={data.audit.id}
                  data={data}
                  site={site}
                  busy={busy}
                  starting={starting}
                  outOfAudits={outOfAudits}
                  onAsk={onAsk}
                  onRun={() => void runAudit()}
                  onKeywords={onKeywords}
                />
              ) : data.running ? null : (
                <FirstAudit host={site.host} canRun={data.canRun} starting={starting} onRun={() => void runAudit()} />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function SitePicker({ sites, value, onChange }: { sites: SeoSite[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className="relative -ml-1 inline-flex max-w-full items-center rounded text-kv-mut hover:text-kv-ink">
      <span className="sr-only">Website</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field-sizing-content max-w-full cursor-pointer appearance-none truncate rounded bg-transparent py-0.5 pl-1 pr-5 text-[13px] focus-visible:outline-2 focus-visible:outline-kv-ink"
      >
        {sites.map((s) => (
          <option key={s.id} value={s.id} className="bg-kv-bg text-kv-ink">
            {s.host}
            {s.score !== null ? ` (${s.score})` : s.audited ? "" : " (not audited)"}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-0.5 size-3.5" aria-hidden />
    </label>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="px-8 py-12 text-center text-[13.5px] leading-6 text-kv-mut">{children}</div>;
}

function FirstAudit({ host, canRun, starting, onRun }: { host: string; canRun: boolean; starting: boolean; onRun: () => void }) {
  return (
    <div className="px-7 py-10 text-center">
      <KavoPal scale={5} outlined className="mx-auto" />
      <h3 className="mt-6 text-balance text-[21px] font-semibold leading-7 tracking-tight">Find what holds {host} back on Google</h3>
      <p className="mx-auto mt-2 max-w-[390px] text-[14px] leading-6 text-kv-mut">
        Kavo reads your pages the way a search engine does, checks titles, links, indexing, speed basics and AI search access, then gives you one list in the order to fix it.
      </p>
      {canRun ? (
        <>
          <button type="button" onClick={onRun} disabled={starting} className={`${primary} mt-5 px-5 py-2.5 text-[14px]`}>
            {starting ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
            Audit my site
          </button>
          <p className="mt-3 text-[12.5px] text-kv-mut">Usually one to three minutes. It doesn&apos;t use a question.</p>
        </>
      ) : (
        <p className="mx-auto mt-5 max-w-[340px] rounded-lg bg-kv-ink/5 px-4 py-3 text-[13px] leading-5">You have read-only access. A teammate can start the audit.</p>
      )}
    </div>
  );
}

/** The crawl as it happens: Kavo walks along the pages read out of the pages found. */
function Crawling({ running, host, again }: { running: NonNullable<SeoBoardData["running"]>; host: string; again: boolean }) {
  const known = running.state === "running" && running.pagesFound > 0;
  const share = known ? Math.min(1, running.pagesCrawled / running.pagesFound) : 0;
  return (
    <div className={again ? "mx-5 mb-4 rounded-xl bg-kv-card px-4 pb-4 pt-3" : "px-7 py-10"}>
      <div className="relative mx-3 h-[52px]" aria-hidden>
        <span className="absolute inset-x-0 bottom-0 h-1.5 rounded-full bg-kv-ink/10" />
        <span className="absolute bottom-0 left-0 h-1.5 rounded-full bg-[#FFD400] transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${share * 100}%` }} />
        <span className="absolute bottom-[5px] -translate-x-1/2 transition-[left] duration-700 motion-reduce:transition-none" style={{ left: `${share * 100}%` }}>
          <KavoPal scale={2.5} outlined busy />
        </span>
      </div>
      <p className={`mt-4 font-semibold ${again ? "text-[14px]" : "text-center text-[16px]"}`} role="status">
        {running.state === "queued" ? "Waiting for the crawler" : `Reading ${host}`}
      </p>
      <p className={`text-[13px] leading-5 text-kv-mut ${again ? "" : "text-center"}`}>
        {known
          ? `${count(running.pagesCrawled)} of about ${count(running.pagesFound)} pages read. You can close this; it carries on.`
          : "This starts in a moment. You can close this; it carries on."}
      </p>
    </div>
  );
}

function Plan({
  data,
  site,
  busy,
  starting,
  outOfAudits,
  onAsk,
  onRun,
  onKeywords,
}: {
  data: SeoBoardData;
  site: SeoSite;
  busy: boolean;
  starting: boolean;
  outOfAudits: boolean;
  onAsk: (question: string) => void;
  onRun: () => void;
  onKeywords: (websiteId: string) => void;
}) {
  const audit = data.audit!;
  const plan = data.plan!;
  const [area, setArea] = useState<SeoArea | null>(null);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(plan.fixes[0]?.checkId ?? null);
  const listed = area ? plan.fixes.filter((f) => f.hurts.includes(area)) : plan.fixes;
  const shown = all ? listed : listed.slice(0, FIRST_ROWS);
  const report = mainUrl(`/dashboard/site-audit/${audit.id}`);

  return (
    <>
      <section aria-label="Health score" className="px-5 pb-5 pt-1">
        <div className="flex items-end gap-5">
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-1.5">
              <span className="text-[52px] font-semibold leading-none tracking-tight tabular-nums">{audit.score ?? "n/a"}</span>
              {audit.score !== null ? <span className="text-[14px] text-kv-mut">of 100</span> : null}
            </p>
            <p className="mt-2 text-[14.5px] font-medium leading-5">
              {audit.stoppedReason === "blocked"
                ? "The site's bot protection stopped part of this audit, so some errors may be the firewall's."
                : audit.score !== null
                  ? scoreLine(audit.score, audit.errors, plan.fixes.length)
                  : "No score yet."}
            </p>
            <p className="mt-0.5 text-[13px] leading-5 text-kv-mut">
              {count(audit.pagesCrawled)} {audit.pagesCrawled === 1 ? "page" : "pages"} checked{audit.completedAt ? `, ${when(audit.completedAt)}` : ""}.
              {audit.stoppedReason === "page-limit" ? " It stopped at your plan's page limit." : ""}
            </p>
          </div>
          <ScoreSteps scores={data.scores} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {plan.fixes.length > 0 ? (
            <button type="button" disabled={busy} onClick={() => onAsk(planPrompt(site.host))} className={primary}>
              {plan.fixes.length > 3 ? "Fix the top 3 with Kavo" : "Fix these with Kavo"} <ArrowRight className="size-3.5" aria-hidden />
            </button>
          ) : null}
          {data.canRun && !data.running ? (
            <button type="button" disabled={starting || outOfAudits} onClick={onRun} className={quiet}>
              {starting ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
              {outOfAudits ? "No audits left today" : "Check again"}
            </button>
          ) : null}
        </div>
      </section>

      {plan.fixed.length > 0 ? (
        <section aria-label="Gone since the last audit" className="mx-5 mb-4 rounded-xl bg-kv-green-bg px-4 py-3 text-kv-green">
          <h3 className="text-[13.5px] font-semibold leading-5">
            {plan.fixed.length} {plan.fixed.length === 1 ? "issue is" : "issues are"} gone since the last audit
          </h3>
          <ul className="mt-1 space-y-0.5 text-[13px] leading-5">
            {plan.fixed.slice(0, 4).map((f) => (
              <li key={f.checkId} className="flex gap-1.5">
                <Check className="mt-[3px] size-3.5 shrink-0" aria-hidden /> {f.title}
              </li>
            ))}
            {plan.fixed.length > 4 ? <li className="pl-5">and {plan.fixed.length - 4} more</li> : null}
          </ul>
        </section>
      ) : null}

      {plan.fixes.length === 0 ? (
        <Note>
          <KavoPal scale={3.5} outlined className="mx-auto" />
          <p className="mt-4 font-semibold text-kv-ink">Nothing to fix.</p>
          <p>Look at what could rank higher next.</p>
          <button type="button" className={`${primary} mt-4`} onClick={() => onKeywords(site.id)}>
            Open keywords
          </button>
        </Note>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1 px-4 pb-2" role="group" aria-label="Show issues that hurt">
            <AreaButton label="All" n={plan.fixes.length} on={area === null} onClick={() => setArea(null)} />
            {AREAS.filter((a) => plan.impact[a.id] > 0).map((a) => (
              <AreaButton key={a.id} label={a.label} n={plan.impact[a.id]} on={area === a.id} onClick={() => setArea(area === a.id ? null : a.id)} />
            ))}
          </div>
          <ol className="divide-y divide-kv-ink/8 border-y border-kv-ink/8">
            {shown.map((f) => (
              <FixRow
                key={f.checkId}
                fix={f}
                place={plan.fixes.indexOf(f) + 1}
                host={site.host}
                report={report}
                open={open === f.checkId}
                busy={busy}
                onToggle={() => setOpen(open === f.checkId ? null : f.checkId)}
                onAsk={onAsk}
              />
            ))}
          </ol>
          {listed.length > shown.length ? (
            <button type="button" onClick={() => setAll(true)} className={`${quiet} mx-3 mt-2`}>
              Show {listed.length - shown.length} more
            </button>
          ) : null}
        </>
      )}

      <div className="space-y-1 px-5 pb-8 pt-5 text-[12.5px] leading-5 text-kv-mut">
        {plan.fixes.length > 0 ? (
          <p>
            {data.usesTraffic ? (
              "Ordered by how serious each issue is, how many pages it affects and the Google clicks those pages got in the last 28 days. Handing one to Kavo uses one question."
            ) : (
              <>
                Ordered by how serious each issue is and how many pages it affects.{" "}
                <button
                  type="button"
                  onClick={() => onKeywords(site.id)}
                  className="font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2 focus-visible:outline-2 focus-visible:outline-kv-ink"
                >
                  Connect Search Console
                </button>{" "}
                to put the pages people visit first.
              </>
            )}
          </p>
        ) : null}
        <p>
          <a href={report} className="font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2">
            Open the full report
          </a>
          {data.audits.limit !== null ? `. ${count(data.audits.used)} of ${count(data.audits.limit)} ${data.audits.limit === 1 ? "audit" : "audits"} used today.` : "."}
        </p>
      </div>
    </>
  );
}

/** "today", "yesterday" or "3 Dec". */
function when(iso: string): string {
  const then = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return then.toLocaleDateString("en-US", { day: "numeric", month: "short" });
}

/** Each audit is a step as high as its score, and Kavo stands on the newest. */
function ScoreSteps({ scores }: { scores: number[] }) {
  if (scores.length === 0) return null;
  const steps = scores.slice(-6);
  const last = steps[steps.length - 1]!;
  const before = steps.length > 1 ? steps[steps.length - 2]! : null;
  const diff = before === null ? 0 : last - before;
  return (
    <div className="shrink-0 text-right">
      <div className="flex h-[96px] items-end justify-end" aria-hidden>
        {steps.map((s, i) => {
          const newest = i === steps.length - 1;
          return (
            <span
              key={i}
              className={`relative border-t-[3px] ${newest ? "w-10 border-[#FFD400] bg-[#FFD400]/25" : "w-4 border-kv-ink bg-kv-ink/8"}`}
              style={{ height: 6 + (s / 100) * 50 }}
            >
              {newest ? <KavoPal scale={2.5} outlined className="absolute bottom-full left-1/2 -translate-x-1/2" /> : null}
            </span>
          );
        })}
      </div>
      <p className={`mt-1.5 text-[12.5px] leading-4 ${diff > 0 ? "text-kv-green" : diff < 0 ? "text-kv-red" : "text-kv-mut"}`}>
        {before === null ? "First audit" : diff === 0 ? `Same as before` : `${diff > 0 ? "Up" : "Down"} ${Math.abs(diff)} from ${before}`}
      </p>
    </div>
  );
}

function AreaButton({ label, n, on, onClick }: { label: string; n: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-lg px-2.5 py-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-kv-ink ${on ? "bg-kv-pale font-semibold text-kv-ink" : "text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink"}`}
    >
      {label} <span className="tabular-nums">{n}</span>
    </button>
  );
}

const SEVERITY_TONE: Record<SeoFix["severity"], string> = { ERROR: "text-kv-red", WARNING: "text-kv-amber", NOTICE: "text-kv-mut" };

function FixRow({
  fix: f,
  place,
  host,
  report,
  open,
  busy,
  onToggle,
  onAsk,
}: {
  fix: SeoFix;
  place: number;
  host: string;
  report: string;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAsk: (question: string) => void;
}) {
  const since = sinceLine(f);
  return (
    <li className={open ? "bg-kv-card" : ""}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-kv-ink/3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
      >
        <span className="w-6 shrink-0 text-[17px] font-semibold leading-5 tabular-nums" aria-label={`Number ${place}`}>
          {place}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14.5px] font-medium leading-5">{f.title}</span>
          <span className="block text-[12.5px] leading-5 text-kv-mut">
            <span className={SEVERITY_TONE[f.severity]}>{SEVERITY_LABEL[f.severity]}</span>, {reachLine(f)}
          </span>
        </span>
        {f.since === "new" ? <span className="shrink-0 rounded bg-kv-pale px-1.5 text-[12px] font-semibold leading-5">New</span> : null}
        <ChevronDown className={`mt-0.5 size-4 shrink-0 text-kv-faint transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div className="pb-4 pl-14 pr-5 text-[13.5px] leading-5 text-kv-body">
          <p>{f.costs || f.means}</p>
          <p className="mt-2">
            <span className="font-semibold text-kv-ink">The fix: </span>
            {f.fix}
          </p>
          {f.examples.length > 0 ? (
            <ul className="mt-3 space-y-1.5 text-[13px]">
              {f.examples.slice(0, 3).map((e) => (
                <li key={e.url} className="min-w-0">
                  <a
                    href={e.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="block truncate font-medium text-kv-ink underline decoration-kv-ink/25 underline-offset-2 hover:decoration-kv-ink"
                  >
                    {pageName(e.url)}
                  </a>
                  <span className="block truncate text-[12.5px] text-kv-mut">
                    {[
                      e.clicks ? `${count(e.clicks)} Google ${e.clicks === 1 ? "click" : "clicks"}` : null,
                      e.detail ?? null,
                      e.foundOn?.[0] ? `linked from ${pageName(e.foundOn[0])}` : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {since && f.since !== "new" ? <p className="mt-2 text-[12.5px] text-kv-mut">{since}.</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button type="button" disabled={busy} onClick={() => onAsk(fixPrompt(host, f))} className={primary}>
              Fix this with Kavo <ArrowRight className="size-3.5" aria-hidden />
            </button>
            <a href={`${report}/issue/${encodeURIComponent(f.checkId)}`} className={quiet}>
              {f.pages > 3 ? `See all ${count(f.pages)} pages` : "See the details"}
            </a>
          </div>
        </div>
      ) : null}
    </li>
  );
}

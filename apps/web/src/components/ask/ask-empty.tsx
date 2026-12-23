"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronRight, ListChecks, PenLine, Plus, ScanSearch, TrendingDown, TrendingUp, Users, Wrench, X, type LucideIcon } from "lucide-react";
import { KavoMark } from "@/components/ask/kavo-mark";
import { mainUrl } from "@/lib/ask/host";
import type { Briefing, BriefingSite, SiteState } from "@/lib/ask/briefing";
import type { StartStep } from "@/lib/ask/ui-plan";
import { improvePrompt, pagePath } from "@/lib/ask/ui-keywords";
import type { KeywordTeaser } from "@/lib/ask/keyword-data";
import { openFixCount, type SiteFixes } from "@/lib/ask/ui-fixboard";
import { PLAYBOOK_GROUPS, SLASH_COMMANDS, type PlaybookGroup, type SlashCommand } from "@/lib/ask/ui-commands";

/**
 * The first screen of Ask Kavo: a question, a box to answer it in, and one
 * row of ways to start. Choosing one unfolds a short list in place. People
 * with monitored sites also see, quietly below, which of them need a look.
 * The column starts at a fixed height, so opening a list never moves the box.
 */

const ADD_SITE_COMMAND = SLASH_COMMANDS.find((c) => c.id === "add-site")!;

const GROUP_ICONS: Record<PlaybookGroup, LucideIcon> = {
  audit: ScanSearch,
  rank: TrendingUp,
  traffic: TrendingDown,
  fix: Wrench,
  write: PenLine,
  client: Users,
};

export function EmptyState({
  composer,
  briefing,
  fixes,
  start,
  onStart,
  onPrompt,
  onPlaybook,
  onSite,
  onFixes,
  onSeo,
  onRefresh,
  onKeywords,
  signedIn,
}: {
  composer: React.ReactNode;
  briefing: Briefing | null;
  fixes: SiteFixes[];
  /** The one thing worth doing first, when Kavo knows their websites. */
  start: StartStep | null;
  /** Asks the question straight away. */
  onStart: (question: string) => void;
  onPrompt: (prompt: string) => void;
  onPlaybook: (playbook: SlashCommand) => void;
  onSite: (site: string) => void;
  onFixes: () => void;
  /** Opens the SEO Engineer on one site, or on the one audited last. */
  onSeo: (websiteId: string | null) => void;
  /** Loads the briefing again after a change on it was marked. */
  onRefresh: () => Promise<void>;
  onKeywords: (websiteId: string | null) => void;
  signedIn: boolean;
}) {
  const [group, setGroup] = useState<PlaybookGroup | null>(null);
  const openFixes = openFixCount(fixes);
  const mine = useThisWasMe(onRefresh);
  const onMine = briefing?.canApprove ? mine.mark : null;

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 pb-16 pt-[max(2.5rem,17svh)] sm:px-6">
      <div className="mb-7 flex flex-col items-center gap-5 text-center">
        <KavoMark size={44} />
        <h1 className="text-balance text-[32px] font-medium leading-[1.15] tracking-[-0.025em] sm:text-[42px]">
          {signedIn ? (
            <>
              What are we <Swipe>fixing?</Swipe>
            </>
          ) : (
            <>
              What should Kavo <Swipe>fix?</Swipe>
            </>
          )}
        </h1>
      </div>

      {composer}

      <div className="ask-chips -mx-4 mt-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0" data-lenis-prevent>
        {PLAYBOOK_GROUPS.map((g) => {
          const Icon = GROUP_ICONS[g.id];
          const on = g.id === group;
          return (
            <button
              key={g.id}
              type="button"
              aria-expanded={on}
              aria-controls="playbook-list"
              onClick={() => setGroup(on ? null : g.id)}
              className={`${pill} ${on ? "border-kv-ink text-kv-ink" : ""}`}
            >
              <Icon className="size-4" aria-hidden /> {g.label}
            </button>
          );
        })}
        {openFixes > 0 ? (
          <button type="button" onClick={onFixes} className={`${pill} md:hidden`}>
            <ListChecks className="size-4" aria-hidden /> {openFixes} open {openFixes === 1 ? "fix" : "fixes"}
          </button>
        ) : null}
      </div>

      <div id="playbook-list">
        {group ? (
          <section key={group} aria-label={PLAYBOOK_GROUPS.find((g) => g.id === group)?.label} className="ask-pop relative mt-4">
            <button
              type="button"
              onClick={() => setGroup(null)}
              className="absolute right-2 top-2.5 z-10 rounded-lg p-1.5 text-kv-faint hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
              aria-label="Close the list"
            >
              <X className="size-4" aria-hidden />
            </button>
            <ul className="divide-y divide-kv-ink/8 border-y border-kv-ink/8">
              {group === "audit" && signedIn ? (
                <PlaybookRow label="SEO Engineer" description="Check every page and see what to fix first" onClick={() => onSeo(null)} />
              ) : null}
              {SLASH_COMMANDS.filter((c) => c.group === group && !c.needsThread).map((c) => (
                <PlaybookRow key={c.id} label={c.label} description={c.description} onClick={() => onPlaybook(c)} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {briefing ? <MarkedNotice mine={mine} /> : null}

      {start && !group ? <StartHere start={start} onStart={onStart} onFixes={onFixes} onMine={onMine} busy={mine.busy} /> : null}
      {!start && !group && (!signedIn || briefing) ? <HowItGoes /> : null}

      {briefing && !group ? (
        <div className="mt-4 space-y-4">
          {briefing.totalSites > 0 ? (
            <SitesNow
              briefing={briefing}
              onSite={onSite}
              onPrompt={onPrompt}
              onSeo={onSeo}
              onMine={onMine}
              busy={mine.busy}
              onAdd={() => onPlaybook(ADD_SITE_COMMAND)}
            />
          ) : null}
          {briefing.keywords ? <CloseToTheTop teaser={briefing.keywords} onKeywords={onKeywords} onPrompt={onPrompt} /> : null}
        </div>
      ) : null}
    </div>
  );
}

interface MarkedChange {
  id: string;
  title: string;
  host: string;
}

/**
 * "This was me": says a change was expected, the same decision as Approve on
 * the change's page, so later scans stay quiet about it. One tap, and one tap
 * to take it back.
 */
function useThisWasMe(onRefresh: () => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [marked, setMarked] = useState<MarkedChange | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(change: MarkedChange, action: "approve" | "reopen") {
    if (busy) return;
    setBusy(change.id);
    setError(null);
    try {
      const res = await fetch(`/api/changes/${encodeURIComponent(change.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error("not saved");
      await onRefresh();
      setMarked(action === "approve" ? change : null);
    } catch {
      setError(action === "approve" ? "That was not saved. Please try again." : "Could not undo that. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return {
    busy,
    marked,
    error,
    mark: (change: MarkedChange) => void decide(change, "approve"),
    undo: () => marked && void decide(marked, "reopen"),
  };
}

function MarkedNotice({ mine }: { mine: ReturnType<typeof useThisWasMe> }) {
  const { marked, error, busy } = mine;
  const undo = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone with its change, so the keyboard lands on Undo.
  useEffect(() => {
    if (marked) undo.current?.focus({ preventScroll: true });
  }, [marked]);
  return (
    <div role="status">
      {error ? <p className="mt-6 text-center text-[13.5px] leading-5 text-kv-red">{error}</p> : null}
      {marked && !error ? (
        <div className="ask-msg-in mt-6 flex items-center gap-3 rounded-2xl border border-kv-ink/10 px-4 py-2.5 text-[13.5px] leading-5 sm:px-5">
          <Check className="size-4 shrink-0 text-kv-mut" aria-hidden />
          <p className="min-w-0 flex-1 break-words">
            <span className="font-medium">Marked as yours.</span>{" "}
            <span className="text-kv-mut">
              {marked.title} on {marked.host}. This one will not alert you again.
            </span>
          </p>
          <button ref={undo} type="button" onClick={mine.undo} disabled={busy !== null} className={`${panelAction} mr-0 text-kv-ink disabled:opacity-60`}>
            Undo
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The one thing to do first: what, why, and a button that does it. */
function StartHere({
  start,
  onStart,
  onFixes,
  onMine,
  busy,
}: {
  start: StartStep;
  onStart: (question: string) => void;
  onFixes: () => void;
  onMine: ((change: MarkedChange) => void) | null;
  busy: string | null;
}) {
  const { run, change } = start;
  return (
    <section aria-labelledby="start-here" className="ask-msg-in mt-9 flex flex-col gap-4 rounded-[22px] bg-kv-pale2 px-5 py-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-medium leading-5 text-kv-mut">Start here</p>
        <h2 id="start-here" className="break-words font-sans text-[17px] font-semibold leading-6">
          {start.title}
        </h2>
        <p className="mt-0.5 text-[13.5px] leading-5 text-kv-mut">{start.why}</p>
      </div>
      {change && onMine ? (
        <button
          type="button"
          onClick={() => onMine(change)}
          disabled={busy !== null}
          className="order-last -my-2 h-10 shrink-0 rounded-full px-3 text-[14px] font-medium text-kv-body underline-offset-4 transition-colors hover:text-kv-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-60 sm:order-none sm:my-0"
        >
          {busy === change.id ? "Saving" : "This was me"}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => (run.kind === "prompt" ? onStart(run.prompt) : onFixes())}
        className="group inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#FFD400] px-4 text-[14px] font-semibold text-[#151515] transition-transform active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
      >
        {start.action}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
      </button>
    </section>
  );
}

const STEPS = [
  { title: "Paste your website", text: "Your own, or a client's" },
  { title: "Kavo checks it live", text: "Pages, tags, links and sitemap" },
  { title: "Fix it from your plan", text: "One step at a time, with the code" },
];

/** How a first conversation goes, for someone new. */
function HowItGoes() {
  return (
    <ol className="ask-msg-in mt-10 grid gap-x-6 gap-y-4 sm:grid-cols-3" aria-label="How it works">
      {STEPS.map((s, i) => (
        <li key={s.title} className="flex items-start gap-3 sm:flex-col sm:gap-2 sm:border-t sm:border-kv-ink/12 sm:pt-3">
          <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-[#FFD400] text-[12.5px] font-semibold text-[#151515]">
            {i + 1}
          </span>
          <span>
            <span className="block text-[14.5px] font-medium leading-5">{s.title}</span>
            <span className="mt-0.5 block text-[13px] leading-5 text-kv-mut">{s.text}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function PlaybookRow({ label, description, onClick }: { label: string; description: string; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full flex-col gap-x-4 py-3 pl-3 pr-12 text-left transition-colors hover:bg-kv-ink/4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink sm:flex-row sm:items-baseline"
      >
        <span className="shrink-0 text-[14.5px] font-medium">{label}</span>
        <span className="min-w-0 text-[13.5px] text-kv-mut sm:truncate">{description}</span>
      </button>
    </li>
  );
}

/** The best searches to win next, or a way to find them. */
function CloseToTheTop({
  teaser,
  onKeywords,
  onPrompt,
}: {
  teaser: KeywordTeaser;
  onKeywords: (websiteId: string | null) => void;
  onPrompt: (prompt: string) => void;
}) {
  if (teaser.connect) {
    return (
      <Panel
        id="close-to-top"
        title="Google searches"
        action={
          <button type="button" onClick={() => onKeywords(null)} className={panelAction}>
            Connect
          </button>
        }
      >
        <p className="border-t border-kv-ink/8 px-4 py-3 text-[13px] leading-5 text-kv-mut sm:px-5">
          Connect Search Console to see which searches you are close to winning.
        </p>
      </Panel>
    );
  }
  return (
    <Panel
      id="close-to-top"
      title="Close to winning on Google"
      note={teaser.host ?? undefined}
      action={
        <button type="button" onClick={() => onKeywords(teaser.websiteId)} className={panelAction}>
          See all
        </button>
      }
    >
      <ul className="divide-y divide-kv-ink/8 border-t border-kv-ink/8">
        {teaser.picks.map((p) => (
          <li key={p.query}>
            <button
              type="button"
              onClick={() => onPrompt(improvePrompt({ ...p, kind: "close", clicks: 0, ctrPercent: 0, extraClicks: null, alsoRanking: [] }))}
              className={`${panelRow} group`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-medium leading-5">{p.query}</span>
                <span className="mt-0.5 block truncate text-[13px] leading-5 text-kv-mut">
                  Position {Math.round(p.position)} · {pagePath(p.page)}
                </span>
              </span>
              <RowAction>Improve it</RowAction>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const pill =
  "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-kv-ink/12 px-3.5 text-[13.5px] text-kv-body transition-colors hover:border-kv-ink/35 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink";

/** Kavo's highlighter: a yellow stroke drawn once behind a word. */
export function Swipe({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative inline-block whitespace-nowrap px-1.5 text-[#151515]">
      <span aria-hidden className="ask-swipe absolute inset-x-0 bottom-[2%] top-[10%] -rotate-1 rounded-[6px] bg-[#FFD400]" />
      <span className="relative">{children}</span>
    </span>
  );
}

const STATES: Record<SiteState, { label: string; dot: string }> = {
  down: { label: "Down", dot: "bg-[#D92D20] ask-live" },
  critical: { label: "Critical", dot: "bg-[#D92D20]" },
  attention: { label: "Needs a look", dot: "bg-[#F79009]" },
  waiting: { label: "First scan soon", dot: "bg-kv-ink/30" },
  ok: { label: "Healthy", dot: "bg-[#12B76A]" },
  paused: { label: "Paused", dot: "bg-kv-ink/20" },
};

export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / 1440)}d ago`;
}

/** The states below the list of sites that need a look, in this order. */
const QUIET: SiteState[] = ["ok", "waiting", "paused"];

/**
 * How the monitored sites are doing, each site once: those that need a look
 * as rows with their worst change, the rest named on one quiet line.
 */
function SitesNow({
  briefing,
  onSite,
  onPrompt,
  onSeo,
  onMine,
  busy,
  onAdd,
}: {
  briefing: Briefing;
  onSite: (site: string) => void;
  onPrompt: (prompt: string) => void;
  onSeo: (websiteId: string) => void;
  onMine: ((change: MarkedChange) => void) | null;
  busy: string | null;
  onAdd: () => void;
}) {
  const { needAttention, totalSites, sites } = briefing;
  const urgent = sites.filter((s) => !QUIET.includes(s.state));
  const quiet = QUIET.map((state) => ({ state, sites: sites.filter((s) => s.state === state) })).filter((g) => g.sites.length > 0);
  const hidden = totalSites - sites.length;
  return (
    <Panel
      id="sites-now"
      title="Your websites"
      note={needAttention > 0 ? `${needAttention} of ${totalSites} ${needAttention === 1 ? "needs" : "need"} a look` : "Nothing needs a look"}
      action={
        <button type="button" onClick={onAdd} className={panelAction}>
          <Plus className="size-3.5" aria-hidden /> Add website
        </button>
      }
    >
      {urgent.length > 0 ? (
        <ul className="divide-y divide-kv-ink/8 border-t border-kv-ink/8">
          {urgent.map((s) => (
            <li key={s.id}>
              <SiteRow site={s} onSite={onSite} onPrompt={onPrompt} onSeo={onSeo} onMine={onMine} busy={busy} />
            </li>
          ))}
        </ul>
      ) : null}
      {quiet.length > 0 || hidden > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-kv-ink/8 px-4 py-2.5 text-[13px] leading-5 sm:px-5">
          {quiet.map((g) => (
            <div key={g.state} className="flex min-w-0 flex-wrap items-center gap-x-2.5">
              <span className="inline-flex items-center gap-2 text-kv-mut">
                <span className={`size-2 shrink-0 rounded-full ${STATES[g.state].dot}`} aria-hidden />
                {STATES[g.state].label}
              </span>
              {g.sites.map((s) => (
                <span key={s.id} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSite(s.host)}
                    aria-label={`${s.host}: audit it`}
                    className="max-w-full truncate rounded py-1 text-kv-body underline-offset-4 hover:text-kv-ink hover:underline focus-visible:outline-2 focus-visible:outline-kv-ink"
                  >
                    {s.host}
                  </button>
                  <SeoScore site={s} onSeo={onSeo} />
                </span>
              ))}
            </div>
          ))}
          {hidden > 0 ? (
            <a href={mainUrl("/dashboard/websites")} className="ml-auto rounded py-1 text-kv-mut hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink">
              {hidden} more in the dashboard
            </a>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

/**
 * One site that needs a look. The whole row presses the main button, which is
 * stretched over it; the score and "This was me" sit above and press alone.
 */
function SiteRow({
  site: s,
  onSite,
  onPrompt,
  onSeo,
  onMine,
  busy,
}: {
  site: BriefingSite;
  onSite: (site: string) => void;
  onPrompt: (prompt: string) => void;
  onSeo: (websiteId: string) => void;
  onMine: ((change: MarkedChange) => void) | null;
  busy: string | null;
}) {
  const tone = s.state === "attention" ? "text-kv-amber" : "text-kv-red";
  const { top } = s;
  const detail = top ? top.title : s.state === "down" ? "Not answering right now" : "The last scan did not finish";
  const action = s.state === "down" ? "Check it" : top ? "Find the cause" : "Audit it";
  return (
    <div className="group relative flex flex-wrap items-center gap-x-4 px-4 py-3 transition-colors hover:bg-kv-ink/4 sm:flex-nowrap sm:gap-x-2 sm:px-5">
      <div className="min-w-0 flex-1 sm:pr-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`size-2 shrink-0 rounded-full ${STATES[s.state].dot}`} aria-hidden />
          <button
            type="button"
            aria-label={`${s.host}, ${STATES[s.state].label}. ${detail}. ${action}`}
            onClick={() =>
              s.state === "down"
                ? onPrompt(`MyKavo says ${s.host} is down. Check it now: is it reachable, what is wrong, and how do I get it back?`)
                : top
                  ? onPrompt(`MyKavo detected "${top.title}" on ${s.host} (change id: ${top.id}). Is it a problem, what caused it, and how do I fix it or undo it?`)
                  : onSite(s.host)
            }
            className="truncate text-left text-[14.5px] font-medium leading-5 outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-kv-ink"
          >
            {s.host}
          </button>
          <span className={`shrink-0 text-[12.5px] leading-5 ${tone}`}>{STATES[s.state].label}</span>
          <SeoScore site={s} onSeo={onSeo} />
        </div>
        <p className="mt-0.5 min-w-0 pl-4 text-[13px] leading-5 text-kv-mut sm:flex sm:gap-1.5">
          <span className="line-clamp-2 sm:line-clamp-1">{detail}</span>
          {top ? (
            <span className="block shrink-0 text-[12.5px] text-kv-faint">
              <span className="hidden sm:inline">· </span>
              {timeAgo(top.detectedAt)}
              {s.open > 1 ? ` · ${s.open - 1} more` : ""}
            </span>
          ) : null}
        </p>
      </div>
      <RowAction>{action}</RowAction>
      {top && s.state !== "down" && onMine ? (
        <div className="basis-full pl-4 pt-2 sm:basis-auto sm:p-0">
          <button
            type="button"
            onClick={() => onMine({ id: top.id, title: top.title, host: s.host })}
            disabled={busy !== null}
            aria-label={`This was me: ${top.title} on ${s.host}`}
            className="relative inline-flex h-8 items-center whitespace-nowrap rounded-full border border-kv-ink/12 px-3 text-[13px] text-kv-body transition-colors hover:border-kv-ink/40 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink disabled:opacity-60"
          >
            {busy === top.id ? "Saving" : "This was me"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The site's last audit score; pressing it opens the SEO Engineer on that site. */
function SeoScore({ site: s, onSeo }: { site: BriefingSite; onSeo: (websiteId: string) => void }) {
  if (s.seoScore === undefined) return null;
  return (
    <button
      type="button"
      onClick={() => onSeo(s.id)}
      aria-label={`${s.host}: SEO score ${s.seoScore} out of 100. Open the SEO Engineer`}
      className="relative inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-kv-ink/6 px-1.5 text-[12px] tabular-nums text-kv-mut transition-colors hover:bg-kv-ink/12 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
    >
      SEO <span className="font-semibold text-kv-ink">{s.seoScore}</span>
    </button>
  );
}

/** One titled box on the first screen. */
function Panel({ id, title, note, action, children }: { id: string; title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="ask-msg-in overflow-hidden rounded-2xl border border-kv-ink/10">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-col gap-x-2.5 sm:flex-row sm:items-baseline">
          <h2 id={id} className="shrink-0 font-sans text-[14.5px] font-semibold leading-5">
            {title}
          </h2>
          {note ? <p className="truncate text-[13px] leading-5 text-kv-mut">{note}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** What pressing the row does, drawn as a button; the whole row is the target. */
function RowAction({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-kv-body transition-colors group-hover:text-kv-ink sm:h-8 sm:rounded-full sm:border sm:border-kv-ink/12 sm:px-3 sm:group-hover:border-kv-ink/40">
      <span className="hidden sm:inline">{children}</span>
      <span className="sr-only sm:hidden">{children}</span>
      <ChevronRight className="size-4 text-kv-mut sm:hidden" aria-hidden />
    </span>
  );
}

const panelRow =
  "flex w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-kv-ink/4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink sm:px-5";
const panelAction =
  "-mr-2 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] text-kv-mut transition-colors hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink";

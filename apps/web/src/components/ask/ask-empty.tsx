"use client";

import { useState } from "react";
import { ListChecks, PenLine, ScanSearch, TrendingDown, TrendingUp, Users, Wrench, X, type LucideIcon } from "lucide-react";
import { KavoMark } from "@/components/ask/kavo-mark";
import { auditFixPrompt } from "@/lib/ask/audit-prompt";
import type { Briefing, BriefingSite, SiteState } from "@/lib/ask/briefing";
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
  onPrompt,
  onPlaybook,
  onSite,
  onFixes,
  onKeywords,
  signedIn,
}: {
  composer: React.ReactNode;
  briefing: Briefing | null;
  fixes: SiteFixes[];
  onPrompt: (prompt: string) => void;
  onPlaybook: (playbook: SlashCommand) => void;
  onSite: (site: string) => void;
  onFixes: () => void;
  onKeywords: (websiteId: string | null) => void;
  signedIn: boolean;
}) {
  const [group, setGroup] = useState<PlaybookGroup | null>(null);
  const openFixes = openFixCount(fixes);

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
                <PlaybookRow label="Fix my site audit" description="Work through your latest MyKavo audit" onClick={() => onPrompt(auditFixPrompt())} />
              ) : null}
              {SLASH_COMMANDS.filter((c) => c.group === group && !c.needsThread).map((c) => (
                <PlaybookRow key={c.id} label={c.label} description={c.description} onClick={() => onPlaybook(c)} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      {briefing && briefing.totalSites > 0 && !group ? <SitesNow briefing={briefing} onSite={onSite} onPrompt={onPrompt} /> : null}
      {briefing?.keywords && !group ? <CloseToTheTop teaser={briefing.keywords} onKeywords={onKeywords} onPrompt={onPrompt} /> : null}
    </div>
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
      <button
        type="button"
        onClick={() => onKeywords(null)}
        className="ask-msg-in group mt-8 flex w-full items-center gap-3 border-y border-kv-ink/8 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
      >
        <TrendingUp className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 text-[14px] leading-5">See which Google searches you are close to winning</span>
        <span className="shrink-0 text-[13px] text-kv-mut transition-colors group-hover:text-kv-ink">Connect</span>
      </button>
    );
  }
  return (
    <section aria-labelledby="close-to-top" className="ask-msg-in mt-8">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="close-to-top" className="min-w-0 truncate font-sans text-[13px] text-kv-mut">
          Searches {teaser.host} is close to winning
        </h2>
        <button
          type="button"
          onClick={() => onKeywords(teaser.websiteId)}
          className="shrink-0 rounded text-[13px] text-kv-mut hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink"
        >
          See all
        </button>
      </div>
      <ul className="mt-2 divide-y divide-kv-ink/8 border-y border-kv-ink/8">
        {teaser.picks.map((p) => (
          <li key={p.query}>
            <button
              type="button"
              onClick={() => onPrompt(improvePrompt({ ...p, kind: "close", clicks: 0, ctrPercent: 0, extraClicks: null, alsoRanking: [] }))}
              className="group flex w-full items-center gap-3 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
            >
              <span className="w-7 shrink-0 text-[15px] font-semibold tabular-nums" aria-label={`Position ${p.position}`}>
                {Math.round(p.position)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] leading-5">{p.query}</span>
                <span className="block truncate text-[12.5px] leading-5 text-kv-mut">{pagePath(p.page)}</span>
              </span>
              <span className="shrink-0 text-[13px] text-kv-mut transition-colors group-hover:text-kv-ink">Improve it</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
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

function siteLine(s: BriefingSite): string {
  if (s.open > 0) return `${s.open} open ${s.open === 1 ? "change" : "changes"}`;
  return STATES[s.state].label;
}

/** Which monitored sites need a look, from MyKavo's own records. */
function SitesNow({ briefing, onSite, onPrompt }: { briefing: Briefing; onSite: (site: string) => void; onPrompt: (prompt: string) => void }) {
  const { needAttention, totalSites, sites, items } = briefing;
  return (
    <section aria-labelledby="sites-now" className="ask-msg-in mt-12">
      <h2 id="sites-now" className="font-sans text-[13px] text-kv-mut">
        {needAttention > 0 ? `${needAttention} of your ${totalSites} sites could use a look` : totalSites === 1 ? "Your site is quiet" : `All ${totalSites} of your sites are quiet`}
      </h2>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
        {sites.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onSite(s.host)}
              title={siteLine(s)}
              aria-label={`${s.host}: ${siteLine(s)}. Audit it`}
              className="inline-flex items-center gap-2 rounded-md py-1 text-[14px] text-kv-body transition-colors hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
            >
              <span className={`size-1.5 shrink-0 rounded-full ${STATES[s.state].dot}`} aria-hidden />
              {s.host}
            </button>
          </li>
        ))}
      </ul>
      {items.length > 0 ? (
        <ul className="mt-4 divide-y divide-kv-ink/8 border-y border-kv-ink/8" aria-label="Latest changes">
          {items.slice(0, 3).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() =>
                  onPrompt(`MyKavo detected "${c.title}" on ${c.host} (change id: ${c.id}). Is it a problem, what caused it, and how do I fix it or undo it?`)
                }
                className="group flex w-full items-center gap-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] leading-5">{c.title}</span>
                  <span className="block truncate text-[12.5px] leading-5 text-kv-mut">
                    <span className={c.severity === "CRITICAL" ? "text-kv-red" : c.severity === "HIGH" ? "text-kv-amber" : ""}>
                      {c.severity.charAt(0) + c.severity.slice(1).toLowerCase()}
                    </span>{" "}
                    · {c.host} · {timeAgo(c.detectedAt)}
                  </span>
                </span>
                <span className="shrink-0 text-[13px] text-kv-mut transition-colors group-hover:text-kv-ink">Find the cause</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

"use client";

import { useState, useSyncExternalStore } from "react";
import { ArrowRight, ClipboardCheck, Globe, ListChecks, Plug, RotateCcw, Zap } from "lucide-react";
import { BRANDS, BrandTile } from "@/components/ask/brand-logos";
import { ProgressRing } from "@/components/ask/fix-board";
import { KavoMark } from "@/components/ask/kavo-mark";
import { BetaPill } from "@/components/ask/ask-sidebar";
import { auditFixPrompt } from "@/lib/ask/audit-prompt";
import type { Briefing, BriefingItem, BriefingSite, SiteState } from "@/lib/ask/briefing";
import { openFixCount, type SiteFixes } from "@/lib/ask/ui-fixboard";
import { PLAYBOOK_GROUPS, SLASH_COMMANDS, type PlaybookGroup, type SlashCommand } from "@/lib/ask/ui-commands";

/**
 * The first screen of Ask Kavo. For someone with monitored sites it is a
 * control room: how each site is doing right now, what changed, and the
 * fixes still open. For everyone it is one composer and a set of playbooks.
 */

const noSubscribe = () => () => {};

function greetingFor(hour: number): string {
  if (hour < 5) return "Working late?";
  if (hour < 12) return "Good morning.";
  if (hour < 18) return "Good afternoon.";
  return "Good evening.";
}

export function EmptyState({
  composer,
  recentSites,
  briefing,
  fixes,
  onPrompt,
  onPlaybook,
  onSite,
  onClearSites,
  onConnections,
  onFixes,
  signedIn,
}: {
  composer: React.ReactNode;
  recentSites: string[];
  briefing: Briefing | null;
  fixes: SiteFixes[];
  onPrompt: (prompt: string) => void;
  onPlaybook: (playbook: SlashCommand) => void;
  onSite: (site: string) => void;
  onClearSites: () => void;
  onConnections: () => void;
  onFixes: () => void;
  signedIn: boolean;
}) {
  const greeting = useSyncExternalStore(
    noSubscribe,
    () => greetingFor(new Date().getHours()),
    () => "Welcome back.",
  );
  const hasSites = Boolean(briefing && briefing.totalSites > 0);
  const openFixes = openFixCount(fixes);

  return (
    <div className="ask-grid min-h-full">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-8 sm:px-5 sm:py-12">
        <div className="flex flex-col items-center text-center">
          <span className="ask-spark relative mb-5 inline-flex">
            <KavoMark size={56} />
          </span>
          {signedIn ? (
            <h1 className="text-[30px] font-semibold leading-[1.12] tracking-tight sm:text-[42px]">
              {greeting}
              <br />
              <Highlight>What are we fixing?</Highlight>
            </h1>
          ) : (
            <>
              <h1 className="text-[30px] font-semibold leading-[1.1] tracking-tight sm:text-[46px]">
                What can Kavo fix on
                <br />
                <Highlight>your website today?</Highlight>
              </h1>
              <p className="mt-4 max-w-xl text-[15px] leading-7 text-kv-mut sm:text-[15.5px]">
                Paste your site. Kavo audits it live, shows you exactly what&apos;s broken with the evidence, and writes the fix.
                Then ask it anything.
              </p>
            </>
          )}
        </div>

        {composer}

        {recentSites.length > 0 ? (
          <div className="ask-chips mt-3 flex items-center gap-1.5 overflow-x-auto pb-1" data-lenis-prevent>
            <h2 className="shrink-0 text-[12px] text-kv-mut">Audit again:</h2>
            {recentSites.slice(0, 6).map((site) => (
              <button
                key={site}
                type="button"
                onClick={() => onSite(site)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-kv-ink/15 bg-kv-card px-3 py-1 text-[12.5px] font-medium transition hover:border-kv-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
                aria-label={`Audit ${site} again`}
              >
                <RotateCcw className="size-3 text-kv-mut" aria-hidden /> {site}
              </button>
            ))}
            <button type="button" onClick={onClearSites} className="shrink-0 px-1 text-[12px] text-kv-mut underline-offset-2 hover:text-kv-ink hover:underline">
              Clear
            </button>
          </div>
        ) : null}

        {hasSites && briefing ? <SitesNow briefing={briefing} onSite={onSite} onPrompt={onPrompt} /> : null}

        <Playbooks onPick={onPlaybook} />

        <div className={`mt-4 grid gap-3 ${openFixes > 0 ? "sm:grid-cols-2" : ""}`}>
          {openFixes > 0 ? (
            <button type="button" onClick={onFixes} className={tileClass}>
              <ProgressRing done={fixes.reduce((n, s) => n + s.done, 0)} total={fixes.reduce((n, s) => n + s.items.length, 0)} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold leading-5">
                  {openFixes} {openFixes === 1 ? "fix" : "fixes"} still open
                </span>
                <span className="block text-[12.5px] leading-4 text-kv-mut">Pick up your fix board where you left off</span>
              </span>
              <ListChecks className="size-4 shrink-0 text-kv-mut" aria-hidden />
            </button>
          ) : null}
          <button type="button" onClick={() => onPrompt(auditFixPrompt())} className={tileClass}>
            <span className="inline-flex size-[34px] shrink-0 items-center justify-center rounded-lg bg-[#FFD400] text-[#151515]">
              <ClipboardCheck className="size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold leading-5">Fix my audit issues</span>
              <span className="block text-[12.5px] leading-4 text-kv-mut">Works through your latest Site Audit, worst first</span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-kv-mut" aria-hidden />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl border border-kv-ink/12 bg-kv-card/70 px-4 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Plug className="size-3.5 shrink-0" aria-hidden /> Works with your stack <BetaPill />
          </p>
          <ul className="flex flex-1 flex-wrap items-center gap-1.5" aria-label="Services Kavo connects to">
            {Object.entries(BRANDS).map(([id, b]) => (
              <li key={id} title={b.name}>
                <BrandTile provider={id} size={24} />
                <span className="sr-only">{b.name}</span>
              </li>
            ))}
          </ul>
          {signedIn ? (
            <button
              type="button"
              onClick={onConnections}
              data-tour="connections-inline"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold underline decoration-[#FFD400] decoration-2 underline-offset-4 hover:decoration-kv-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
            >
              Connect <ArrowRight className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[12.5px] text-kv-mut">
          <Globe className="size-3.5 shrink-0" aria-hidden /> Kavo checks public pages only and never logs in to your site.
        </p>
      </div>
    </div>
  );
}

const tileClass =
  "flex w-full items-center gap-3 rounded-xl border border-kv-ink bg-kv-card px-3.5 py-3 text-left shadow-[2px_2px_0_var(--kv-shadow)] transition hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink motion-reduce:hover:translate-y-0";

function Highlight({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative inline-block px-1.5 text-[#151515]">
      <span aria-hidden className="absolute inset-x-0 bottom-[-5%] top-[12%] -rotate-1 rounded-md bg-[#FFD400]" />
      <span className="relative">{children}</span>
    </span>
  );
}

/** Playbooks: tabs for what you came to do, a few cards for each. */
function Playbooks({ onPick }: { onPick: (playbook: SlashCommand) => void }) {
  const [group, setGroup] = useState<PlaybookGroup>("audit");
  const items = SLASH_COMMANDS.filter((c) => c.group === group && !c.needsThread);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const at = PLAYBOOK_GROUPS.findIndex((g) => g.id === group);
    const next = PLAYBOOK_GROUPS[(at + (e.key === "ArrowRight" ? 1 : PLAYBOOK_GROUPS.length - 1)) % PLAYBOOK_GROUPS.length];
    setGroup(next.id);
    document.getElementById(`playbook-tab-${next.id}`)?.focus();
  }

  return (
    <section className="mt-7" aria-labelledby="playbooks-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="playbooks-title" className="flex items-center gap-1.5 text-[14px] font-semibold">
          <Zap className="size-4" aria-hidden /> Playbooks
        </h2>
        <div role="tablist" aria-labelledby="playbooks-title" onKeyDown={onKeyDown} className="ask-chips -mx-1 flex max-w-full gap-0.5 overflow-x-auto px-1">
          {PLAYBOOK_GROUPS.map((g) => (
            <button
              key={g.id}
              id={`playbook-tab-${g.id}`}
              type="button"
              role="tab"
              aria-selected={g.id === group}
              aria-controls="playbook-panel"
              tabIndex={g.id === group ? 0 : -1}
              onClick={() => setGroup(g.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink ${
                g.id === group ? "bg-kv-solid text-[#FFD400]" : "text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <ul id="playbook-panel" role="tabpanel" aria-labelledby={`playbook-tab-${group}`} className="grid gap-2 sm:grid-cols-2">
        {items.map((c, i) => (
          <li key={c.id} className="ask-step" style={{ animationDelay: `${i * 35}ms` }}>
            <button
              type="button"
              onClick={() => onPick(c)}
              className="group flex h-full w-full items-center gap-3 rounded-xl border border-kv-ink/12 bg-kv-card px-3.5 py-3 text-left transition hover:border-kv-ink hover:shadow-[2px_2px_0_var(--kv-shadow)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold leading-5">{c.label}</span>
                <span className="block text-[12.5px] leading-[18px] text-kv-mut">{c.description}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-kv-faint transition-transform group-hover:translate-x-0.5 group-hover:text-kv-ink motion-reduce:transition-none" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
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

const SEVERITY: Partial<Record<BriefingItem["severity"], string>> = {
  CRITICAL: "bg-kv-red-bg text-kv-red",
  HIGH: "bg-kv-amber-bg text-kv-amber",
  MEDIUM: "bg-kv-pale text-kv-ink",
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

/** Live status of the person's monitored sites, from MyKavo's own records. */
function SitesNow({ briefing, onSite, onPrompt }: { briefing: Briefing; onSite: (site: string) => void; onPrompt: (prompt: string) => void }) {
  const { needAttention, totalSites, sites, items } = briefing;
  return (
    <section aria-labelledby="sites-now" className="ask-msg-in mt-6 overflow-hidden rounded-2xl border border-kv-ink bg-kv-card shadow-[3px_3px_0_var(--kv-shadow)]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-kv-ink/10 px-4 py-2.5">
        <h2 id="sites-now" className="text-[14px] font-semibold">
          Your sites right now
        </h2>
        <p className="ml-auto text-[12.5px] text-kv-mut">
          {needAttention > 0 ? `${needAttention} of ${totalSites} could use a look` : totalSites === 1 ? "All quiet" : `All ${totalSites} quiet`}
        </p>
      </div>
      <ul className="grid gap-px bg-kv-ink/8 sm:grid-cols-2">
        {sites.map((s) => (
          <li key={s.id} className="bg-kv-card">
            <button
              type="button"
              onClick={() => onSite(s.host)}
              className="group flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition hover:bg-kv-pale2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
              aria-label={`${s.host}: ${siteLine(s)}. Audit it`}
            >
              <span className={`size-2 shrink-0 rounded-full ${STATES[s.state].dot}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium leading-5">{s.host}</span>
                <span className="block text-[12px] leading-4 text-kv-mut">
                  {siteLine(s)}
                  {s.lastScanAt ? <span suppressHydrationWarning> · checked {timeAgo(s.lastScanAt)}</span> : null}
                </span>
              </span>
              <span className="shrink-0 text-[12px] font-semibold text-kv-mut group-hover:text-kv-ink">Audit</span>
            </button>
          </li>
        ))}
        {sites.length % 2 === 1 ? <li aria-hidden className="hidden bg-kv-card sm:block" /> : null}
      </ul>
      {items.length > 0 ? (
        <ul className="divide-y divide-kv-ink/8 border-t border-kv-ink/10" aria-label="Latest changes">
          {items.map((c) => (
            <li key={c.id} className="flex items-center gap-2.5 px-4 py-2.5">
              <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold capitalize ${SEVERITY[c.severity] ?? "bg-kv-side text-kv-body"}`}>
                {c.severity.toLowerCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] leading-5">{c.title}</span>
                <span className="block truncate text-[12px] leading-4 text-kv-mut">
                  {c.host} · {timeAgo(c.detectedAt)}
                </span>
              </span>
              <button
                type="button"
                onClick={() =>
                  onPrompt(`MyKavo detected "${c.title}" on ${c.host} (change id: ${c.id}). Is it a problem, what caused it, and how do I fix it or undo it?`)
                }
                className="shrink-0 rounded-lg border border-kv-ink/20 px-2.5 py-1.5 text-[12.5px] font-semibold transition hover:border-kv-ink hover:bg-kv-pale focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
              >
                Find the cause
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

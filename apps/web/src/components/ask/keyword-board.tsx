"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Loader2, PenLine, TrendingUp, X } from "lucide-react";
import { KavoPal } from "@/components/mascot/kavo-pal";
import { mainUrl } from "@/lib/ask/host";
import { improvePrompt, pagePath, postPrompt, type KeywordKind, type KeywordPick } from "@/lib/ask/ui-keywords";
import type { KeywordBoardData, KeywordSite } from "@/lib/ask/keyword-data";

/**
 * Keywords: the Google searches a site already shows up for, sorted by what
 * is worth doing about them. Open one to see where it stands on the climb to
 * number one, and hand it to Kavo with a click. Connecting Search Console
 * happens here too, and comes straight back here.
 */

const TABS: { kind: KeywordKind; label: string; explain: string; none: string }[] = [
  {
    kind: "close",
    label: "Close to the top",
    explain: "You already rank 8 to 20 for these. A stronger page can climb.",
    none: "No searches are sitting just below the top right now.",
  },
  {
    kind: "unclicked",
    label: "Seen, not clicked",
    explain: "You rank high but few people click. The title and description need work.",
    none: "Your high rankings get the clicks they should.",
  },
  {
    kind: "slipping",
    label: "Slipping",
    explain: "These lost clicks or places against the 28 days before.",
    none: "Nothing is losing ground. Good.",
  },
];

/** Google needs a moment to hand over the first numbers. */
const POLL_MS = 6_000;
const POLL_LIMIT = 50;

const primary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-kv-solid px-3.5 py-2 text-[13px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-40";
const quiet =
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-kv-mut hover:bg-kv-ink/6 hover:text-kv-ink focus-visible:outline-2 focus-visible:outline-kv-ink disabled:opacity-40";

export function KeywordBoard({
  websiteId,
  problem,
  busy,
  onAsk,
  onClose,
}: {
  /** The site to open on; the first with data otherwise. */
  websiteId: string | null;
  /** Connecting just failed: say so. */
  problem: boolean;
  busy: boolean;
  /** Starts a fresh conversation with this question. */
  onAsk: (question: string) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [wanted, setWanted] = useState(websiteId);
  const [data, setData] = useState<KeywordBoardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<KeywordKind | null>(null);
  const asked = useRef(0);

  const load = useCallback(async (id: string | null) => {
    const turn = ++asked.current;
    try {
      const res = await fetch(`/api/ask/keywords${id ? `?website=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const next = (await res.json()) as KeywordBoardData;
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

  const syncing = data?.site?.state === "syncing";
  useEffect(() => {
    if (!syncing) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > POLL_LIMIT) window.clearInterval(timer);
      else void load(wanted);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [syncing, load, wanted]);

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

  const site = data?.site ?? null;
  // Until they pick one: the first list with something in it.
  const active = tab ?? TABS.find((t) => (data?.groups[t.kind].length ?? 0) > 0)?.kind ?? "close";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyword-board-title"
        className="ask-drawer flex h-full w-full max-w-[540px] flex-col border-l border-kv-ink bg-kv-bg text-kv-ink"
      >
        <header className="flex items-center gap-3 px-5 pb-3 pt-4">
          <TrendingUp className="size-5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 id="keyword-board-title" className="text-[17px] font-semibold leading-6">
              Keywords
            </h2>
            {data && data.sites.length > 1 && site ? (
              <SitePicker
                sites={data.sites}
                value={site.id}
                onChange={(id) => {
                  setTab(null);
                  setData({ ...data, site: data.sites.find((s) => s.id === id) ?? site, groups: { close: [], unclicked: [], slipping: [] } });
                  setWanted(id);
                }}
              />
            ) : (
              <p className="truncate text-[12.5px] leading-4 text-kv-mut">{site?.host ?? "What you already rank for"}</p>
            )}
          </div>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 hover:bg-kv-ink/6 focus-visible:outline-2 focus-visible:outline-kv-ink"
            aria-label="Close keywords"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        {site?.state === "ready" && data ? (
          <div role="group" aria-label="Which searches" className="flex shrink-0 gap-1 overflow-x-auto px-4 shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--kv-ink)_10%,transparent)]" data-lenis-prevent>
            {TABS.map((t) => {
              const on = t.kind === active;
              const n = data.groups[t.kind].length + data.hidden[t.kind];
              return (
                <button
                  key={t.kind}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTab(t.kind)}
                  className={`shrink-0 border-b-2 px-2 pb-2.5 pt-1.5 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink ${on ? "border-[#FFD400] font-semibold text-kv-ink" : "border-transparent text-kv-mut hover:text-kv-ink"}`}
                >
                  {t.label} <span className="tabular-nums text-kv-mut">{n}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-lenis-prevent>
          {problem && site?.state !== "ready" ? (
            <p role="alert" className="mx-5 mt-2 rounded-lg bg-kv-red-bg px-3 py-2 text-[13px] leading-5 text-kv-red">
              Google didn&apos;t finish connecting. Try again, and leave the Search Console box ticked on Google&apos;s page.
            </p>
          ) : null}
          {failed ? (
            <Note>
              <p>Your keywords didn&apos;t load.</p>
              <button type="button" className={`${primary} mt-3`} onClick={() => void load(wanted)}>
                Try again
              </button>
            </Note>
          ) : !data ? (
            <Note>
              <Loader2 className="mx-auto size-5 animate-spin motion-reduce:animate-none" aria-hidden />
              <p className="mt-2" role="status">
                Reading your Google searches
              </p>
            </Note>
          ) : !site ? (
            <Note>
              <p className="font-semibold text-kv-ink">Add your website first.</p>
              <p>Keywords come from the websites you monitor with MyKavo.</p>
              <a href={mainUrl("/dashboard/websites/new")} className={`${primary} mt-4`}>
                Add a website
              </a>
            </Note>
          ) : site.state === "ready" ? (
            <SearchList
              key={`${site.id}-${active}`}
              kind={active}
              data={data}
              site={site}
              busy={busy}
              onAsk={onAsk}
            />
          ) : site.state === "syncing" ? (
            <Note>
              <Climber />
              <p className="mt-4 font-semibold text-kv-ink" role="status">
                Connected. Reading your searches from Google.
              </p>
              <p>This usually takes a minute or two. The list opens here by itself.</p>
            </Note>
          ) : site.state === "property" ? (
            <PickProperty site={site} canConnect={data.canConnect} onDone={() => void load(site.id)} />
          ) : (
            <Connect site={site} canConnect={data.canConnect} />
          )}
        </div>

        {site?.state === "ready" ? (
          <p className="border-t border-kv-ink/10 px-5 py-3 text-[12px] leading-4 text-kv-mut">
            From Google Search Console, last 28 days. Extra clicks are estimates. Handing one to Kavo uses one question.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SitePicker({ sites, value, onChange }: { sites: KeywordSite[]; value: string; onChange: (id: string) => void }) {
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
            {s.state === "connect" ? " (not connected)" : ""}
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

/** Kavo on its way up: the picture for an empty or waiting board. */
function Climber() {
  return (
    <div aria-hidden className="mx-auto mt-10 flex w-[190px] items-end justify-center">
      {[10, 20, 30].map((h) => (
        <span key={h} style={{ height: h }} className="w-12 border-t-[3px] border-kv-ink bg-kv-ink/8" />
      ))}
      <span className="relative w-14 border-t-[3px] border-[#FFD400] bg-[#FFD400]/20" style={{ height: 42 }}>
        <KavoPal scale={2.5} outlined className="absolute bottom-full left-1/2 -translate-x-1/2" />
      </span>
    </div>
  );
}

function Connect({ site, canConnect }: { site: KeywordSite; canConnect: boolean }) {
  const again = site.state === "reconnect";
  return (
    <div className="px-7 py-10 text-center">
      <Climber />
      <h3 className="mt-6 text-balance text-[21px] font-semibold leading-7 tracking-tight">
        {again ? "Google ended the connection" : `See what ${site.host} could rank for`}
      </h3>
      <p className="mx-auto mt-2 max-w-[380px] text-[14px] leading-6 text-kv-mut">
        {again
          ? "It happens after a password change or when access is removed. Reconnect to keep your keywords up to date."
          : "Connect Google Search Console. Kavo finds the searches you are close to winning and tells you what to change on each page."}
      </p>
      {canConnect ? (
        <>
          <a href={mainUrl(`/api/gsc/connect?website=${encodeURIComponent(site.id)}&from=ask`)} className={`${primary} mt-5 px-5 py-2.5 text-[14px]`}>
            {again ? "Reconnect Search Console" : "Connect Search Console"}
            <ArrowRight className="size-4" aria-hidden />
          </a>
          <p className="mt-3 text-[12.5px] text-kv-mut">Read-only. You come straight back here.</p>
        </>
      ) : (
        <p className="mx-auto mt-5 max-w-[340px] rounded-lg bg-kv-ink/5 px-4 py-3 text-[13px] leading-5">
          An owner or admin of this workspace can connect it.
        </p>
      )}
    </div>
  );
}

/** Google is connected, but no property is clearly this site: they choose. */
function PickProperty({ site, canConnect, onDone }: { site: KeywordSite; canConnect: boolean; onDone: () => void }) {
  const [list, setList] = useState<{ siteUrl: string }[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/gsc/properties?website=${encodeURIComponent(site.id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ properties?: { siteUrl: string }[] }>) : Promise.reject(new Error())))
      .then((d) => alive && setList(d.properties ?? []))
      .catch(() => alive && setError("Your Search Console properties didn't load. Close this and try again."));
    return () => {
      alive = false;
    };
  }, [site.id]);

  async function choose(property: string) {
    setSaving(property);
    setError(null);
    try {
      const res = await fetch("/api/gsc/property", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ websiteId: site.id, property }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error);
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "That didn't save. Please try again.");
      setSaving(null);
    }
  }

  return (
    <div className="px-5 py-5">
      <h3 className="text-[16px] font-semibold leading-6">Which one is {site.host}?</h3>
      <p className="mt-0.5 text-[13.5px] leading-5 text-kv-mut">These are the properties in your Search Console.</p>
      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-kv-red-bg px-3 py-2 text-[13px] leading-5 text-kv-red">
          {error}
        </p>
      ) : null}
      {list === null && !error ? (
        <p className="mt-5 inline-flex items-center gap-2 text-[13.5px] text-kv-mut" role="status">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> Loading
        </p>
      ) : null}
      {list?.length === 0 ? (
        <div className="mt-4 text-[13.5px] leading-6 text-kv-mut">
          <p>This Google account has no websites in Search Console. Connect with the account that owns {site.host}.</p>
          {canConnect ? (
            <a href={mainUrl(`/api/gsc/connect?website=${encodeURIComponent(site.id)}&from=ask`)} className={`${primary} mt-3`}>
              Use another account
            </a>
          ) : null}
        </div>
      ) : null}
      {list && list.length > 0 ? (
        <ul className="mt-4 divide-y divide-kv-ink/8 border-y border-kv-ink/8">
          {list.map((p) => (
            <li key={p.siteUrl}>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => void choose(p.siteUrl)}
                className="flex w-full items-center justify-between gap-3 px-2 py-3 text-left text-[14px] hover:bg-kv-ink/4 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink disabled:opacity-50"
              >
                <span className="min-w-0 truncate">{p.siteUrl.replace(/^sc-domain:/, "")}</span>
                {saving === p.siteUrl ? (
                  <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
                ) : (
                  <span className="shrink-0 text-[12.5px] text-kv-mut">{p.siteUrl.startsWith("sc-domain:") ? "Whole domain" : "Web address"}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SearchList({
  kind,
  data,
  site,
  busy,
  onAsk,
}: {
  kind: KeywordKind;
  data: KeywordBoardData;
  site: KeywordSite;
  busy: boolean;
  onAsk: (question: string) => void;
}) {
  const tab = TABS.find((t) => t.kind === kind)!;
  const picks = data.groups[kind];
  const [open, setOpen] = useState<string | null>(picks[0]?.query ?? null);
  const nothing = TABS.every((t) => data.groups[t.kind].length === 0);

  if (picks.length === 0) {
    return (
      <Note>
        <p className="font-semibold text-kv-ink">{nothing ? "Not enough searches yet." : tab.none}</p>
        {nothing ? <p>Google hasn&apos;t shown {site.host} often enough to rank its searches. A post on a topic your customers search for is a good start.</p> : null}
        {nothing ? (
          <button
            type="button"
            disabled={busy}
            className={`${primary} mt-4`}
            onClick={() => onAsk(`Suggest one blog post that would bring ${site.host} its first Google visitors, then plan it for me to approve.`)}
          >
            <PenLine className="size-3.5" aria-hidden /> Plan a post with Kavo
          </button>
        ) : null}
      </Note>
    );
  }

  return (
    <>
      <p className="px-5 pb-2 pt-4 text-[13.5px] leading-5 text-kv-mut">{tab.explain}</p>
      <ul className="divide-y divide-kv-ink/8 border-y border-kv-ink/8">
        {picks.map((p) => (
          <SearchRow
            key={p.query}
            pick={p}
            host={site.host}
            open={open === p.query}
            busy={busy}
            onToggle={() => setOpen(open === p.query ? null : p.query)}
            onAsk={onAsk}
          />
        ))}
      </ul>
      {data.hidden[kind] > 0 ? (
        <p className="px-5 py-4 text-[13px] leading-5 text-kv-mut">
          {data.hidden[kind]} more {data.hidden[kind] === 1 ? "search" : "searches"} on a paid plan.{" "}
          <a href={mainUrl("/pricing")} className="font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2">
            See plans
          </a>
        </p>
      ) : null}
    </>
  );
}

const count = (n: number) => n.toLocaleString("en-US");

function headline(p: KeywordPick): string {
  if (p.kind === "slipping") {
    const lost = (p.before?.clicks ?? 0) - p.clicks;
    return lost > 0 ? `${count(lost)} fewer clicks` : `Down from ${p.before?.position ?? p.position}`;
  }
  return `About ${count(p.extraClicks ?? 0)} more ${p.extraClicks === 1 ? "click" : "clicks"}`;
}

function SearchRow({
  pick: p,
  host,
  open,
  busy,
  onToggle,
  onAsk,
}: {
  pick: KeywordPick;
  host: string;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAsk: (question: string) => void;
}) {
  return (
    <li className={open ? "bg-kv-card" : ""}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-kv-ink/3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-kv-ink"
      >
        <span className="w-9 shrink-0 text-[17px] font-semibold tabular-nums leading-5" aria-label={`Average position ${p.position}`}>
          {Math.round(p.position)}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block text-[14.5px] font-medium leading-5 ${open ? "break-words" : "truncate"}`}>{p.query}</span>
          <span className="block truncate text-[12.5px] leading-5 text-kv-mut">{pagePath(p.page)}</span>
        </span>
        <span className={`shrink-0 text-[12.5px] ${p.kind === "slipping" ? "text-kv-red" : "text-kv-mut"}`}>{headline(p)}</span>
        <ChevronDown className={`size-4 shrink-0 text-kv-faint transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div className="px-5 pb-4">
          <Climb pick={p} />
          <p className="mt-3 text-[13px] leading-5 text-kv-body">
            Seen {count(p.impressions)} times, clicked {count(p.clicks)} ({p.ctrPercent}%).
            {p.before ? ` Before that: ${count(p.before.clicks)} clicks at position ${p.before.position}.` : ""}
            {p.alsoRanking.length > 0 ? ` ${pagePath(p.alsoRanking[0]!)} shows up for it too, so the two compete.` : ""}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button type="button" disabled={busy} onClick={() => onAsk(improvePrompt(p))} className={primary}>
              {p.kind === "unclicked" ? "Write a better title" : p.kind === "slipping" ? "Find out why" : "Improve this page"}
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
            {p.kind === "close" ? (
              <button type="button" disabled={busy} onClick={() => onAsk(postPrompt(p, host))} className={quiet}>
                <PenLine className="size-3.5" aria-hidden /> Write a post to support it
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Position 20 on the left, number one on the right; page one is the highlighted half. */
function Climb({ pick: p }: { pick: KeywordPick }) {
  const at = (position: number) => `${((20 - Math.min(20, Math.max(1, position))) / 19) * 100}%`;
  return (
    <div aria-hidden className="relative mx-3 mt-1 h-[58px]">
      <span className="absolute inset-x-0 bottom-4 h-1.5 rounded-full bg-kv-ink/10" />
      <span className="absolute bottom-4 right-0 h-1.5 rounded-r-full bg-[#FFD400]" style={{ left: at(10.5) }} />
      <span className="absolute bottom-0 -translate-x-1/2 text-[11px] leading-3 text-kv-mut" style={{ left: at(10.5) }}>
        Page 1
      </span>
      <span className="absolute bottom-0 right-[-10px] text-[11px] font-semibold leading-3">No. 1</span>
      {p.before ? (
        <span className="absolute bottom-[13px] size-3 -translate-x-1/2 rounded-full border-2 border-kv-ink/40 bg-kv-card" style={{ left: at(p.before.position) }} />
      ) : null}
      <span className="absolute bottom-[21px] -translate-x-1/2" style={{ left: at(p.position) }}>
        <KavoPal scale={2} outlined />
      </span>
    </div>
  );
}

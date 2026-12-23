"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, ExternalLink, Eye, Loader2, Lock, Plug, RotateCcw, Search, ShieldCheck, X, Zap } from "lucide-react";
import { BrandTile } from "@/components/ask/brand-logos";
import { KavoLoader } from "@/components/ask/kavo-loader";
import type { AskSite } from "@/components/ask/site-picker";
import { mainUrl } from "@/lib/ask/host";
import { abilityOf, connectedSummary, filterConnections } from "@/lib/ask/ui-connections";

/**
 * Connections (Beta): what is connected comes first, then what else can be,
 * each a single row that unfolds into what Kavo can do with it and how to
 * connect it. Secrets go to the server once, are checked with the service and
 * stored encrypted; they are never shown again. Google Search Console is
 * signed in to with Google instead, one website at a time.
 *
 * A modal: focus stays inside, Esc closes, and the list scrolls on its own
 * (data-lenis-prevent keeps the site's smooth scrolling out of it).
 */

type FieldName = "site" | "user" | "team" | "token";

interface ConnectField {
  name: FieldName;
  label: string;
  placeholder: string;
  secret: boolean;
  required: boolean;
}

interface ProviderRow {
  provider: string;
  name: string;
  help: { url: string; linkLabel?: string; steps: string[] };
  fields?: ConnectField[];
  connection: { accountLabel: string | null; connectedAt: string } | null;
}

interface Group {
  title: string;
  providers: string[];
}

const DEFAULT_FIELDS: ConnectField[] = [
  { name: "token", label: "Access token", placeholder: "Paste access token", secret: true, required: true },
];

type Values = Partial<Record<FieldName, string>>;

/** Google Search Console among the services: no token, connected per website. */
const SEARCH_CONSOLE = "search-console";

function isSearchReady(site: AskSite): boolean {
  return site.search === "ready" || site.search === "syncing";
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function isComplete(fields: ConnectField[], values: Values): boolean {
  return fields.every((f) => {
    const v = (values[f.name] ?? "").trim();
    if (f.name === "token") return v.length >= 10;
    return !f.required || v.length > 0;
  });
}

function connectedOn(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ConnectionsPanel({
  open: openFirst = null,
  site = null,
  onProperty,
  onClose,
}: {
  /** A service to show unfolded. */
  open?: string | null;
  /** The website in use, listed first under Search Console. */
  site?: string | null;
  /** Choose which Search Console property a website uses. */
  onProperty: (websiteId: string) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<ProviderRow[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [failed, setFailed] = useState(false);
  const [google, setGoogle] = useState<{ sites: AskSite[]; canConnect: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(openFirst);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [justConnected, setJustConnected] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [res, sites] = await Promise.all([
        fetch("/api/ask/connections", { cache: "no-store" }),
        fetch("/api/ask/sites", { cache: "no-store" }).catch(() => null),
      ]);
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const data = (await res.json()) as { providers: ProviderRow[]; groups?: Group[]; canManage: boolean };
      const search = sites?.ok ? ((await sites.json()) as { sites: AskSite[]; searchConsole: boolean; canConnect: boolean }) : null;
      const on = search?.sites.filter(isSearchReady) ?? [];
      const row: ProviderRow[] = search?.searchConsole
        ? [
            {
              provider: SEARCH_CONSOLE,
              name: "Google Search Console",
              help: { url: "", steps: [] },
              connection: on.length > 0 ? { accountLabel: null, connectedAt: "" } : null,
            },
          ]
        : [];
      setGoogle(search);
      setRows([...row, ...data.providers]);
      setGroups(data.groups ? [{ title: "Google", providers: [SEARCH_CONSOLE] }, ...data.groups] : null);
      setCanManage(data.canManage);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  // Focus in, trapped, Esc closes; focus goes back where it was on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialog.current) return;
      const items = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === dialog.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, [onClose]);

  // An opened form: bring it into view inside the list (never scrolling the dialog itself) and focus its first field.
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const box = list.current;
      const form = box?.querySelector<HTMLElement>(`#conn-${open}-form`);
      if (!box || !form) return;
      const b = box.getBoundingClientRect();
      const f = form.getBoundingClientRect();
      if (f.bottom > b.bottom) box.scrollTop += Math.min(f.bottom - b.bottom + 16, f.top - b.top - 12);
      form.querySelector<HTMLInputElement>("[data-first-field]")?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  async function connect(row: ProviderRow, fields: ConnectField[]) {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, string> = { provider: row.provider };
      for (const f of fields) {
        const v = (values[f.name] ?? "").trim();
        if (v) body[f.name] = v;
      }
      const res = await fetch("/api/ask/connections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "That didn't work.");
        return;
      }
      setValues({});
      setOpen(null);
      setJustConnected(row.provider);
      setNotice(`${row.name} connected.`);
      await load();
    } catch {
      setError("Connection lost. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(row: ProviderRow) {
    setConfirming(null);
    try {
      await fetch(`/api/ask/connections?provider=${encodeURIComponent(row.provider)}`, { method: "DELETE" });
      setNotice(`${row.name} disconnected.`);
    } catch {
      setNotice("Connection lost. Please try again.");
    }
    await load();
  }

  const groupOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups ?? []) for (const p of g.providers) map.set(p, g.title);
    return (provider: string) => map.get(provider) ?? "";
  }, [groups]);

  const visible = useMemo(() => (rows ? filterConnections(rows, query, groupOf) : []), [rows, query, groupOf]);

  // What is in use first, then the rest by kind; a service in no group still shows, at the end.
  const sections: { title: string; rows: ProviderRow[] }[] = [];
  {
    const using = visible.filter((r) => r.connection);
    const rest = visible.filter((r) => !r.connection);
    if (using.length > 0) sections.push({ title: "Connected", rows: using });
    for (const g of groups ?? []) {
      const inGroup = rest.filter((r) => g.providers.includes(r.provider));
      if (inGroup.length > 0) sections.push({ title: g.title, rows: inGroup });
    }
    const other = rest.filter((r) => !groupOf(r.provider));
    if (other.length > 0) sections.push({ title: groups ? "More" : "Services", rows: other });
  }

  function toggle(provider: string) {
    setOpen(open === provider ? null : provider);
    setValues({});
    setError(null);
    setConfirming(null);
  }

  function renderCard(r: ProviderRow) {
    const ability = abilityOf(r.provider);
    const expanded = open === r.provider;
    const search = r.provider === SEARCH_CONSOLE;
    const count = google?.sites.filter(isSearchReady).length ?? 0;
    const as = search ? `for ${count} ${count === 1 ? "website" : "websites"}` : r.connection?.accountLabel ? `as ${r.connection.accountLabel}` : "";
    return (
      <li
        key={r.provider}
        className={`rounded-xl border bg-kv-card transition-[border-color,box-shadow] ${
          expanded ? "border-kv-ink/40 shadow-[var(--kv-lift)] sm:col-span-2" : "border-kv-ink/12 hover:border-kv-ink/30"
        } ${justConnected === r.provider ? "ask-pop" : ""}`}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={expanded ? `conn-${r.provider}-form` : undefined}
          onClick={() => toggle(r.provider)}
          className="flex w-full items-center gap-3 rounded-xl p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
        >
          <BrandTile provider={r.provider} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-semibold leading-5 text-kv-ink">{r.name}</span>
            {r.connection ? (
              <span className="flex items-center gap-1 text-[12.5px] leading-[18px] text-kv-green">
                <Check className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">Connected {as}</span>
              </span>
            ) : null}
          </span>
          {r.connection || expanded ? null : (
            <span className="shrink-0 text-[13px] font-medium text-kv-mut">{canManage ? "Connect" : "Details"}</span>
          )}
          <ChevronDown className={`size-4 shrink-0 text-kv-faint transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} aria-hidden />
        </button>
        {expanded ? (
          <div id={`conn-${r.provider}-form`} className="space-y-4 px-4 pb-4 pt-1">
            {ability ? (
              <ul className="space-y-1.5 text-[13px] leading-5 text-kv-body">
                <li className="flex gap-2">
                  <Eye className="mt-0.5 size-4 shrink-0 text-kv-mut" aria-hidden />
                  <span>
                    <span className="sr-only">Kavo reads: </span>
                    {ability.reads}
                  </span>
                </li>
                <li className="flex gap-2">
                  {ability.acts ? (
                    <Zap className="mt-0.5 size-4 shrink-0 text-kv-ink" aria-hidden />
                  ) : (
                    <Lock className="mt-0.5 size-4 shrink-0 text-kv-mut" aria-hidden />
                  )}
                  <span>
                    {ability.acts ? (
                      <>
                        <span className="font-semibold text-kv-ink">With your approval: </span>
                        {ability.acts}
                      </>
                    ) : search ? (
                      "Read only."
                    ) : (
                      "Read only. Kavo tells you exactly what to change."
                    )}
                  </span>
                </li>
              </ul>
            ) : null}
            {search && google ? (
              <SearchConsoleSites sites={google.sites} first={site} canConnect={google.canConnect} onProperty={onProperty} />
            ) : r.connection ? (
              renderConnected(r)
            ) : canManage ? (
              renderForm(r)
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  function renderConnected(r: ProviderRow) {
    const since = r.connection ? connectedOn(r.connection.connectedAt) : null;
    return confirming === r.provider ? (
      <div className="flex flex-wrap items-center gap-2 border-t border-kv-ink/10 pt-3" role="group" aria-label={`Disconnect ${r.name}?`}>
        <span className="text-[13px] text-kv-red">Disconnect {r.name}? Kavo will no longer see it.</span>
        <span className="ml-auto flex gap-1.5">
          <button
            type="button"
            onClick={() => void disconnect(r)}
            className="rounded-lg bg-[#B42318] px-3 py-1.5 text-[13px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            Disconnect
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => setConfirming(null)}
            className="rounded-lg px-3 py-1.5 text-[13px] font-semibold hover:bg-kv-ink/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
          >
            Keep
          </button>
        </span>
      </div>
    ) : (
      <div className="flex min-h-9 items-center gap-2 border-t border-kv-ink/10 pt-3 text-[13px] text-kv-mut">
        <span>{since ? `Connected since ${since}` : "Connected"}</span>
        {canManage ? (
          <button
            type="button"
            onClick={() => setConfirming(r.provider)}
            className="ml-auto rounded-lg px-2 py-1 font-semibold text-kv-red hover:bg-kv-red-bg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-kv-ink"
            aria-label={`Disconnect ${r.name}`}
          >
            Disconnect
          </button>
        ) : null}
      </div>
    );
  }

  function renderForm(r: ProviderRow) {
    const fields = r.fields && r.fields.length > 0 ? r.fields : DEFAULT_FIELDS;
    return (
      <div className="grid gap-4 border-t border-kv-ink/10 pt-4 md:grid-cols-[1fr_1fr]">
          <div>
            <p className="mb-2 text-[12.5px] font-semibold text-kv-body">How to get it</p>
            <ol className="space-y-2 text-[13px] leading-5 text-kv-body">
              {[
                <a
                  key="link"
                  href={r.help.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2"
                >
                  {r.help.linkLabel ?? `Open ${r.name} tokens`} <ExternalLink className="size-3" aria-hidden />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>,
                ...r.help.steps,
                fields.length > 1 ? "Fill in the fields here." : "Paste it here.",
              ].map((step, i) => (
                <li key={i} className="flex gap-2.5">
                  <span
                    aria-hidden
                    className="mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-kv-solid font-mono text-[10.5px] font-bold text-[#FFD400]"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void connect(r, fields);
            }}
            className="space-y-2.5 md:border-l md:border-kv-ink/10 md:pl-4"
            aria-label={`Connect ${r.name}`}
          >
            {fields.map((f, i) => {
              const id = `connect-${r.provider}-${f.name}`;
              return (
                <div key={f.name}>
                  <label htmlFor={id} className="mb-1 block text-[12.5px] font-semibold text-kv-body">
                    {f.label}
                    {f.required ? null : <span className="font-normal text-kv-mut"> (optional)</span>}
                  </label>
                  <input
                    id={id}
                    name={f.name}
                    type={f.secret ? "password" : "text"}
                    inputMode={f.name === "site" && f.placeholder.includes(".") ? "url" : undefined}
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    data-first-field={i === 0 ? "" : undefined}
                    required={f.required}
                    value={values[f.name] ?? ""}
                    onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                    placeholder={f.placeholder}
                    className="w-full min-w-0 rounded-lg border border-kv-ink/30 bg-kv-card px-3 py-2 font-mono text-[16px] outline-none focus:border-kv-ink focus-visible:ring-2 focus-visible:ring-[#FFD400] sm:text-[13px]"
                  />
                </div>
              );
            })}
            <button
              type="submit"
              disabled={busy || !isComplete(fields, values)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-kv-solid px-3 py-2.5 text-[13px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink disabled:opacity-40"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <Lock className="size-3.5" aria-hidden />}
              {busy ? "Checking with " + r.name + "..." : `Connect ${r.name}`}
            </button>
            <p className="flex items-start gap-1.5 text-[11.5px] leading-4 text-kv-mut">
              <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden /> Checked with {r.name}, then stored encrypted. Never shown again.
            </p>
            {error ? (
              <p className="rounded-lg bg-kv-red-bg px-3 py-2 text-[13px] text-kv-red" role="alert">
                {error}
              </p>
            ) : null}
          </form>
        </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-6"
      role="presentation"
      data-lenis-prevent
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="ask-pop flex max-h-[94svh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-kv-ink/12 bg-kv-bg shadow-[var(--kv-lift)] outline-none sm:max-h-[88svh] sm:rounded-2xl"
      >
        {/* Header: stays put while the list scrolls. */}
        <div className="shrink-0 border-b border-kv-ink/10 bg-kv-bg px-4 pb-3 pt-4 sm:px-5">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-kv-solid text-[#FFD400]">
              <Plug className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="flex items-center gap-2 text-[17px] font-semibold leading-6">
                Connections
                <span className="rounded-full border border-kv-ink/20 bg-kv-pale px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider">
                  Beta
                </span>
              </h2>
              <p className="text-[12.5px] leading-5 text-kv-mut">
                {rows ? (
                  <>
                    <span className="font-semibold text-kv-ink">{connectedSummary(rows)}</span>
                    <span aria-hidden> · </span>
                  </>
                ) : null}
                Connect only what you use.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-1 rounded-lg p-1.5 hover:bg-kv-ink/5 focus-visible:outline-2 focus-visible:outline-kv-ink"
              aria-label="Close connections"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <div className="relative mt-3">
              <label htmlFor="conn-search" className="sr-only">
                Search services
              </label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-kv-faint" aria-hidden />
              <input
                id="conn-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a service"
                autoComplete="off"
                className="w-full rounded-lg border border-kv-ink/15 bg-kv-card py-2 pl-8 pr-3 text-[16px] outline-none placeholder:text-kv-faint focus:border-kv-ink focus-visible:ring-2 focus-visible:ring-[#FFD400] sm:text-[13.5px] [&::-webkit-search-cancel-button]:hidden"
              />
          </div>
        </div>

        {/* The list: scrolls natively, never the page behind. */}
        <div
          ref={list}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-5"
          data-lenis-prevent
          data-testid="connections-scroll"
        >
          {!canManage && rows ? (
            <p className="mb-4 rounded-lg bg-kv-pale2 px-3 py-2 text-[13px]">Only workspace owners and admins can connect services.</p>
          ) : null}
          {rows === null && !failed ? (
            <div className="flex flex-col items-center justify-center gap-3 py-14 text-[13px] text-kv-mut">
              <KavoLoader size={56} label="Loading your connections" />
              <p aria-hidden>Loading your connections...</p>
            </div>
          ) : null}
          {failed && rows === null ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center text-[13.5px] text-kv-body" role="alert">
              <p>Couldn&apos;t load your connections.</p>
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-kv-ink/12 bg-kv-card px-3 py-1.5 font-semibold shadow-[var(--kv-lift)]"
              >
                <RotateCcw className="size-3.5" aria-hidden /> Try again
              </button>
            </div>
          ) : null}
          {rows && visible.length === 0 ? (
            <div className="py-10 text-center text-[13.5px] text-kv-mut" role="status">
              <p>
                No services match &ldquo;{query.trim()}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-2 font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2"
              >
                Show all services
              </button>
            </div>
          ) : null}
          <div className="space-y-6">
            {sections.map((s) => (
              <section key={s.title} aria-labelledby={`connections-${slug(s.title)}`}>
                <h3
                  id={`connections-${slug(s.title)}`}
                  className="mb-2 text-[13px] font-medium text-kv-mut"
                >
                  {s.title}
                </h3>
                <ul className="grid gap-2 sm:grid-cols-2">{s.rows.map(renderCard)}</ul>
              </section>
            ))}
          </div>
          {rows && rows.length > 0 ? (
            <p className="mt-6 flex items-start gap-2 text-[12px] leading-5 text-kv-mut">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Credentials are checked with each service, encrypted, and never shown again. Kavo proposes changes; nothing happens until you
              press Approve.
            </p>
          ) : null}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {notice}
        </p>
      </div>
    </div>
  );
}

const SEARCH_ORDER: Record<AskSite["search"], number> = { reconnect: 0, property: 1, syncing: 2, ready: 3, connect: 4 };

/** Search Console, one website at a time: the one in use first, then those that need something. */
function SearchConsoleSites({
  sites,
  first,
  canConnect,
  onProperty,
}: {
  sites: AskSite[];
  first: string | null;
  canConnect: boolean;
  onProperty: (websiteId: string) => void;
}) {
  if (sites.length === 0) {
    return (
      <a href={mainUrl("/dashboard/websites/new")} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-kv-ink underline decoration-[#FFD400] decoration-2 underline-offset-2">
        Add a website first <ArrowRight className="size-3.5" aria-hidden />
      </a>
    );
  }
  const ordered = [...sites].sort(
    (a, b) => Number(b.host === first) - Number(a.host === first) || SEARCH_ORDER[a.search] - SEARCH_ORDER[b.search] || a.host.localeCompare(b.host),
  );
  const action =
    "inline-flex h-8 shrink-0 items-center rounded-lg bg-kv-solid px-3 text-[13px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink";
  return (
    <div className="border-t border-kv-ink/10 pt-1">
      <ul className="max-h-[300px] divide-y divide-kv-ink/8 overflow-y-auto overscroll-contain" aria-label="Your websites">
        {ordered.map((s) => (
          <li key={s.id} className="flex min-h-12 items-center gap-3 py-2 pr-1">
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-kv-ink">{s.host}</span>
            {s.search === "ready" ? (
              <a
                href={mainUrl(`/dashboard/search-console/${s.id}`)}
                aria-label={`${s.host} is connected. Open its Search Console page`}
                className="inline-flex items-center gap-1 text-[13px] text-kv-green hover:underline"
              >
                <Check className="size-3.5" aria-hidden /> Connected
              </a>
            ) : s.search === "syncing" ? (
              <span className="text-[13px] text-kv-mut">Getting your data</span>
            ) : !canConnect ? (
              <span className="text-[13px] text-kv-mut">Not connected</span>
            ) : s.search === "property" ? (
              <button type="button" onClick={() => onProperty(s.id)} className={action} aria-label={`Finish connecting ${s.host}`}>
                Finish
              </button>
            ) : (
              <a
                href={mainUrl(`/api/gsc/connect?website=${encodeURIComponent(s.id)}&from=ask`)}
                className={action}
                aria-label={`${s.search === "reconnect" ? "Reconnect" : "Connect"} ${s.host}`}
              >
                {s.search === "reconnect" ? "Reconnect" : "Connect"}
              </a>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12.5px] leading-5 text-kv-mut">
        {canConnect
          ? "You sign in with Google and come straight back here. Then type /console to see the numbers."
          : "An owner or admin of this workspace can connect it."}
      </p>
    </div>
  );
}

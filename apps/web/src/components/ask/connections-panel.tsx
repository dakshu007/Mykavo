"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ExternalLink, Eye, Loader2, Lock, Plug, RotateCcw, Search, ShieldCheck, X, Zap } from "lucide-react";
import { BrandTile } from "@/components/ask/brand-logos";
import { KavoLoader } from "@/components/ask/kavo-loader";
import { abilityOf, connectedSummary, filterConnections, type ConnectionFilter } from "@/lib/ask/ui-connections";

/**
 * Connections (Beta): hosting, DNS and CDN, code and site builders, each with
 * what Kavo can do with it and the exact steps and permissions for its
 * credential. Secrets go to the server once, are checked with the service
 * and stored encrypted; they are never shown again.
 *
 * A modal: focus stays inside, Esc closes, and the list scrolls on its own
 * (data-lenis-prevent keeps the site's smooth scrolling out of it).
 */

type FieldName = "site" | "user" | "token";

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

const FILTERS: { id: ConnectionFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "connected", label: "Connected" },
  { id: "available", label: "Not connected" },
];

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

export function ConnectionsPanel({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<ProviderRow[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ConnectionFilter>("all");
  const [notice, setNotice] = useState("");
  const [justConnected, setJustConnected] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/api/ask/connections", { cache: "no-store" });
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const data = (await res.json()) as { providers: ProviderRow[]; groups?: Group[]; canManage: boolean };
      setRows(data.providers);
      setGroups(data.groups ?? null);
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

  const visible = useMemo(() => (rows ? filterConnections(rows, query, filter, groupOf) : []), [rows, query, filter, groupOf]);

  // Sections from the server; any service not in a section still shows, at the end.
  const sections: { title: string; rows: ProviderRow[] }[] = [];
  {
    const placed = new Set<string>();
    for (const g of groups ?? []) {
      const inGroup = g.providers.flatMap((p) => visible.filter((r) => r.provider === p));
      inGroup.forEach((r) => placed.add(r.provider));
      if (inGroup.length > 0) sections.push({ title: g.title, rows: inGroup });
    }
    const rest = visible.filter((r) => !placed.has(r.provider));
    if (rest.length > 0) sections.push({ title: groups ? "More" : "Services", rows: rest });
  }

  const connectedCount = rows?.filter((r) => r.connection).length ?? 0;

  function renderCard(r: ProviderRow) {
    const fields = r.fields && r.fields.length > 0 ? r.fields : DEFAULT_FIELDS;
    const ability = abilityOf(r.provider);
    const expanded = open === r.provider;
    const since = r.connection ? connectedOn(r.connection.connectedAt) : null;
    const headingId = `conn-${r.provider}-name`;
    return (
      <li
        key={r.provider}
        aria-labelledby={headingId}
        className={`flex flex-col rounded-xl border bg-white transition ${
          expanded ? "border-[#151515] shadow-[3px_3px_0_#151515] sm:col-span-2" : r.connection ? "border-[#12B76A]/45" : "border-[#151515]/12"
        } ${justConnected === r.provider ? "ask-pop" : ""}`}
      >
        <div className="flex items-start gap-3 p-4 pb-3">
          <BrandTile provider={r.provider} size={40} />
          <div className="min-w-0 flex-1">
            <h4 id={headingId} className="text-[15px] font-semibold leading-5">
              {r.name}
            </h4>
            {r.connection ? (
              <p className="mt-1 inline-flex max-w-full items-center gap-1 rounded-full bg-[#E6F6EC] px-2 py-0.5 text-[11.5px] font-semibold text-[#05603A]">
                <Check className="size-3 shrink-0" aria-hidden />
                <span className="truncate">Connected{r.connection.accountLabel ? ` as ${r.connection.accountLabel}` : ""}</span>
              </p>
            ) : (
              <p className="mt-1 text-[12px] text-[#6B6B60]">{groupOf(r.provider) || "Not connected"}</p>
            )}
          </div>
        </div>

        {ability ? (
          <div className="mx-4 mb-3 space-y-1.5 rounded-lg bg-[#F7F5EC] px-3 py-2.5 text-[12.5px] leading-[18px] text-[#3D3D36]">
            <p className="flex gap-2">
              <Eye className="mt-px size-3.5 shrink-0 text-[#6B6B60]" aria-hidden />
              <span>
                <span className="sr-only">Kavo reads: </span>
                {ability.reads}
              </span>
            </p>
            <p className="flex gap-2">
              {ability.acts ? (
                <Zap className="mt-px size-3.5 shrink-0 text-[#151515]" aria-hidden />
              ) : (
                <Lock className="mt-px size-3.5 shrink-0 text-[#6B6B60]" aria-hidden />
              )}
              <span>
                {ability.acts ? (
                  <>
                    <span className="font-semibold text-[#151515]">With your approval: </span>
                    {ability.acts}
                  </>
                ) : (
                  "Read only. Kavo tells you exactly what to change."
                )}
              </span>
            </p>
          </div>
        ) : null}

        <div className="mt-auto flex min-h-[44px] flex-wrap items-center gap-2 border-t border-[#151515]/8 px-4 py-2.5">
          {r.connection ? (
            confirming === r.provider ? (
              <div className="flex w-full flex-wrap items-center gap-2" role="group" aria-label={`Disconnect ${r.name}?`}>
                <span className="text-[12.5px] text-[#7A271A]">Disconnect {r.name}? Kavo will no longer see it.</span>
                <span className="ml-auto flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void disconnect(r)}
                    className="rounded-lg bg-[#B42318] px-2.5 py-1 text-[12.5px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515]"
                  >
                    Disconnect
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirming(null)}
                    className="rounded-lg px-2.5 py-1 text-[12.5px] font-semibold hover:bg-[#151515]/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515]"
                  >
                    Keep
                  </button>
                </span>
              </div>
            ) : (
              <>
                <span className="text-[12px] text-[#9C9E93]">{since ? `Since ${since}` : "Connected"}</span>
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => setConfirming(r.provider)}
                    className="ml-auto rounded-lg px-2 py-1 text-[12.5px] font-semibold text-[#B42318] hover:bg-[#FFF1F0] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515]"
                    aria-label={`Disconnect ${r.name}`}
                  >
                    Disconnect
                  </button>
                ) : null}
              </>
            )
          ) : canManage ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`conn-${r.provider}-form`}
              onClick={() => {
                setOpen(expanded ? null : r.provider);
                setValues({});
                setError(null);
              }}
              className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] ${
                expanded ? "text-[#3D3D36] hover:bg-[#151515]/5" : "bg-[#151515] text-[#FFD400] hover:bg-[#2A2A25]"
              }`}
            >
              {expanded ? (
                <>
                  <X className="size-3.5" aria-hidden /> Cancel
                </>
              ) : (
                <>
                  <Plug className="size-3.5" aria-hidden /> Connect {r.name}
                </>
              )}
            </button>
          ) : (
            <span className="text-[12px] text-[#9C9E93]">Not connected</span>
          )}
        </div>

        {expanded ? (
          <div id={`conn-${r.provider}-form`} className="grid gap-4 border-t border-[#151515]/10 px-4 py-4 md:grid-cols-[1fr_1fr]">
            <div>
              <p className="mb-2 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6B6B60]">How to get it</p>
              <ol className="space-y-2 text-[13px] leading-5 text-[#3D3D36]">
                {[
                  <a
                    key="link"
                    href={r.help.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-2"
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
                      className="mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[#151515] font-mono text-[10.5px] font-bold text-[#FFD400]"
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
              className="space-y-2.5 md:border-l md:border-[#151515]/10 md:pl-4"
              aria-label={`Connect ${r.name}`}
            >
              {fields.map((f, i) => {
                const id = `connect-${r.provider}-${f.name}`;
                return (
                  <div key={f.name}>
                    <label htmlFor={id} className="mb-1 block text-[12.5px] font-semibold text-[#3D3D36]">
                      {f.label}
                      {f.required ? null : <span className="font-normal text-[#6B6B60]"> (optional)</span>}
                    </label>
                    <input
                      id={id}
                      name={f.name}
                      type={f.secret ? "password" : "text"}
                      inputMode={f.name === "site" ? "url" : undefined}
                      autoComplete="off"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      data-first-field={i === 0 ? "" : undefined}
                      required={f.required}
                      value={values[f.name] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                      placeholder={f.placeholder}
                      className="w-full min-w-0 rounded-lg border border-[#151515]/30 bg-white px-3 py-2 font-mono text-[16px] outline-none focus:border-[#151515] focus-visible:ring-2 focus-visible:ring-[#FFD400] sm:text-[13px]"
                    />
                  </div>
                );
              })}
              <button
                type="submit"
                disabled={busy || !isComplete(fields, values)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#151515] px-3 py-2.5 text-[13px] font-semibold text-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <Lock className="size-3.5" aria-hidden />}
                {busy ? "Checking with " + r.name + "..." : `Connect ${r.name}`}
              </button>
              <p className="flex items-start gap-1.5 text-[11.5px] leading-4 text-[#6B6B60]">
                <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden /> Checked with {r.name}, then stored encrypted. Never shown again.
              </p>
              {error ? (
                <p className="rounded-lg bg-[#FFF1F0] px-3 py-2 text-[13px] text-[#B42318]" role="alert">
                  {error}
                </p>
              ) : null}
            </form>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#151515]/45 p-0 sm:items-center sm:p-6"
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
        className="ask-pop flex max-h-[94svh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[#151515] bg-[#FBFAF3] shadow-[4px_4px_0_#151515] outline-none sm:max-h-[88svh] sm:rounded-2xl"
      >
        {/* Header: stays put while the list scrolls. */}
        <div className="shrink-0 border-b border-[#151515]/10 bg-[#FBFAF3] px-4 pb-3 pt-4 sm:px-5">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#151515] text-[#FFD400]">
              <Plug className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="flex items-center gap-2 text-[17px] font-semibold leading-6">
                Connections
                <span className="rounded-full border border-[#151515]/20 bg-[#FFF3B0] px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider">
                  Beta
                </span>
              </h2>
              <p className="text-[12.5px] leading-5 text-[#6B6B60]">
                {rows ? (
                  <>
                    <span className="font-semibold text-[#151515]">{connectedSummary(rows)}</span>
                    <span aria-hidden> · </span>
                  </>
                ) : null}
                Kavo only reads until you approve a change.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-1 rounded-lg p-1.5 hover:bg-[#151515]/5 focus-visible:outline-2 focus-visible:outline-[#151515]"
              aria-label="Close connections"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
          {rows && rows.length > 0 ? (
            <div
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#151515]/8"
              role="progressbar"
              aria-label="Services connected"
              aria-valuemin={0}
              aria-valuemax={rows.length}
              aria-valuenow={connectedCount}
            >
              <div className="h-full rounded-full bg-[#12B76A] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(connectedCount / rows.length) * 100}%` }} />
            </div>
          ) : null}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <label htmlFor="conn-search" className="sr-only">
                Search services
              </label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#9C9E93]" aria-hidden />
              <input
                id="conn-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search: GitHub, DNS, redeploy..."
                autoComplete="off"
                className="w-full rounded-lg border border-[#151515]/15 bg-white py-2 pl-8 pr-3 text-[16px] outline-none placeholder:text-[#9C9E93] focus:border-[#151515] focus-visible:ring-2 focus-visible:ring-[#FFD400] sm:text-[13.5px] [&::-webkit-search-cancel-button]:hidden"
              />
            </div>
            <div className="flex shrink-0 rounded-lg border border-[#151515]/15 bg-white p-0.5" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#151515] sm:flex-none ${
                    filter === f.id ? "bg-[#151515] text-white" : "text-[#6B6B60] hover:text-[#151515]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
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
            <p className="mb-4 rounded-lg bg-[#FFF8D6] px-3 py-2 text-[13px]">Only workspace owners and admins can connect services.</p>
          ) : null}
          {rows === null && !failed ? (
            <div className="flex flex-col items-center justify-center gap-3 py-14 text-[13px] text-[#6B6B60]">
              <KavoLoader size={56} label="Loading your connections" />
              <p aria-hidden>Loading your connections...</p>
            </div>
          ) : null}
          {failed && rows === null ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center text-[13.5px] text-[#3D3D36]" role="alert">
              <p>Couldn&apos;t load your connections.</p>
              <button
                type="button"
                onClick={() => void load()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#151515] bg-white px-3 py-1.5 font-semibold shadow-[2px_2px_0_#151515]"
              >
                <RotateCcw className="size-3.5" aria-hidden /> Try again
              </button>
            </div>
          ) : null}
          {rows && visible.length === 0 ? (
            <div className="py-10 text-center text-[13.5px] text-[#6B6B60]" role="status">
              <p>
                {query.trim() ? <>No services match &ldquo;{query.trim()}&rdquo;.</> : filter === "connected" ? "Nothing connected yet." : "Everything is connected."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
                className="mt-2 font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-2"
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
                  className="mb-2.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6B6B60]"
                >
                  {s.title}
                </h3>
                <ul className="grid gap-3 sm:grid-cols-2">{s.rows.map(renderCard)}</ul>
              </section>
            ))}
          </div>
          {rows && rows.length > 0 ? (
            <p className="mt-6 flex items-start gap-2 text-[12px] leading-5 text-[#6B6B60]">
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

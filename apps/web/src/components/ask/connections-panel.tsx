"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, Plug, X } from "lucide-react";

/**
 * Connections (Beta): hosting, DNS and CDN, code and site builders, each with
 * the exact steps and permissions for its credential. Secrets go to the
 * server once, are checked with the service and stored encrypted; they are
 * never shown again.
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

/** A small brand-coloured tile per service: a monogram, no external images. */
const TILES: Record<string, { bg: string; fg: string; text: string }> = {
  netlify: { bg: "#014847", fg: "#32E6E2", text: "N" },
  vercel: { bg: "#000000", fg: "#FFFFFF", text: "" },
  render: { bg: "#151515", fg: "#FFFFFF", text: "R" },
  cloudflare: { bg: "#F38020", fg: "#FFFFFF", text: "CF" },
  github: { bg: "#24292F", fg: "#FFFFFF", text: "GH" },
  gitlab: { bg: "#FC6D26", fg: "#FFFFFF", text: "GL" },
  wordpress: { bg: "#21759B", fg: "#FFFFFF", text: "W" },
  shopify: { bg: "#5E8E3E", fg: "#FFFFFF", text: "S" },
  webflow: { bg: "#146EF5", fg: "#FFFFFF", text: "Wf" },
};

function ProviderTile({ provider }: { provider: string }) {
  const tile = TILES[provider] ?? { bg: "#151515", fg: "#FFD400", text: provider.slice(0, 1).toUpperCase() };
  return (
    <span
      aria-hidden
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold"
      style={{ backgroundColor: tile.bg, color: tile.fg }}
    >
      {provider === "vercel" ? (
        <svg viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
          <path d="M12 3 22 20H2z" />
        </svg>
      ) : (
        tile.text
      )}
    </span>
  );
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

export function ConnectionsPanel({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<ProviderRow[] | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ask/connections", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { providers: ProviderRow[]; groups?: Group[]; canManage: boolean };
      setRows(data.providers);
      setGroups(data.groups ?? null);
      setCanManage(data.canManage);
    } catch {
      // offline
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function connect(provider: string, fields: ConnectField[]) {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, string> = { provider };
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
      await load();
    } catch {
      setError("Connection lost. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(provider: string) {
    if (!window.confirm("Disconnect? Kavo will no longer see this service.")) return;
    await fetch(`/api/ask/connections?provider=${encodeURIComponent(provider)}`, { method: "DELETE" });
    await load();
  }

  // Sections from the server; any service not in a section still shows, at the end.
  const sections: { title: string; rows: ProviderRow[] }[] = [];
  if (rows) {
    const placed = new Set<string>();
    for (const g of groups ?? []) {
      const inGroup = g.providers.flatMap((p) => rows.filter((r) => r.provider === p));
      inGroup.forEach((r) => placed.add(r.provider));
      if (inGroup.length > 0) sections.push({ title: g.title, rows: inGroup });
    }
    const rest = rows.filter((r) => !placed.has(r.provider));
    if (rest.length > 0) sections.push({ title: groups ? "More" : "Services", rows: rest });
  }

  function renderRow(r: ProviderRow) {
    const fields = r.fields && r.fields.length > 0 ? r.fields : DEFAULT_FIELDS;
    return (
      <li key={r.provider} className="rounded-xl border border-[#151515]/15 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <ProviderTile provider={r.provider} />
          <span className="text-[15px] font-semibold">{r.name}</span>
          {r.connection ? (
            <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[#D1FADF] px-2 py-0.5 text-[11.5px] font-semibold text-[#05603A]">
              <Check className="size-3 shrink-0" aria-hidden /> <span className="truncate">{r.connection.accountLabel ?? "Connected"}</span>
            </span>
          ) : null}
          {canManage ? (
            r.connection ? (
              <button type="button" onClick={() => void disconnect(r.provider)} className="ml-auto text-[12.5px] font-semibold text-[#B42318]">
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                aria-expanded={open === r.provider}
                onClick={() => {
                  setOpen(open === r.provider ? null : r.provider);
                  setValues({});
                  setError(null);
                }}
                className="ml-auto rounded-full bg-[#151515] px-3 py-1 text-[12.5px] font-semibold text-[#FFD400]"
              >
                Connect
              </button>
            )
          ) : null}
        </div>
        {open === r.provider ? (
          <div className="mt-3 space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-5 text-[#3D3D36]">
              <li>
                <a href={r.help.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
                  {r.help.linkLabel ?? `Open ${r.name} tokens`} <ExternalLink className="size-3" aria-hidden />
                </a>
              </li>
              {r.help.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
              <li>{fields.length > 1 ? "Fill in the fields below." : "Paste it below."}</li>
            </ol>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connect(r.provider, fields);
              }}
              className="space-y-2.5"
            >
              {fields.map((f) => {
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
                      required={f.required}
                      value={values[f.name] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                      placeholder={f.placeholder}
                      className="w-full min-w-0 rounded-lg border border-[#151515]/30 bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-[#151515] focus-visible:ring-2 focus-visible:ring-[#FFD400]"
                    />
                  </div>
                );
              })}
              <button
                type="submit"
                disabled={busy || !isComplete(fields, values)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#151515] px-3 py-2 text-[13px] font-semibold text-[#FFD400] disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null} Connect {r.name}
              </button>
            </form>
            {error ? (
              <p className="text-[13px] text-[#B42318]" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label="Connections">
      <div className="max-h-[92svh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-[#151515] bg-[#FBFAF3] shadow-[4px_4px_0_#151515] sm:rounded-2xl">
        <div className="flex items-center gap-2 border-b border-[#151515]/10 px-5 py-4">
          <Plug className="size-4" aria-hidden />
          <h2 className="text-[16px] font-semibold">Connections</h2>
          <span className="rounded-full border border-[#151515]/20 bg-[#FFF3B0] px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider">Beta</span>
          <button type="button" onClick={onClose} className="ml-auto rounded-md p-1" aria-label="Close">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <p className="px-5 pt-4 text-[13.5px] leading-6 text-[#3D3D36]">
          Connect your hosting, DNS, code and site builder so Kavo can find the real cause of a problem and propose the fix.
          Kavo only reads, until you approve a change. Credentials are encrypted and never shown again.
        </p>
        {!canManage && rows ? (
          <p className="mx-5 mt-3 rounded-lg bg-[#FFF8D6] px-3 py-2 text-[13px]">Only workspace owners and admins can connect services.</p>
        ) : null}
        <div className="space-y-5 p-5">
          {rows === null ? (
            <p className="flex items-center gap-2 text-[13px] text-[#6B6B60]">
              <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading...
            </p>
          ) : null}
          {sections.map((s) => (
            <section key={s.title} aria-labelledby={`connections-${slug(s.title)}`}>
              <h3
                id={`connections-${slug(s.title)}`}
                className="mb-2 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6B6B60]"
              >
                {s.title}
              </h3>
              <ul className="space-y-3">{s.rows.map(renderRow)}</ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

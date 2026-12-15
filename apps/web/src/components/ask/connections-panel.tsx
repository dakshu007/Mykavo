"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, Plug, X } from "lucide-react";

/**
 * Connections (Beta): Cloudflare, Netlify and GitHub, by access token, with
 * the exact steps and permissions for each. Tokens go to the server once,
 * are checked with the service and stored encrypted; they are never shown
 * again.
 */

interface ProviderRow {
  provider: "cloudflare" | "netlify" | "github";
  name: string;
  help: { url: string; steps: string[] };
  connection: { accountLabel: string | null; connectedAt: string } | null;
}

export function ConnectionsPanel({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<ProviderRow[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ask/connections", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { providers: ProviderRow[]; canManage: boolean };
      setRows(data.providers);
      setCanManage(data.canManage);
    } catch {
      // offline
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function connect(provider: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ask/connections", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, token: token.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "That didn't work.");
        return;
      }
      setToken("");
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
          Connect your hosting, DNS and code so Kavo can find the real cause of a problem and propose the fix as a pull
          request. Kavo only reads, until you approve a change. Tokens are encrypted and never shown again.
        </p>
        {!canManage && rows ? (
          <p className="mx-5 mt-3 rounded-lg bg-[#FFF8D6] px-3 py-2 text-[13px]">Only workspace owners and admins can connect services.</p>
        ) : null}
        <ul className="space-y-3 p-5">
          {rows === null ? (
            <li className="flex items-center gap-2 text-[13px] text-[#6B6B60]">
              <Loader2 className="size-3.5 animate-spin" aria-hidden /> Loading...
            </li>
          ) : null}
          {rows?.map((r) => (
            <li key={r.provider} className="rounded-xl border border-[#151515]/15 bg-white p-4">
              <div className="flex items-center gap-2">
                <span className="text-[15px] font-semibold">{r.name}</span>
                {r.connection ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#D1FADF] px-2 py-0.5 text-[11.5px] font-semibold text-[#05603A]">
                    <Check className="size-3" aria-hidden /> {r.connection.accountLabel ?? "Connected"}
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
                      onClick={() => {
                        setOpen(open === r.provider ? null : r.provider);
                        setToken("");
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
                        Open {r.name} tokens <ExternalLink className="size-3" aria-hidden />
                      </a>
                    </li>
                    {r.help.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                    <li>Paste the token below.</li>
                  </ol>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void connect(r.provider);
                    }}
                    className="flex gap-2"
                  >
                    <label htmlFor={`token-${r.provider}`} className="sr-only">
                      {r.name} token
                    </label>
                    <input
                      id={`token-${r.provider}`}
                      type="password"
                      autoComplete="off"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Paste access token"
                      className="min-w-0 flex-1 rounded-lg border border-[#151515]/30 bg-white px-3 py-2 font-mono text-[13px] outline-none focus:border-[#151515]"
                    />
                    <button
                      type="submit"
                      disabled={busy || token.trim().length < 10}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#151515] px-3 py-2 text-[13px] font-semibold text-[#FFD400] disabled:opacity-40"
                    >
                      {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null} Connect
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
          ))}
        </ul>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Loader2, Trash2 } from "lucide-react";
// Subpaths, not the package index: the index pulls node-only modules (ssrf,
// crypto) into the browser bundle. Both files are pure.
import {
  CLEANUP_RULES,
  CLEANUP_RULE_LABELS,
  INACTIVE_CLEAR_DAYS,
  INACTIVE_PENDING_DAYS,
  ORPHAN_CATEGORIES,
  STORAGE_CATEGORIES,
  STORAGE_CATEGORY_LABELS,
  type StorageCategory,
} from "@mykavo/shared/storage-retention";
import { R2_PRICING_CHECKED } from "@mykavo/shared/storage-cost";
import type { StoragePanelData } from "@/lib/usage/storage";
import { formatBytes, formatCount, formatUsd } from "@/lib/usage/format";
import { cn } from "@/lib/utils";

/**
 * Admin > All usage > Storage: where R2's bytes are, what the next cleanup
 * removes, what is about to become removable, how fast storage grows and
 * what it costs.
 *
 * Form choices: one measure across categories, so horizontal bars in ONE
 * hue (magnitude, not identity), each with its bytes and object count
 * printed beside it, which doubles as the table view. Growth is a single
 * series over time: a plain line, no legend, with the daily readings in
 * each point's tooltip. Money is a short table, not a chart.
 *
 * The figures come from the worker's nightly audit (or a Preview run). The
 * page never walks the whole bucket itself; with no audit yet it shows the
 * capped live walk the usage card already does, labelled as a floor.
 */

const POLL_MS = 10_000;
const POLL_FOR_MS = 20 * 60_000;

function Micro({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-ink-faint", className)}>
      {children}
    </p>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium" });

function signedBytes(n: number): string {
  if (n === 0) return "0 B";
  return `${n > 0 ? "+" : "-"}${formatBytes(Math.abs(n))}`;
}

function Tile({ label, value, note, emphasis = false }: { label: string; value: string; note: string; emphasis?: boolean }) {
  return (
    <div className="flex flex-col gap-1 bg-card px-4 py-3">
      <dt className="text-[11.5px] leading-4 text-ink-secondary">{label}</dt>
      <dd className={cn("order-first text-[20px] font-semibold tracking-tight tabular-nums", emphasis ? "text-accent" : "text-ink")}>
        {value}
      </dd>
      <dd className="text-[11.5px] leading-4 text-ink-faint">{note}</dd>
    </div>
  );
}

function CategoryBars({ data }: { data: NonNullable<StoragePanelData["audit"]> }) {
  const total = data.breakdown.total.bytes;
  const rows = STORAGE_CATEGORIES.map((c) => ({ c, ...data.breakdown.categories[c] }))
    .filter((r) => r.objects > 0)
    .sort((a, b) => b.bytes - a.bytes);
  const max = rows[0]?.bytes ?? 0;
  const empty = STORAGE_CATEGORIES.length - rows.length;
  const reclaimable = (c: StorageCategory) => ORPHAN_CATEGORIES.has(c) || c === "deleted_workspace";

  return (
    <div>
      <ul className="space-y-2.5" aria-label="Storage by category">
        {rows.map((r) => {
          const share = total > 0 ? r.bytes / total : 0;
          return (
            <li
              key={r.c}
              className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto] sm:items-center sm:gap-3"
              title={`${STORAGE_CATEGORY_LABELS[r.c]}: ${formatBytes(r.bytes)} in ${formatCount(r.objects)} objects (${Math.round(share * 100)}% of the bucket)`}
            >
              <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink">
                <span className="truncate">{STORAGE_CATEGORY_LABELS[r.c]}</span>
                {reclaimable(r.c) && (
                  <span className="shrink-0 rounded-full border border-line px-1.5 py-px text-[10.5px] font-medium text-ink-secondary">
                    reclaimable
                  </span>
                )}
              </span>
              <span className="h-2.5 rounded-full bg-surface" aria-hidden>
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${max > 0 ? Math.max(1, (r.bytes / max) * 100) : 0}%` }}
                />
              </span>
              <span className="text-right text-[13px] tabular-nums text-ink-secondary sm:min-w-[11rem]">
                <span className="font-semibold text-ink">{formatBytes(r.bytes)}</span> · {formatCount(r.objects)} objects
              </span>
            </li>
          );
        })}
      </ul>
      {empty > 0 && <p className="mt-2 text-[12px] text-ink-faint">{empty} other categories are empty.</p>}
    </div>
  );
}

/** Daily totals as one line. Points carry their reading as a tooltip. */
function GrowthLine({ history }: { history: StoragePanelData["history"] }) {
  if (history.length < 2) {
    return <p className="text-[12.5px] text-ink-secondary">Growth needs two daily readings. The worker records one each night.</p>;
  }
  const W = 320;
  const H = 72;
  const xs = history.map((h) => Date.parse(h.at));
  const ys = history.map((h) => h.bytes);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const px = (x: number) => (x1 === x0 ? W / 2 : ((x - x0) / (x1 - x0)) * (W - 8) + 4);
  const py = (y: number) => (y1 === y0 ? H / 2 : H - 6 - ((y - y0) / (y1 - y0)) * (H - 12));
  const points = history.map((h) => `${px(Date.parse(h.at)).toFixed(1)},${py(h.bytes).toFixed(1)}`).join(" ");
  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-[72px] w-full"
        role="img"
        aria-label={`Bucket size from ${day(history[0]!.at)} (${formatBytes(ys[0]!)}) to ${day(history.at(-1)!.at)} (${formatBytes(ys.at(-1)!)})`}
      >
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} className="text-accent" strokeLinejoin="round" />
        {history.map((h) => (
          <circle key={h.at} cx={px(Date.parse(h.at))} cy={py(h.bytes)} r={6} fill="transparent">
            <title>{`${day(h.at)}: ${formatBytes(h.bytes)}`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="mt-1 flex justify-between font-mono text-[10.5px] text-ink-faint">
        <span>
          {day(history[0]!.at)} · {formatBytes(ys[0]!)}
        </span>
        <span>
          {day(history.at(-1)!.at)} · {formatBytes(ys.at(-1)!)}
        </span>
      </figcaption>
    </figure>
  );
}

export function StoragePanel({ initial }: { initial: StoragePanelData }) {
  const [data, setData] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"preview" | "cleanup" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollUntil = useRef(0);

  const reload = useCallback(async () => {
    const res = await fetch("/api/admin/storage", { cache: "no-store" });
    if (res.ok) setData((await res.json()) as StoragePanelData);
  }, []);

  // While a requested run has not reported back, poll gently.
  const waiting =
    data.request !== null &&
    Date.parse(data.request.requestedAt) >
      Date.parse((data.request.mode === "cleanup" ? data.cleanup?.ranAt : data.audit?.measuredAt) ?? "1970-01-01");
  useEffect(() => {
    if (!waiting && !data.running) return;
    if (pollUntil.current === 0) pollUntil.current = Date.now() + POLL_FOR_MS;
    if (Date.now() > pollUntil.current) return;
    const t = setTimeout(() => void reload().catch(() => undefined), POLL_MS);
    return () => clearTimeout(t);
  }, [waiting, data.running, data, reload]);

  async function run(action: "preview" | "cleanup") {
    setBusy(action);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/storage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "cleanup" ? { action, confirm: true } : { action }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? `Request failed (${res.status}).`);
        return;
      }
      setConfirming(false);
      setMessage(
        action === "cleanup"
          ? "Cleanup queued. The worker deletes, then measures again; this panel updates when it is done."
          : "Preview queued. The worker walks the bucket; this panel updates in a minute or two.",
      );
      pollUntil.current = Date.now() + POLL_FOR_MS;
      await reload();
    } catch {
      setError("Could not reach MyKavo. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const { audit, cleanup, outlook } = data;
  const total = audit?.breakdown.total ?? (data.live ? { bytes: data.live.bytes, objects: data.live.objects } : null);
  const reclaim = audit?.reclaimable;
  const growthDay = outlook?.growthPerDayBytes ?? null;

  return (
    <section className="rounded-2xl border border-line bg-card p-5 sm:p-6" aria-labelledby="storage-panel-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Micro>Storage</Micro>
          <h2 id="storage-panel-title" className="mt-1 text-[16px] font-semibold tracking-tight text-ink">
            Cloudflare R2: where the bytes are
          </h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-5 text-ink-secondary">
            {audit
              ? `Measured ${when(audit.measuredAt)} (${audit.trigger === "nightly" ? "nightly" : "on request"}) by walking every object.`
              : "No full measurement yet. The worker records one each night after the retention sweep, or press Preview cleanup."}
            {audit && !audit.complete && " The walk hit its time budget, so these figures cover part of the bucket and it resumes next run."}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => void run("preview")}
              disabled={busy !== null || data.running}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-4 text-[13px] font-medium text-ink-secondary transition-colors hover:border-ink hover:text-ink disabled:opacity-60"
            >
              {busy === "preview" ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
              Preview cleanup
            </button>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={busy !== null || data.running || confirming}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-ink-inverse transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              <Trash2 className="size-3.5" aria-hidden />
              Run cleanup now
            </button>
          </div>
          {(data.running || waiting) && (
            <p className="flex items-center gap-1.5 text-[12px] text-ink-secondary" role="status">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              {data.running ? "The worker is running a storage job." : "Waiting for the worker to pick the request up."}
            </p>
          )}
          {message && !waiting && !data.running && (
            <p className="max-w-xs text-right text-[12px] text-ink-secondary" role="status">
              {message}
            </p>
          )}
          {error && (
            <p className="max-w-xs text-right text-[12px] text-critical-strong" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>

      {confirming && (
        <div className="mt-4 rounded-xl border-[1.5px] border-ink bg-surface p-4" role="alertdialog" aria-labelledby="storage-confirm-title">
          <p id="storage-confirm-title" className="text-[14px] font-semibold text-ink">
            Delete what the rules allow, now?
          </p>
          <p className="mt-1 text-[13px] leading-5 text-ink-secondary">
            {reclaim
              ? `The last preview found ${formatCount(reclaim.objects)} objects (${formatBytes(reclaim.bytes)}) to remove. `
              : "There is no preview yet, so the worker decides from a fresh walk. "}
            At most 5,000 objects go per run (the default cap), every object is checked against the database right before it is
            deleted, and baseline rows, websites and accounts are never deleted. Deleted objects cannot be restored.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void run("cleanup")}
              disabled={busy !== null}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-critical-strong px-4 text-[13px] font-semibold text-white disabled:opacity-60"
            >
              {busy === "cleanup" && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
              Yes, run the cleanup
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="inline-flex h-9 items-center rounded-full border border-line px-4 text-[13px] font-medium text-ink-secondary hover:border-ink hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5">
        <Tile
          label="Stored now"
          value={total ? formatBytes(total.bytes) : "-"}
          note={
            total
              ? `${formatCount(total.objects)} objects${!audit && data.live?.truncated ? ", a floor (walk capped)" : ""}`
              : (data.liveError ?? "Not measured")
          }
        />
        <Tile
          label="Reclaimable now"
          value={reclaim ? formatBytes(reclaim.bytes) : "-"}
          note={reclaim ? `${formatCount(reclaim.objects)} objects at the next cleanup` : "Needs a measurement"}
          emphasis={Boolean(reclaim && reclaim.bytes > 0)}
        />
        <Tile
          label={`Pending (${INACTIVE_PENDING_DAYS} to ${INACTIVE_CLEAR_DAYS} days)`}
          value={audit ? formatBytes(audit.pending.bytes) : "-"}
          note={audit ? `${audit.pending.workspaces} inactive Free workspace${audit.pending.workspaces === 1 ? "" : "s"}` : "Needs a measurement"}
        />
        <Tile
          label="Growth per day"
          value={growthDay === null ? "-" : signedBytes(growthDay)}
          note={outlook?.growthPerMonthBytes == null ? "Needs two daily readings" : `${signedBytes(outlook.growthPerMonthBytes)} a month`}
        />
        <Tile
          label="R2 bill this month"
          value={outlook ? formatUsd(outlook.cost.currentMonthlyUsd) : "-"}
          note={outlook?.alreadyOverFreeTier ? "Over the free 10 GB" : "Inside the free 10 GB"}
        />
      </dl>

      {audit && (
        <div className="mt-5">
          <Micro className="mb-3">What is in the bucket</Micro>
          <CategoryBars data={audit} />
          {(audit.breakdown.inactive45.bytes > 0 || audit.breakdown.inactive60.bytes > 0) && (
            <p className="mt-3 text-[12.5px] leading-5 text-ink-secondary">
              Inactive Free workspaces hold {formatBytes(audit.breakdown.inactive45.bytes)} ({INACTIVE_PENDING_DAYS}+ days without a
              visit), of which {formatBytes(audit.breakdown.inactive60.bytes)} at {INACTIVE_CLEAR_DAYS}+ days.
            </p>
          )}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <Micro className="mb-2">What the next cleanup removes</Micro>
          {reclaim ? (
            <>
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11.5px] text-ink-faint">
                    <th className="pb-1.5 font-medium">Rule</th>
                    <th className="pb-1.5 text-right font-medium">Objects</th>
                    <th className="pb-1.5 text-right font-medium">Size</th>
                    <th className="pb-1.5 text-right font-medium">Rows</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {CLEANUP_RULES.map((r) => (
                    <tr key={r}>
                      <td className="py-1.5 pr-2 text-ink">{CLEANUP_RULE_LABELS[r]}</td>
                      <td className="py-1.5 text-right tabular-nums text-ink-secondary">{formatCount(reclaim.rules[r].objects)}</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{formatBytes(reclaim.rules[r].bytes)}</td>
                      <td className="py-1.5 text-right tabular-nums text-ink-secondary">{formatCount(reclaim.rules[r].rows)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[12px] leading-5 text-ink-faint">
                Rows are snapshots whose screenshot is released (kept as history) and inactive workspaces trimmed.
                {reclaim.deferred > 0 && ` ${formatCount(reclaim.deferred)} objects are over the per run cap and go on later runs.`}
                {audit && audit.pending.waitingForWarning > 0 &&
                  ` ${audit.pending.waitingForWarning} workspace${audit.pending.waitingForWarning === 1 ? " is" : "s are"} past ${INACTIVE_CLEAR_DAYS} days but still inside the week after their warning email.`}
              </p>
            </>
          ) : (
            <p className="text-[12.5px] text-ink-secondary">Press Preview cleanup to see it.</p>
          )}
          {cleanup && (
            <p className="mt-3 rounded-lg bg-surface px-3 py-2 text-[12.5px] leading-5 text-ink-secondary">
              Last cleanup {when(cleanup.ranAt)} ({cleanup.trigger === "nightly" ? "nightly" : "on request"}):{" "}
              {cleanup.result
                ? `deleted ${formatCount(cleanup.result.deleted)} objects (${formatBytes(cleanup.result.bytesDeleted)}), released ${formatCount(cleanup.result.releasedSnapshots)} snapshot screenshots, cleared ${cleanup.result.clearedWorkspaces} inactive workspace${cleanup.result.clearedWorkspaces === 1 ? "" : "s"}.${cleanup.result.skippedReferenced > 0 ? ` ${cleanup.result.skippedReferenced} kept because a row used them at delete time.` : ""}${cleanup.result.failed > 0 ? ` ${cleanup.result.failed} deletes failed and retry next run.` : ""}`
                : `preview only, ${formatCount(cleanup.planned.objects)} objects (${formatBytes(cleanup.planned.bytes)}) would have gone. Nightly cleanups only preview until you press Run cleanup now once; after that they delete every night.`}
            </p>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <Micro className="mb-2">Growth</Micro>
            <GrowthLine history={data.history} />
            <p className="mt-2 text-[12.5px] leading-5 text-ink-secondary">
              {outlook?.alreadyOverFreeTier
                ? "Already over R2's free 10 GB: everything above it is billed."
                : outlook?.freeTierExceededAt
                  ? `At this rate the free 10 GB runs out around ${day(outlook.freeTierExceededAt)}.`
                  : "Not growing at the moment, so no date for leaving the free 10 GB."}
            </p>
          </div>
          {outlook && (
            <div>
              <Micro className="mb-2">Money to keep ready (storage, per month)</Micro>
              <table className="w-full text-[13px]">
                <tbody className="divide-y divide-line">
                  <tr>
                    <td className="py-1.5 text-ink">Now</td>
                    <td className="py-1.5 text-right tabular-nums text-ink-secondary">{total ? formatBytes(total.bytes) : "-"}</td>
                    <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{formatUsd(outlook.cost.currentMonthlyUsd)}</td>
                  </tr>
                  {(
                    [
                      ["In 30 days", outlook.cost.in30DaysBytes, outlook.cost.in30DaysUsd],
                      ["In 90 days", outlook.cost.in90DaysBytes, outlook.cost.in90DaysUsd],
                    ] as const
                  ).map(([label, bytes, usd]) => (
                    <tr key={label}>
                      <td className="py-1.5 text-ink">{label}, at this rate</td>
                      <td className="py-1.5 text-right tabular-nums text-ink-secondary">{bytes === null ? "-" : formatBytes(bytes)}</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{usd === null ? "-" : formatUsd(usd)}</td>
                    </tr>
                  ))}
                  {outlook.cost.at.map((p) => (
                    <tr key={p.gb}>
                      <td className="py-1.5 text-ink">At {p.gb} GB</td>
                      <td className="py-1.5 text-right tabular-nums text-ink-secondary">{p.gb} GB</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{formatUsd(p.usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11.5px] leading-4 text-ink-faint">
                Cloudflare R2 Standard: first 10 GB-month free, then ${outlook.cost.pricePerGbNow} per GB-month, $0.0185 from
                March 15, 2027 (the fixed sizes use that rate). Operations stay inside the free 1 million Class A and 10
                million Class B a month; deletes are free. GB here is 10^9 bytes. Prices from developers.cloudflare.com/r2/pricing,
                checked {R2_PRICING_CHECKED}.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

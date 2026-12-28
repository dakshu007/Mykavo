import { serverLevels, type HealthLevel, type ServerHealth } from "@mykavo/shared/server-health";
import { formatBytes } from "@/lib/usage/format";
import { humanAge } from "@/components/dashboard/worker-status";
import { cn } from "@/lib/utils";

/**
 * Admin > All usage > Scan server: is the Oracle machine that runs every scan
 * full, short of memory, busy or slow? The worker records it hourly
 * (apps/worker/src/server-health.ts); this only reads that row.
 *
 * Three meters because each figure is a share of a fixed whole, coloured only
 * when it needs attention, always with the word beside the colour.
 */

const LEVEL: Record<HealthLevel, { word: string; bar: string; text: string }> = {
  good: { word: "Fine", bar: "bg-accent", text: "text-success-strong" },
  watch: { word: "Getting full", bar: "bg-warning", text: "text-warning-strong" },
  high: { word: "Needs attention", bar: "bg-critical", text: "text-critical-strong" },
};

/** Older than this and the numbers no longer describe the server today. */
const STALE_MINUTES = 150;

function Meter({ label, share, level, busyWord, value, note }: {
  label: string;
  share: number;
  level: HealthLevel;
  busyWord?: string;
  value: string;
  note: string;
}) {
  const look = LEVEL[level];
  const percent = Math.round(Math.min(1, share) * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-medium text-ink">{label}</h3>
        <span className={cn("text-[12px] font-medium", look.text)}>{level === "watch" && busyWord ? busyWord : look.word}</span>
      </div>
      <p className="mt-1 text-[20px] font-semibold tracking-tight tabular-nums text-ink">{value}</p>
      <div
        className="mt-2 h-2.5 rounded-full bg-surface"
        role="meter"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={`${percent}%, ${value}`}
      >
        <span className={cn("block h-full rounded-full", look.bar)} style={{ width: `${Math.max(1, percent)}%` }} />
      </div>
      <p className="mt-2 text-[12px] leading-5 text-ink-secondary">{note}</p>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 bg-card px-4 py-3">
      <dt className="text-[11.5px] leading-4 text-ink-secondary">{label}</dt>
      <dd className="order-first text-[17px] font-semibold tracking-tight tabular-nums text-ink">{value}</dd>
    </div>
  );
}

const rate = (bps: number | null) => (bps === null ? "Not measured" : `${formatBytes(bps)}/s`);

export function ServerPanel({ health, now }: { health: ServerHealth | null; now: Date }) {
  if (!health) {
    return (
      <section aria-labelledby="server-heading" className="rounded-2xl border border-line bg-card p-5">
        <h2 id="server-heading" className="text-[17px] font-semibold tracking-tight text-ink">Scan server</h2>
        <p className="mt-1 text-[13px] text-ink-secondary">No reading yet. The worker records one an hour.</p>
      </section>
    );
  }

  const levels = serverLevels(health);
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(health.at)) / 60_000));
  const { disk, memory, worker, speed, data } = health;
  const days = Math.floor(health.uptimeSeconds / 86_400);
  const load = health.load[2];

  return (
    <section aria-labelledby="server-heading" className="rounded-2xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="server-heading" className="text-[17px] font-semibold tracking-tight text-ink">Scan server</h2>
        <p className={cn("text-[12.5px]", minutes > STALE_MINUTES ? "font-medium text-warning-strong" : "text-ink-secondary")}>
          {minutes > STALE_MINUTES ? "Old reading: " : "Read "}
          {humanAge(minutes)}
        </p>
      </div>

      <div className="mt-4 grid gap-6 md:grid-cols-3">
        <Meter
          label="Disk"
          share={disk.total ? disk.used / disk.total : 0}
          level={levels.disk}
          value={`${formatBytes(disk.used)} of ${formatBytes(disk.total)}`}
          note={`${formatBytes(disk.free)} free. Database backups ${formatBytes(data.backups)}, saved page text ${formatBytes(data.pageText)}.`}
        />
        <Meter
          label="Memory"
          share={memory.total ? memory.used / memory.total : 0}
          level={levels.memory}
          value={`${formatBytes(memory.used)} of ${formatBytes(memory.total)}`}
          note={
            worker.used === null
              ? `${formatBytes(memory.available)} free.`
              : `${formatBytes(memory.available)} free. The scan worker uses ${formatBytes(worker.used)}${worker.limit === null ? "" : ` of its ${formatBytes(worker.limit)} cap`}.`
          }
        />
        <Meter
          label="Processor"
          share={load / health.cores}
          level={levels.cpu}
          busyWord="Busy"
          value={`${Math.round((load / health.cores) * 100)}% busy`}
          note={`Average over 15 minutes, ${health.cores} ${health.cores === 1 ? "core" : "cores"}.${health.cpuBusy === null ? "" : ` ${Math.round(health.cpuBusy * 100)}% at the last reading.`} Running for ${days} ${days === 1 ? "day" : "days"}.`}
        />
      </div>

      {speed && (
        <>
          <h3 className="mt-6 text-[13px] font-medium text-ink">
            Speed test <span className="font-normal text-ink-secondary">once a day, {humanAge(Math.max(0, Math.round((now.getTime() - Date.parse(speed.at)) / 60_000)))}</span>
          </h3>
          <dl className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
            <Fact label="Internet download" value={rate(speed.downloadBps)} />
            <Fact label="Disk write" value={rate(speed.diskWriteBps)} />
            <Fact label="Processor, one core" value={rate(speed.hashBps)} />
            <Fact
              label="Database reply"
              value={speed.databaseMs === null ? "Not measured" : `${speed.databaseMs < 10 ? speed.databaseMs.toFixed(1) : Math.round(speed.databaseMs)} ms`}
            />
          </dl>
        </>
      )}
    </section>
  );
}

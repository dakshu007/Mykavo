/**
 * The scan server's own vital signs: disk, memory, processor and speed.
 *
 * The worker reads them from the machine it runs on (apps/worker/src/
 * server-health.ts) and stores the newest reading in one app_setting row;
 * Admin > All usage shows it. This file is the pure half: parsing what Linux
 * reports, judging it, and the shape of the stored row.
 */

import { z } from "zod";

export const SERVER_HEALTH_SETTING = "server.health";
/** One reading an hour, a week of them. */
export const SERVER_HEALTH_HISTORY = 24 * 7;

/** Where a figure stops being fine. One place, so page and alarm agree. */
export const SERVER_LIMITS = {
  diskWatch: 0.75,
  diskHigh: 0.9,
  memoryWatch: 0.8,
  memoryHigh: 0.92,
  /** Average share of all cores over the last 15 minutes. */
  cpuWatch: 0.8,
  cpuHigh: 1.5,
} as const;

const bytes = z.number().nonnegative();
const nullableBytes = bytes.nullable();

export const serverSpeedSchema = z.object({
  at: z.string(),
  /** Sequential write to the data disk, flushed to it, bytes a second. */
  diskWriteBps: nullableBytes,
  /** SHA-256 on one core, bytes a second. */
  hashBps: nullableBytes,
  /** Download from the internet, bytes a second. */
  downloadBps: nullableBytes,
  /** Median round trip to the database, milliseconds. */
  databaseMs: z.number().nonnegative().nullable(),
});
export type ServerSpeed = z.infer<typeof serverSpeedSchema>;

export const serverHealthSchema = z.object({
  version: z.literal(1),
  at: z.string(),
  cores: z.number().int().positive(),
  arch: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  disk: z.object({ total: bytes, used: bytes, free: bytes }),
  memory: z.object({ total: bytes, used: bytes, available: bytes }),
  /** The worker's own container: what it uses, and the cap compose.yml sets. */
  worker: z.object({ used: nullableBytes, limit: nullableBytes }),
  /** Busy share of all cores while sampled (0 to 1), and load averages. */
  cpuBusy: z.number().min(0).max(1).nullable(),
  load: z.tuple([z.number(), z.number(), z.number()]),
  /** What MyKavo itself keeps on that disk. */
  data: z.object({ backups: bytes, pageText: bytes }),
  speed: serverSpeedSchema.nullable(),
  history: z
    .array(z.object({ at: z.string(), disk: z.number(), memory: z.number(), cpu: z.number().nullable() }))
    .max(SERVER_HEALTH_HISTORY),
});
export type ServerHealth = z.infer<typeof serverHealthSchema>;

export function parseServerHealth(value: unknown): ServerHealth | null {
  const parsed = serverHealthSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Total and available memory from /proc/meminfo, in bytes. */
export function parseMeminfo(text: string): { total: number; available: number } | null {
  const kb = (name: string) => {
    const m = new RegExp(`^${name}:\\s+(\\d+) kB`, "m").exec(text);
    return m ? Number(m[1]) * 1024 : null;
  };
  const total = kb("MemTotal");
  const available = kb("MemAvailable");
  return total && available !== null ? { total, available: Math.min(available, total) } : null;
}

/** Busy and total ticks from the first line of /proc/stat. */
export function parseCpuTicks(text: string): { busy: number; total: number } | null {
  const line = /^cpu\s+([\d ]+)/m.exec(text)?.[1];
  if (!line) return null;
  // user nice system idle iowait irq softirq steal; guest time is in user already.
  const t = line.trim().split(/\s+/).slice(0, 8).map(Number);
  if (t.length < 5 || t.some((n) => !Number.isFinite(n))) return null;
  const total = t.reduce((a, b) => a + b, 0);
  return { busy: total - t[3]! - t[4]!, total };
}

export function busyShare(
  before: { busy: number; total: number } | null,
  after: { busy: number; total: number } | null,
): number | null {
  if (!before || !after || after.total <= before.total) return null;
  return Math.min(1, Math.max(0, (after.busy - before.busy) / (after.total - before.total)));
}

/**
 * Memory a container really needs: what it holds minus file cache the kernel
 * hands back on demand. Counting that cache would make a healthy worker look
 * full after every backup. cgroup v2 files.
 */
export function containerMemory(current: string, stat: string): number | null {
  const held = Number(current.trim());
  if (!current.trim() || !Number.isFinite(held)) return null;
  const cache = Number(/^inactive_file (\d+)/m.exec(stat)?.[1] ?? 0);
  return Math.max(0, held - cache);
}

/** cgroup's memory.max is a number, or the word "max" for no cap. */
export function containerLimit(max: string): number | null {
  const n = Number(max.trim());
  return max.trim() && Number.isFinite(n) ? n : null;
}

export type HealthLevel = "good" | "watch" | "high";

function level(value: number, watch: number, high: number): HealthLevel {
  return value >= high ? "high" : value >= watch ? "watch" : "good";
}

export function serverLevels(h: Pick<ServerHealth, "disk" | "memory" | "load" | "cores">): {
  disk: HealthLevel;
  memory: HealthLevel;
  cpu: HealthLevel;
} {
  return {
    disk: level(h.disk.total ? h.disk.used / h.disk.total : 0, SERVER_LIMITS.diskWatch, SERVER_LIMITS.diskHigh),
    memory: level(
      h.memory.total ? h.memory.used / h.memory.total : 0,
      SERVER_LIMITS.memoryWatch,
      SERVER_LIMITS.memoryHigh,
    ),
    cpu: level(h.load[2] / h.cores, SERVER_LIMITS.cpuWatch, SERVER_LIMITS.cpuHigh),
  };
}

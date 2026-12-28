/**
 * Records how the scan server itself is doing, for Admin > All usage: disk,
 * memory and processor once an hour, and a short speed test once a day.
 *
 * Read from inside the container, which is enough: /proc/meminfo, /proc/stat
 * and the load averages describe the whole machine, and /data sits on the
 * server's own disk. No login to the server and no extra program needed.
 *
 * A plain interval, not a pg-boss schedule, for the same reason as the
 * egress sampler: nothing here is worth waking a queue for. Every probe fails
 * soft; monitoring must never depend on this.
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readdir, readFile, rm, stat, statfs } from "node:fs/promises";
import { arch, availableParallelism, loadavg, uptime } from "node:os";
import { join } from "node:path";
import { Prisma, prisma } from "@mykavo/database";
import {
  busyShare,
  containerLimit,
  containerMemory,
  parseCpuTicks,
  parseMeminfo,
  parseServerHealth,
  SERVER_HEALTH_HISTORY,
  SERVER_HEALTH_SETTING,
  serverLevels,
  type ServerHealth,
  type ServerSpeed,
} from "@mykavo/shared";
import { logger } from "./logger";

const DATA_DIR = process.env.WORKER_DATA_DIR ?? "/data";
const FIRST_RUN_MS = 45_000;
const INTERVAL_MS = 60 * 60 * 1000;
const CPU_SAMPLE_MS = 10_000;
const SPEED_EVERY_MS = 23 * 60 * 60 * 1000;

const MB = 1024 * 1024;
const WRITE_MB = 64;
const HASH_MB = 128;
const DOWNLOAD_BYTES = 25_000_000;
/** Cloudflare's public speed test file: random bytes, nothing sent. */
const DOWNLOAD_URL = `https://speed.cloudflare.com/__down?bytes=${DOWNLOAD_BYTES}`;

const read = (path: string) => readFile(path, "utf8").catch(() => "");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Bytes under a folder. Missing folder: 0. */
async function folderBytes(dir: string): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += await folderBytes(path);
    else if (entry.isFile()) total += await stat(path).then((s) => s.size, () => 0);
  }
  return total;
}

/** One measurement; null when it cannot be taken. */
async function measure(what: string, run: () => Promise<number>): Promise<number | null> {
  try {
    const value = await run();
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch (err) {
    logger.warn("server speed test part failed", { what, error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

const perSecond = (amount: number, startedAt: number) => amount / ((performance.now() - startedAt) / 1000);

async function diskWrite(): Promise<number> {
  await mkdir(DATA_DIR, { recursive: true });
  const path = join(DATA_DIR, `.speedtest-${process.pid}`);
  // Random bytes: a disk that compresses would otherwise flatter itself.
  const block = randomBytes(MB);
  const file = await open(path, "w");
  try {
    const started = performance.now();
    for (let i = 0; i < WRITE_MB; i++) await file.write(block);
    await file.sync(); // Without this it measures memory, not the disk.
    return perSecond(WRITE_MB * MB, started);
  } finally {
    await file.close();
    await rm(path, { force: true });
  }
}

async function hashing(): Promise<number> {
  const block = randomBytes(MB);
  const hash = createHash("sha256");
  let spent = 0;
  for (let i = 0; i < HASH_MB; i++) {
    const started = performance.now();
    hash.update(block);
    spent += performance.now() - started;
    if (i % 8 === 7) await wait(0); // Never hold up running scans.
  }
  hash.digest();
  return (HASH_MB * MB) / (spent / 1000);
}

async function download(): Promise<number> {
  const res = await fetch(DOWNLOAD_URL, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const started = performance.now();
  let got = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) got += chunk.byteLength;
  if (got < DOWNLOAD_BYTES / 2) throw new Error("incomplete download");
  return perSecond(got, started);
}

async function databaseRoundTrip(): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < 7; i++) {
    const started = performance.now();
    await prisma.$queryRaw`SELECT 1`;
    times.push(performance.now() - started);
  }
  return times.sort((a, b) => a - b)[3]!;
}

/** One after the other, so no part slows another down. */
async function speedTest(): Promise<ServerSpeed> {
  const databaseMs = await measure("database", databaseRoundTrip);
  const hashBps = await measure("processor", hashing);
  const diskWriteBps = await measure("disk", diskWrite);
  const downloadBps = await measure("download", download);
  return { at: new Date().toISOString(), diskWriteBps, hashBps, downloadBps, databaseMs };
}

export async function readServerHealth(previous: ServerHealth | null, now = new Date()): Promise<ServerHealth | null> {
  const memory = parseMeminfo(await read("/proc/meminfo"));
  const fs = await statfs(DATA_DIR).catch(() => null);
  if (!memory || !fs) return null; // Not the Linux server (a laptop, say).

  const before = parseCpuTicks(await read("/proc/stat"));
  await wait(CPU_SAMPLE_MS);
  const cpuBusy = busyShare(before, parseCpuTicks(await read("/proc/stat")));

  const [current, memStat, max, backups, pageText] = await Promise.all([
    read("/sys/fs/cgroup/memory.current"),
    read("/sys/fs/cgroup/memory.stat"),
    read("/sys/fs/cgroup/memory.max"),
    folderBytes(join(DATA_DIR, "backups")),
    folderBytes(join(DATA_DIR, "text")),
  ]);

  // As `df` counts: "free" is what programs may still use, so the few
  // percent Linux keeps back for itself counts as neither.
  const free = fs.bavail * fs.bsize;
  const used = (fs.blocks - fs.bfree) * fs.bsize;
  const disk = { total: used + free, used, free };

  const lastSpeed = previous?.speed ?? null;
  const speedDue = !lastSpeed || now.getTime() - Date.parse(lastSpeed.at) > SPEED_EVERY_MS;
  const [l1 = 0, l5 = 0, l15 = 0] = loadavg();
  const memoryUsed = memory.total - memory.available;
  const round = (n: number) => Math.round(n * 1000) / 1000;

  return {
    version: 1,
    at: now.toISOString(),
    cores: availableParallelism(),
    arch: arch(),
    uptimeSeconds: Math.round(uptime()),
    disk,
    memory: { total: memory.total, used: memoryUsed, available: memory.available },
    worker: { used: containerMemory(current, memStat), limit: containerLimit(max) },
    cpuBusy,
    load: [round(l1), round(l5), round(l15)],
    data: { backups, pageText },
    speed: speedDue ? await speedTest() : lastSpeed,
    history: [
      ...(previous?.history ?? []),
      {
        at: now.toISOString(),
        disk: round(disk.total ? used / disk.total : 0),
        memory: round(memoryUsed / memory.total),
        cpu: cpuBusy === null ? null : round(cpuBusy),
      },
    ].slice(-SERVER_HEALTH_HISTORY),
  };
}

async function recordOnce(): Promise<void> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SERVER_HEALTH_SETTING } });
    const health = await readServerHealth(parseServerHealth(row?.value));
    if (!health) return;
    const value = health as unknown as Prisma.InputJsonValue;
    await prisma.appSetting.upsert({
      where: { key: SERVER_HEALTH_SETTING },
      create: { key: SERVER_HEALTH_SETTING, value, updatedBy: "worker" },
      update: { value, updatedBy: "worker" },
    });
    // A full disk stops everything at once: scans, backups, deploys.
    if (serverLevels(health).disk === "high") {
      logger.error("scan server disk is almost full", { usedShare: Math.round((health.disk.used / health.disk.total) * 100) });
    }
  } catch (err) {
    logger.warn("server health not recorded", { error: err instanceof Error ? err.message : String(err) });
  }
}

export function startServerHealth(): () => void {
  const first = setTimeout(() => void recordOnce(), FIRST_RUN_MS);
  const every = setInterval(() => void recordOnce(), INTERVAL_MS);
  return () => {
    clearTimeout(first);
    clearInterval(every);
  };
}

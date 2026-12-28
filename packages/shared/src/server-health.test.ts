import { describe, expect, it } from "vitest";
import {
  busyShare,
  containerLimit,
  containerMemory,
  parseCpuTicks,
  parseMeminfo,
  parseServerHealth,
  serverLevels,
} from "./server-health";

const GB = 1024 ** 3;

describe("server health", () => {
  it("reads total and available memory", () => {
    const text = "MemTotal:       12250000 kB\nMemFree:          200000 kB\nMemAvailable:    9800000 kB\n";
    expect(parseMeminfo(text)).toEqual({ total: 12250000 * 1024, available: 9800000 * 1024 });
    expect(parseMeminfo("nothing here")).toBeNull();
  });

  it("works out how busy the processor was between two readings", () => {
    const a = parseCpuTicks("cpu  100 0 100 700 100 0 0 0 0 0\ncpu0 1 2 3\n");
    const b = parseCpuTicks("cpu  150 0 150 750 150 0 0 0 0 0\n");
    expect(a).toEqual({ busy: 200, total: 1000 });
    expect(busyShare(a, b)).toBeCloseTo(0.5);
    expect(busyShare(a, a)).toBeNull();
    expect(busyShare(null, b)).toBeNull();
    expect(parseCpuTicks("intr 5")).toBeNull();
  });

  it("leaves reclaimable file cache out of the worker's memory", () => {
    expect(containerMemory("1000\n", "anon 500\ninactive_file 300\n")).toBe(700);
    expect(containerMemory("1000", "")).toBe(1000);
    expect(containerMemory("", "")).toBeNull();
    expect(containerLimit("4294967296\n")).toBe(4 * GB);
    expect(containerLimit("max\n")).toBeNull();
  });

  it("judges each figure", () => {
    const h = (disk: number, mem: number, load: number) => ({
      disk: { total: 100, used: disk, free: 100 - disk },
      memory: { total: 100, used: mem, available: 100 - mem },
      load: [0, 0, load] as [number, number, number],
      cores: 2,
    });
    expect(serverLevels(h(40, 30, 0.4))).toEqual({ disk: "good", memory: "good", cpu: "good" });
    expect(serverLevels(h(75, 85, 1.7))).toEqual({ disk: "watch", memory: "watch", cpu: "watch" });
    expect(serverLevels(h(90, 95, 3.2))).toEqual({ disk: "high", memory: "high", cpu: "high" });
  });

  it("ignores a stored row it does not understand", () => {
    expect(parseServerHealth(undefined)).toBeNull();
    expect(parseServerHealth({ version: 2 })).toBeNull();
  });
});

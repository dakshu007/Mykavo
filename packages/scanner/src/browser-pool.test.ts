import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sandboxReason } from "./browser-pool";

describe("sandboxReason", () => {
  it("finds the line that says why Chromium did not start", () => {
    const message = [
      "browserType.launch: Target page, context or browser has been closed",
      "Browser logs:",
      "<launching> /ms-playwright/chrome --headless",
      '[pid=11][err] Check failed: sys_chroot("/proc/self/fdinfo/") == 0',
      "[pid=11][err] Received signal 6",
    ].join("\n");
    expect(sandboxReason(message)).toBe('Check failed: sys_chroot("/proc/self/fdinfo/") == 0');
  });

  it("falls back to the first line, and never returns nothing", () => {
    expect(sandboxReason("Executable doesn't exist\nmore")).toBe("Executable doesn't exist");
    expect(sandboxReason("")).toBe("no reason given");
  });
});

describe("the worker's seccomp profile", () => {
  it("lets Chromium build its sandbox without any capability", () => {
    const path = join(__dirname, "../../../infra/worker/seccomp.json");
    const profile = JSON.parse(readFileSync(path, "utf8")) as {
      syscalls: Array<{ names: string[]; action: string; args: unknown[] | null; includes: object }>;
    };
    const free = profile.syscalls
      .filter((r) => r.action === "SCMP_ACT_ALLOW" && !r.args?.length && Object.keys(r.includes).length === 0)
      .flatMap((r) => r.names);
    expect(free).toEqual(expect.arrayContaining(["clone", "unshare", "setns", "chroot"]));
  });
});

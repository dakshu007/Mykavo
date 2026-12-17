/**
 * Sends crash reports to MyKavo so a crash on a phone can be seen and fixed
 * without anyone having to screenshot it.
 *
 * Reports go to POST /api/mobile/crash, which only writes them to the server
 * log. Nothing personal is sent: the error message and stack, the screen, the
 * app version and the OS. Every send is best effort: it never throws, never
 * blocks the UI, and gives up after a few seconds.
 */

import Constants from "expo-constants";
import { Platform } from "react-native";

import { API_BASE } from "./auth";

export type CrashKind = "fatal" | "interrupted" | "render" | "native";

export interface CrashReport {
  kind: CrashKind;
  message: string;
  stack: string;
  at?: string;
  screen?: string;
  /** Recent screens and actions, oldest first. */
  trail?: string[];
}

/** The body the server accepts, trimmed to its limits. */
export function crashReportBody(report: CrashReport): Record<string, string | string[]> {
  const body: Record<string, string | string[]> = {
    kind: report.kind,
    message: report.message.slice(0, 400),
    stack: report.stack.slice(0, 4_000),
    appVersion: String(Constants.expoConfig?.version ?? "0"),
    os: `${Platform.OS} ${String(Platform.Version)}`.slice(0, 40),
  };
  if (report.at) body.at = report.at.slice(0, 40);
  if (report.screen) body.screen = report.screen.slice(0, 120);
  if (report.trail?.length) body.trail = report.trail.slice(-30).map((t) => t.slice(0, 160));
  return body;
}

/** Fire and forget. Safe to call from anywhere, including error screens. */
export function sendCrashReport(report: CrashReport): void {
  if (Platform.OS === "web") return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    void fetch(`${API_BASE}/api/mobile/crash`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-MyKavo-Client": `${Platform.OS}/${String(Constants.expoConfig?.version ?? "0")}`,
      },
      body: JSON.stringify(crashReportBody(report)),
      signal: controller.signal,
    })
      .catch(() => undefined)
      .finally(() => clearTimeout(timer));
  } catch {
    // Reporting must never cause a second crash.
  }
}

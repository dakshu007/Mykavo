import { after } from "next/server";
import { createErrorReporter, errorAlarmDsn, type ErrorReporter } from "@mykavo/shared/error-reporter";
import { setErrorSink } from "./logger";

/**
 * The website's error alarm: what breaks here reaches Sentry, cleaned first
 * (packages/shared/src/error-report.ts). Setup and privacy: docs/OPERATIONS.md.
 */
let reporter: ErrorReporter | null = null;

export function startErrorAlarm(env: Record<string, string | undefined> = process.env): void {
  const dsn = errorAlarmDsn("web", env);
  if (!dsn) return;
  const alarm = createErrorReporter({ dsn, release: process.env.APP_RELEASE });
  reporter = alarm;
  setErrorSink((message, context, error) => {
    alarm.report(message, context, error);
    // A serverless function may be frozen as soon as it has answered: ask for
    // the moment it takes to send. Outside a request there is nothing to wait for.
    try {
      after(() => alarm.flush());
    } catch {
      void alarm.flush();
    }
  });
}

/**
 * Not worth waking anyone: a visitor who left mid-answer, or a browser (often
 * a bot) calling an action of an older release.
 */
const EXPECTED = /^aborted$|ECONNRESET|ResponseAborted|The operation was aborted|Failed to find Server Action/i;

export function isExpectedRequestError(error: unknown): boolean {
  const e = error as { message?: unknown; name?: unknown; code?: unknown } | null;
  return EXPECTED.test(String(e?.message ?? error)) || e?.name === "ResponseAborted" || e?.code === "ECONNRESET";
}

export async function reportRequestError(error: unknown, method: string, route: string): Promise<void> {
  if (!reporter || isExpectedRequestError(error)) return;
  reporter.report(`request failed: ${method} ${route}`, { method, route }, error);
  await reporter.flush();
}

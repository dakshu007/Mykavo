import { isOurFault } from "@mykavo/shared/error-report";
import { createErrorReporter, errorAlarmDsn, type ErrorReporter } from "@mykavo/shared/error-reporter";
import { logger, setErrorSink } from "./logger";

/**
 * The worker's error alarm: every logged error that is our own fault goes to
 * Sentry, cleaned (packages/shared/src/error-report.ts). See docs/OPERATIONS.md.
 */
let reporter: ErrorReporter | null = null;

export function startErrorAlarm(env: Record<string, string | undefined> = process.env): void {
  const dsn = errorAlarmDsn("worker", env);
  if (!dsn) return;
  reporter = createErrorReporter({ dsn });
  setErrorSink((message, context, error) => {
    if (isOurFault(message, context)) reporter?.report(message, context, error);
  });
  // Recorded, then the process ends exactly as it does without this: Docker
  // starts a clean one. Carrying on after an unknown error is not safe.
  for (const kind of ["uncaughtException", "unhandledRejection"] as const) {
    process.on(kind, (err: unknown) => {
      logger.error(kind === "uncaughtException" ? "worker crashed" : "worker crashed: unhandled promise", {}, err);
      void flushErrorAlarm().finally(() => process.exit(1));
    });
  }
  logger.info("error alarm on");
}

export async function flushErrorAlarm(): Promise<void> {
  await reporter?.flush(3_000);
}

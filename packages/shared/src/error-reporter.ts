/**
 * Sends error reports to Sentry. Server only (website functions and worker).
 *
 * Built on @sentry/core with no integrations: it hooks into nothing, watches
 * nothing and sends only the events made here from error-report.ts. The full
 * SDK sends request bodies, headers and variables by default, and adds tens
 * of megabytes to the website's functions.
 */
import { createStackParser, createTransport, type Event } from "@sentry/core";
import { nodeStackLineParser, ServerRuntimeClient } from "@sentry/core/server";
import { createThrottle, toErrorReport, type ReportContext } from "./error-report";

export interface ErrorReporterOptions {
  dsn: string;
  /** The commit that is running, when known. */
  release?: string;
  /** Replaces the network in tests. */
  send?: (url: string, body: string | Uint8Array, headers: Record<string, string>) => Promise<number>;
}

export interface ErrorReporter {
  report(message: string, context?: ReportContext, error?: unknown): void;
  /** Waits for reports on their way out. Never throws. */
  flush(timeoutMs?: number): Promise<void>;
}

const parseStack = createStackParser(nodeStackLineParser());

async function post(url: string, body: string | Uint8Array, headers: Record<string, string>): Promise<number> {
  const res = await fetch(url, { method: "POST", body: body as BodyInit, headers, signal: AbortSignal.timeout(5_000) });
  await res.body?.cancel().catch(() => undefined);
  return res.status;
}

export function createErrorReporter(opts: ErrorReporterOptions): ErrorReporter {
  const send = opts.send ?? post;
  const allow = createThrottle({ perKey: 5, total: 60, windowMs: 10 * 60_000 });
  const client = new ServerRuntimeClient({
    dsn: opts.dsn,
    environment: "production",
    release: opts.release || undefined,
    platform: "node",
    integrations: [],
    stackParser: parseStack,
    sendClientReports: false,
    transport: (o) =>
      createTransport(o, async (request) => ({
        statusCode: await send(o.url, request.body, { "content-type": "application/x-sentry-envelope", ...o.headers }),
      })),
  });

  return {
    report(message, context = {}, error) {
      try {
        const r = toErrorReport(message, context, error);
        if (!allow(r.groupKey.join("|"))) return;
        const event: Event = {
          level: "error",
          fingerprint: r.groupKey,
          exception: {
            values: [
              { type: r.title, value: r.value, stacktrace: r.stack ? { frames: parseStack(r.stack) } : undefined },
            ],
          },
          extra: r.details,
          tags: typeof r.details.app === "string" ? { app: r.details.app } : undefined,
        };
        client.captureEvent(event);
      } catch {
        // The alarm must never break what it watches.
      }
    },
    async flush(timeoutMs = 2_000) {
      try {
        await client.flush(timeoutMs);
      } catch {
        // Nothing to do: the error is in our own logs either way.
      }
    },
  };
}

/**
 * Where reports go. A DSN is an address, not a key: it can only receive
 * reports, never read them, and Sentry's docs place it in the code. Replace
 * it with SENTRY_DSN, or turn the alarm off with SENTRY_DSN=off.
 */
export const ERROR_ALARM = {
  web: "https://2db34278eba98fac4ae2698968c0997e@o4512670702829568.ingest.us.sentry.io/4512674981871616",
  worker: "https://e437570aff0e38e47ba1ab1cefbba240@o4512670702829568.ingest.us.sentry.io/4512674984165376",
} as const;

/** Only the real site reports: never a laptop, a test run or a build. */
export function errorAlarmDsn(app: keyof typeof ERROR_ALARM, env: Record<string, string | undefined>): string | null {
  if (env.SENTRY_DSN === "off") return null;
  if (env.NODE_ENV !== "production" || env.CI) return null;
  if (!/^https:\/\/(?:www\.)?mykavo\.app\/?$/.test(env.APP_URL ?? "")) return null;
  return env.SENTRY_DSN || ERROR_ALARM[app];
}

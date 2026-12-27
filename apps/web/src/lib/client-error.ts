/**
 * Reports a browser error to our own server, which cleans it and passes it to
 * the error alarm (app/api/client-error). Nothing from Sentry is loaded in
 * the browser and the browser never talks to it.
 */
import { isBrowserNoise } from "@mykavo/shared/error-report";

const MAX_PER_PAGE = 5;
let sent = 0;
const seen = new Set<string>();

export type ClientErrorKind = "error" | "promise" | "page" | "kavo";

export function reportClientError(kind: ClientErrorKind, error: unknown): void {
  try {
    const e = error as { name?: unknown; message?: unknown; stack?: unknown; digest?: unknown } | null;
    // A server error is reported where it happened; here it is only a number.
    if (typeof e?.digest === "string") return;
    const name = typeof e?.name === "string" ? e.name : "";
    const message = typeof e?.message === "string" ? e.message : String(error);
    const stack = typeof e?.stack === "string" ? e.stack : "";
    if (isBrowserNoise(`${name} ${message}`.trim(), stack)) return;
    const key = `${kind}|${message}`;
    if (sent >= MAX_PER_PAGE || seen.has(key)) return;
    seen.add(key);
    sent += 1;
    void fetch("/api/client-error", {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind,
        name: name.slice(0, 80),
        message: message.slice(0, 1_000),
        stack: stack.slice(0, 6_000),
        path: window.location.pathname.slice(0, 300),
      }),
    }).catch(() => undefined);
  } catch {
    // Reporting an error must never cause one.
  }
}

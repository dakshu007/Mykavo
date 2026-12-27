/**
 * What MyKavo tells its error alarm (Sentry) when something of ours breaks.
 *
 * WHY A FILTER AND NOT A SETTING: an error message can carry anything the
 * code was holding, such as a customer's address, a page's text or a query's
 * values. So nothing is sent as it came. The message is cleaned here, only
 * known-safe details travel with it, and headers, cookies, request bodies,
 * variables, chat messages and page content are never read at all.
 */

export type ReportContext = Record<string, unknown>;

export interface ErrorReport {
  /** What was being done, in our words: "ask: apply failed". Used as the title. */
  title: string;
  /** The cleaned error text. */
  value: string;
  /** Error stack in V8 form, cleaned. Null when there is none. */
  stack: string | null;
  /** Safe details only: ids, counts and codes. */
  details: Record<string, string | number | boolean>;
  /** Reports with the same key are one issue in Sentry. */
  groupKey: string[];
}

const MAX_VALUE = 500;
const MAX_STACK = 8_000;

/** Text details that are ours (codes and names from our own code). */
const SAFE_TEXT_KEYS = new Set([
  "code", "status", "step", "stage", "stop", "kind", "tool", "topic", "queue", "target",
  "changeType", "model", "plan", "feature", "screen", "appVersion", "os", "route", "method", "app",
]);
const ID_KEY = /(?:^id|Id)$/;
const ID_VALUE = /^[A-Za-z0-9_-]{1,64}$/;

/** Every address that is not ours becomes "[address]": customers' sites are their business. */
const URL_RE = /\b(?:https?|wss?|postgres(?:ql)?):\/\/[^\s"'<>)\]]+/gi;
const OWN_HOST = /^(?:[a-z0-9-]+\.)?mykavo\.app$/i;

function cleanUrl(raw: string): string {
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || !OWN_HOST.test(url.hostname)) return "[address]";
    return `${url.origin}${url.pathname}`;
  } catch {
    return "[address]";
  }
}

/** Removes personal data, secrets and page content from a piece of text. */
export function scrubText(input: string, max = MAX_VALUE): string {
  // Bounded first, so a huge message cannot make the patterns below slow.
  let text = input.slice(0, 20_000);

  // Prisma prints the whole query, values included: keep its last line, the reason.
  if (/Invalid `[^`]*` invocation/.test(text)) {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    text = `Database query failed: ${lines.at(-1) ?? "no reason given"}`;
  }
  // Playwright adds a log that quotes the page.
  text = text.split(/\n?\s*(?:=+ logs =+|Call log:)/)[0] ?? "";

  text = text
    .replace(URL_RE, cleanUrl)
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [secret]")
    .replace(/\b(password|passwd|secret|token|api[_-]?key|authorization|cookie)\b(["']?\s*[:=]\s*)["']?[^\s"',;}]+/gi, "$1$2[secret]")
    // Keys have a prefix and a long tail: sk-ant-..., re_..., ghp_..., whsec_...
    .replace(/\b[A-Za-z]{2,8}[-_](?:[A-Za-z0-9]+[-_])*[A-Za-z0-9]{20,}\b/g, "[secret]")
    .replace(/\b[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9])/g, "[secret]")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[ip]")
    // "Unexpected token '<', "<!DOCTYPE "... is not valid JSON" quotes the reply.
    .replace(/"[^"]*"\.{3} is not valid JSON/g, '"[text]" is not valid JSON')
    .replace(/<[/!a-z][^>]*>/gi, "[html]")
    .replace(/(["'`])(?:(?!\1)[^\n]){60,}\1/g, "$1[text]$1");

  text = text.trim();
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

/** Firefox and Safari write "name@file:1:2"; the parser reads V8's form. */
function toV8Line(line: string): string {
  const m = /^\s*([^@\s]*)@(.+:\d+:\d+)$/.exec(line);
  if (m) return `    at ${m[1] || "<anonymous>"} (${m[2]})`;
  return line.replace(/\(address at /, "(");
}

/** The code locations of a stack, without its message (which is cleaned apart). */
export function cleanStack(stack: string | undefined | null): string | null {
  if (!stack) return null;
  const frames = stack
    .slice(0, 40_000)
    .split("\n")
    .map(toV8Line)
    .filter((line) => /^\s*at .+/.test(line))
    .map((line) => line.replace(/\?[^\s:)]*/g, "").slice(0, 300))
    .slice(0, 50);
  return frames.length > 0 ? ["Error", ...frames].join("\n").slice(0, MAX_STACK) : null;
}

function errorText(error: unknown): { name: string | null; text: string } {
  if (error instanceof Error || (typeof error === "object" && error !== null && "message" in error)) {
    const e = error as { name?: unknown; message?: unknown; cause?: unknown };
    const cause = e.cause as { message?: unknown; code?: unknown } | undefined;
    const why = cause ? String(cause.code ?? cause.message ?? "") : "";
    return {
      name: typeof e.name === "string" ? e.name.slice(0, 80) : null,
      text: `${String(e.message ?? "")}${why ? ` (cause: ${why})` : ""}`,
    };
  }
  return { name: null, text: error === undefined || error === null ? "" : String(error) };
}

function safeDetails(context: ReportContext): ErrorReport["details"] {
  const out: ErrorReport["details"] = {};
  for (const [key, value] of Object.entries(context)) {
    if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value !== "string" || !value) continue;
    else if (ID_KEY.test(key)) {
      if (ID_VALUE.test(value)) out[key] = value;
    } else if (SAFE_TEXT_KEYS.has(key)) out[key] = scrubText(value, 120);
  }
  return out;
}

/** Turns a logged failure into what may leave MyKavo. */
export function toErrorReport(message: string, context: ReportContext = {}, error?: unknown): ErrorReport {
  // Many callers log the text of the error instead of the error itself.
  const given = error ?? context.error ?? context.reason;
  const { name, text } = errorText(given);
  const title = scrubText(message, 160) || "Unnamed error";
  const value = [name && name !== "Error" ? `${name}: ` : "", scrubText(text)].join("").trim();
  return {
    title,
    value: value || "No further detail was logged.",
    stack: cleanStack((given as { stack?: string } | undefined)?.stack),
    details: safeDetails(context),
    groupKey: [title, name ?? "", String(context.code ?? "")],
  };
}

/**
 * Failures that are not ours: a customer's website that is down, slow or
 * refuses us is what MyKavo exists to notice, and is reported to them.
 */
const SITE_CODES = new Set(["UNSAFE_URL", "DNS_FAILURE", "NAVIGATION_TIMEOUT", "NAVIGATION_FAILED"]);
const SITE_MESSAGES = new Set(["page scan failed", "audit failed", "site audit failed"]);

export function isOurFault(message: string, context: ReportContext = {}): boolean {
  if (!SITE_MESSAGES.has(message)) return true;
  if (message === "page scan failed") return !SITE_CODES.has(String(context.code ?? ""));
  return context.code === "AUDIT_FAILED";
}

/** Browser errors that say nothing about MyKavo: extensions, lost connections, stopped requests. */
const BROWSER_NOISE =
  /(?:chrome|moz|safari-web)-extension:|ResizeObserver loop|^Script error\.?$|AbortError|The operation was aborted|The user aborted|Failed to fetch|Load failed|NetworkError when attempting|network connection was lost|Java object is gone|__gCrWeb|instantSearchSDK/i;

export function isBrowserNoise(message: string, stack?: string | null): boolean {
  return !message.trim() || BROWSER_NOISE.test(message) || /(?:chrome|moz|safari-web)-extension:/i.test(stack ?? "");
}

/**
 * At most `perKey` reports of one problem per window and `total` in all, so a
 * failure that repeats every second is one issue with a few examples, not a
 * flood. Kept in memory: each server copy counts for itself.
 */
export function createThrottle(opts: { perKey: number; total: number; windowMs: number }) {
  let started = 0;
  let all = 0;
  let counts = new Map<string, number>();
  return (key: string, now = Date.now()): boolean => {
    if (now - started >= opts.windowMs) {
      started = now;
      all = 0;
      counts = new Map();
    }
    const used = counts.get(key) ?? 0;
    if (used >= opts.perKey || all >= opts.total) return false;
    counts.set(key, used + 1);
    all += 1;
    return true;
  };
}

/**
 * Customer.io - the provider for MyKavo's optional mail, replacing Brevo.
 *
 * The automation itself (who gets what, and when) stays in MyKavo. Customer.io
 * only holds the designs and does the sending: MyKavo names a message, passes
 * the reader's real data, and Customer.io fills its template and delivers it.
 *
 * Alerts, passwords and everything else an account needs stay on Resend, so a
 * spam complaint about an optional email never costs an alert its inbox.
 *
 * Off until both values below are set, so this can ship before the key exists:
 *   CUSTOMERIO_API_TOKEN     a service account token that may send
 *   CUSTOMERIO_WORKSPACE_ID  the workspace the messages live in
 * Optional, for deleting and unsubscribing people there:
 *   CUSTOMERIO_SITE_ID, CUSTOMERIO_TRACK_API_KEY
 */

import type { EmailMessage, SendResult } from "./send";

type Env = Record<string, string | undefined>;

const API = "https://api.customer.io";
const TRACK = "https://track.customer.io";
const TIMEOUT_MS = 20_000;

/** The live messages in the MyKavo workspace. Designs are kept in packages/email/customerio. */
export const CUSTOMERIO_MESSAGES = {
  welcome: 2,
  first_website: 3,
  ask_kavo: 4,
  day3_stats: 5,
  day3_setup: 6,
  day6_android: 7,
  day10_offer: 8,
  custom: 9,
} as const;
export type CustomerIoMessageKey = keyof typeof CUSTOMERIO_MESSAGES;

export type CustomerIoValue = string | number | string[] | undefined;

/** One designed message: which template, its subject, and what fills it. */
export interface CustomerIoDesign {
  message: CustomerIoMessageKey;
  subject: string;
  data: Record<string, CustomerIoValue>;
}

export function customerIoConfigured(env: Env = process.env): boolean {
  return Boolean(env.CUSTOMERIO_API_TOKEN && env.CUSTOMERIO_WORKSPACE_ID);
}

/**
 * What to do when a send did not clearly work.
 *
 *   refused  Customer.io said no, or could not be reached at all. Nothing was
 *            sent, so the caller may use the backup sender.
 *   unknown  The request left but no clear answer came back. It may well have
 *            been delivered, so it must NOT be sent again.
 */
export type CustomerIoOutcome =
  | { kind: "accepted"; id?: string }
  | { kind: "refused"; error: string }
  | { kind: "unknown"; error: string };

/** Network failures that happen before a request can reach the server. */
const NEVER_LEFT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
/** Gateway answers: the request may have been handled behind them. */
const AMBIGUOUS_STATUS = new Set([502, 504]);

function networkCode(err: unknown): string {
  const cause = err instanceof Error ? (err.cause as { code?: unknown } | undefined) : undefined;
  return typeof cause?.code === "string" ? cause.code : "";
}

export async function customerIoSend(message: EmailMessage, env: Env = process.env): Promise<CustomerIoOutcome> {
  const to = message.to[0];
  if (!customerIoConfigured(env)) return { kind: "refused", error: "Customer.io is not configured" };
  if (!to || message.to.length !== 1) return { kind: "refused", error: "Customer.io sends to one person at a time" };

  const design = message.customerio;
  const from = env.CUSTOMERIO_FROM ?? env.EMAIL_FROM;
  if (!design && !from) return { kind: "refused", error: "CUSTOMERIO_FROM is not set" };

  const body = {
    to,
    identifiers: { email: to.trim().toLowerCase() },
    subject: design?.subject ?? message.subject,
    ...(design
      ? { transactional_message_id: CUSTOMERIO_MESSAGES[design.message], message_data: { ...design.data, subject: design.subject } }
      : { from, body: message.html, ...(message.text ? { body_plain: message.text } : {}) }),
    ...(message.headers ? { headers: message.headers } : {}),
    ...(message.replyTo ? { reply_to: message.replyTo } : {}),
    // Somebody who unsubscribed inside Customer.io stays unsubscribed.
    send_to_unsubscribed: false,
  };

  let res: Response;
  try {
    res = await fetch(`${env.CUSTOMERIO_API_BASE || API}/v1/send/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.CUSTOMERIO_API_TOKEN}`,
        "x-workspace-id": env.CUSTOMERIO_WORKSPACE_ID ?? "",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const error = `Customer.io: ${err instanceof Error ? err.message : "no answer"}`;
    return { kind: NEVER_LEFT.has(networkCode(err)) ? "refused" : "unknown", error };
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    return { kind: AMBIGUOUS_STATUS.has(res.status) ? "unknown" : "refused", error: `Customer.io ${res.status}: ${detail}` };
  }
  // Accepted. An unreadable body does not change that.
  const data = (await res.json().catch(() => ({}))) as { delivery_id?: string };
  return { kind: "accepted", id: data.delivery_id };
}

/**
 * Send through Customer.io, with `backup` for a clear refusal only. When the
 * answer never came, the email is reported as sent with a note: one person
 * possibly missing an optional email beats everyone getting it twice.
 */
export async function sendViaCustomerIo(
  message: EmailMessage,
  backup: (message: EmailMessage) => Promise<SendResult>,
): Promise<SendResult> {
  const r = await customerIoSend(message);
  if (r.kind === "accepted") return { ok: true, provider: "customerio", id: r.id };
  // Never log the address or the token: the status and Customer.io's words are enough.
  console.error(JSON.stringify({ level: "error", app: "email", msg: `customer.io send ${r.kind}`, error: r.error }));
  if (r.kind === "unknown") {
    return { ok: true, provider: "customerio", error: `${r.error} (no clear answer, not sent again to avoid a double email)` };
  }
  return backup(message);
}

/* ------------------------------------------------------------------ */
/* People                                                             */
/* ------------------------------------------------------------------ */

export function customerIoPeopleConfigured(env: Env = process.env): boolean {
  return Boolean(env.CUSTOMERIO_SITE_ID && env.CUSTOMERIO_TRACK_API_KEY);
}

async function track(method: "PUT" | "DELETE", email: string, body?: unknown): Promise<void> {
  const auth = Buffer.from(`${process.env.CUSTOMERIO_SITE_ID}:${process.env.CUSTOMERIO_TRACK_API_KEY}`).toString("base64");
  const res = await fetch(`${process.env.CUSTOMERIO_TRACK_BASE || TRACK}/api/v1/customers/${encodeURIComponent(email.trim().toLowerCase())}`, {
    method,
    headers: { authorization: `Basic ${auth}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok && !(method === "DELETE" && res.status === 404)) throw new Error(`Customer.io ${res.status}`);
}

/** Remove a person from Customer.io. Fine when they were never there. */
export function customerIoDeletePerson(email: string): Promise<void> {
  return track("DELETE", email);
}

/** Mark a person unsubscribed there too, so no news or offer reaches them. */
export function customerIoUnsubscribe(email: string): Promise<void> {
  return track("PUT", email, { email: email.trim().toLowerCase(), unsubscribed: true });
}

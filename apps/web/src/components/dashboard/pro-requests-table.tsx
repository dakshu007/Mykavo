"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, Loader2, MailCheck, X } from "lucide-react";
import { requestedAgo } from "@mykavo/shared/app-access";
import type { PilotStatus } from "@mykavo/shared/pilot";
import { Card, CardHeader } from "@/components/ui/card";

/** The admin's list for the free Pro month: approve, decline, or email again. */

export interface ProRequestRow {
  id: string;
  name: string;
  email: string;
  website: string;
  note: string | null;
  status: PilotStatus;
  requestedAt: string;
  /** Last day of their free month; null until it has started. */
  endsAt: string | null;
  emailSent: boolean;
  hasAccount: boolean;
}

type Action = "approve" | "decline" | "resend";

const TONE: Record<PilotStatus, string> = {
  PENDING: "bg-primary-soft text-accent",
  APPROVED: "bg-success-soft text-success-strong",
  DECLINED: "bg-surface text-ink-secondary",
};
const LABEL: Record<PilotStatus, string> = { PENDING: "Waiting for you", APPROVED: "Approved", DECLINED: "Declined" };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

function stateLine(row: ProRequestRow, now: number): string {
  if (row.status !== "APPROVED") return row.hasAccount ? "Has a MyKavo account" : "No MyKavo account yet";
  if (!row.endsAt) return "Pro starts when they sign up with this email and confirm it";
  return new Date(row.endsAt).getTime() > now ? `Pro until ${day(row.endsAt)}` : `Free month ended ${day(row.endsAt)}`;
}

const quiet =
  "inline-flex h-9 items-center gap-1.5 rounded-full bg-surface px-3.5 text-[13px] font-medium text-ink-secondary transition-colors hover:text-ink disabled:opacity-50";

export function ProRequestsTable({ rows, spotsLeft, spots, days }: { rows: ProRequestRow[]; spotsLeft: number; spots: number; days: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [now] = useState(() => Date.now());

  async function act(row: ProRequestRow, action: Action) {
    setBusy(row.id);
    setMessage(null);
    try {
      const res = await fetch(`/api/pro-offer/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = (await res.json()) as { error?: string; started?: boolean; emailSent?: boolean };
      if (!res.ok) {
        setMessage({ ok: false, text: body.error ?? "Could not save that. Try again." });
        return;
      }
      if (action !== "decline") {
        const pro = body.started ? `${row.name} has Pro for ${days} days.` : `${row.name} is approved. Pro starts when they sign up.`;
        setMessage(
          body.emailSent
            ? { ok: true, text: `${pro} We emailed them.` }
            : { ok: false, text: `${pro} The email did not go out: press "Send email again".` },
        );
      }
      router.refresh();
    } catch {
      setMessage({ ok: false, text: "Could not reach the server. Try again." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Free Pro requests"
        action={
          <span className="text-[13px] font-medium text-ink-secondary">
            {spotsLeft} of {spots} spots left
          </span>
        }
      />
      <p className="-mt-1 mb-4 text-[13.5px] leading-6 text-ink-secondary">
        Approving gives this person Pro for {days} days and emails them. Then they go back to Free by themselves, with no charge.
      </p>
      {message ? (
        <p role={message.ok ? "status" : "alert"} className={`mb-3 text-[13.5px] ${message.ok ? "text-success-strong" : "text-critical-strong"}`}>
          {message.text}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="py-3 text-[13.5px] text-ink-secondary">Nobody has applied yet. You get an email when someone does.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 py-4">
              <div className="min-w-0 flex-1 basis-64">
                <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-medium text-ink">
                  {row.name}
                  <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TONE[row.status]}`}>{LABEL[row.status]}</span>
                </p>
                <p className="mt-0.5 break-all text-[13px] text-ink-secondary">{row.email}</p>
                <a
                  href={row.website}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="mt-0.5 inline-flex max-w-full items-center gap-1 text-[13px] font-medium text-accent hover:underline"
                >
                  <span className="truncate">{row.website.replace(/^https?:\/\//, "")}</span>
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                </a>
                {row.note ? <p className="mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-6 text-ink">{row.note}</p> : null}
                <p className="mt-1.5 text-[12.5px] text-ink-secondary">
                  {stateLine(row, now)}. Applied {requestedAgo(row.requestedAt, new Date(now))}.
                  {row.status === "APPROVED" && !row.emailSent ? <span className="font-semibold text-critical-strong"> Email not sent.</span> : null}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2" aria-busy={busy === row.id}>
                {busy === row.id ? <Loader2 className="size-4 animate-spin text-ink-secondary" aria-label="Saving" /> : null}
                {row.status !== "APPROVED" ? (
                  <button
                    type="button"
                    disabled={busy !== null || spotsLeft === 0}
                    onClick={() => void act(row, "approve")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-contrast transition-colors hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Check className="size-4" aria-hidden /> Approve
                  </button>
                ) : (
                  <button type="button" disabled={busy !== null} onClick={() => void act(row, "resend")} className={quiet}>
                    <MailCheck className="size-4" aria-hidden /> Send email again
                  </button>
                )}
                {row.status === "PENDING" || (row.status === "APPROVED" && !row.endsAt) ? (
                  <button type="button" disabled={busy !== null} onClick={() => void act(row, "decline")} className={quiet}>
                    <X className="size-4" aria-hidden /> Decline
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

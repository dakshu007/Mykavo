"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  confirmsDeletion,
  DELETE_WORD,
  DELETION_REASONS,
  deletionBlockedBy,
  deletionConsequences,
  FEEDBACK_MAX,
  type DeletionSummary,
} from "@/lib/account-deletion/core";
import { authClient } from "@/lib/auth-client";

const FIELD =
  "w-full rounded-field border border-line bg-card px-4 text-[14px] text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none";
const DANGER =
  "bg-[#b91c1c] text-white shadow-none hover:bg-[#991616] hover:shadow-none focus-visible:outline-critical";

/**
 * Delete an account: what goes, why (optional), type "delete", done. The same
 * form for the person themselves (Settings) and, with `person`, for a
 * platform admin acting on someone's request (Tracking).
 */
export function DeleteAccount({
  summary,
  person,
}: {
  summary: DeletionSummary;
  person?: { id: string; name: string; email: string };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState("");
  const [typed, setTyped] = useState("");
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const opener = useRef<HTMLButtonElement>(null);

  const blocked = deletionBlockedBy(summary);

  function close() {
    setOpen(false);
    setTyped("");
    setError("");
    requestAnimationFrame(() => opener.current?.focus());
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !confirmsDeletion(typed)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(person ? `/api/admin/users/${person.id}/delete` : "/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          confirm: typed,
          ...(reason ? { reason } : {}),
          ...(feedback.trim() ? { feedback } : {}),
          ...(person ? { notify } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "The account could not be deleted. Please press delete again.");
        setBusy(false);
        return;
      }
    } catch {
      setError("No connection. Check your internet and press delete again.");
      setBusy(false);
      return;
    }
    if (person) {
      router.push("/dashboard/tracking");
      router.refresh();
      return;
    }
    // The session no longer exists; this clears what the browser still holds.
    await authClient.signOut().catch(() => undefined);
    // A full load on purpose: nothing of the old account stays in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/account-deleted");
  }

  if (blocked) return <p className="text-[14px] leading-6 text-ink-secondary">{blocked}</p>;

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="min-w-0 max-w-xl text-[14px] leading-6 text-ink-secondary">
          {person
            ? `If ${person.name} asked for it, you can delete their account and all of their data here.`
            : "All of your data will be deleted. This can't be undone."}
        </p>
        <Button ref={opener} type="button" variant="secondary" size="sm" className="text-critical-strong" onClick={() => setOpen(true)}>
          Delete account
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-6" aria-busy={busy}>
      <div className="rounded-xl bg-critical-soft px-4 py-4 text-[14px] leading-6 text-ink">
        <p className="font-semibold text-critical-strong">
          {person ? `All of ${person.name}'s data will be deleted` : "All of your data will be deleted"}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {deletionConsequences(summary, person ? "their" : "your").map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="mt-2">This can&apos;t be undone.</p>
      </div>

      <div>
        <label htmlFor="delete-reason" className="mb-1.5 block text-[13px] font-medium text-ink">
          {person ? "Why are they leaving?" : "Why are you leaving?"} <span className="font-normal text-ink-faint">(optional)</span>
        </label>
        <select
          id="delete-reason"
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
          className={`${FIELD} h-11`}
        >
          <option value="">Choose a reason</option>
          {DELETION_REASONS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="delete-feedback" className="mb-1.5 block text-[13px] font-medium text-ink">
          {person ? "What they told you" : "What could we have done better?"}{" "}
          <span className="font-normal text-ink-faint">(optional)</span>
        </label>
        <textarea
          id="delete-feedback"
          rows={3}
          maxLength={FEEDBACK_MAX}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          disabled={busy}
          className={`${FIELD} resize-y py-3 leading-6`}
        />
        <p className="mt-1.5 text-[12.5px] text-ink-faint">
          {person ? "Kept without their name or email, so leave those out." : "We read every answer. It is kept without your name or email."}
        </p>
      </div>

      {person && (
        <label className="flex items-center gap-2.5 text-[14px] text-ink">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
            disabled={busy}
            className="size-4 accent-[var(--color-ink)]"
          />
          Email {person.email} that it is done
        </label>
      )}

      <div>
        <label htmlFor="delete-confirm" className="mb-1.5 block text-[13px] font-medium text-ink">
          Type <b className="font-semibold">{DELETE_WORD}</b> to delete {person ? "this" : "your"} account
        </label>
        <input
          id="delete-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={busy}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className={`${FIELD} h-11 max-w-xs`}
        />
      </div>

      {error && (
        <p role="alert" className="text-[14px] text-critical-strong">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" className={DANGER} disabled={busy || !confirmsDeletion(typed)}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {busy ? "Deleting, please keep this page open" : person ? "Delete this account" : "Delete my account"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={close} disabled={busy}>
          {person ? "Cancel" : "Keep my account"}
        </Button>
      </div>
    </form>
  );
}

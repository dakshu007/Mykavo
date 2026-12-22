"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Loader2 } from "lucide-react";
import { track } from "@/lib/analytics";

/** "Alert me about this": turns the alerts MyKavo had quieted back on, for good. */
export function KeepAlertingButton({ changeId }: { changeId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function keep() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/changes/${changeId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "keep_alerting" }),
      });
      if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? "That did not work. Please try again.");
      track("change_alerts_kept", { changeId });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={keep}
        disabled={busy}
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-[13px] font-medium text-ink hover:border-ink-faint disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Bell className="size-3.5" aria-hidden />}
        Alert me about this
      </button>
      {error && (
        <p role="alert" className="text-[13px] text-critical-strong">
          {error}
        </p>
      )}
    </div>
  );
}

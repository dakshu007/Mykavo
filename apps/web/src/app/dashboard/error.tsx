"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/client-error";

/** Shown in place of a dashboard page that failed. The menu around it keeps working. */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => reportClientError("page", error), [error]);
  return (
    <section role="alert" className="mx-auto mt-10 max-w-lg rounded-card bg-card p-8 text-center shadow-card">
      <h1 className="text-xl font-semibold text-ink">This page could not be shown</h1>
      <p className="mt-2 text-[14px] leading-6 text-ink-secondary">
        Something went wrong on our side and we have been told about it. Your monitoring is not affected.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-[14px] font-semibold text-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Try again
      </button>
    </section>
  );
}

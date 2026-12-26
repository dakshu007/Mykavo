import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { displayPersonName } from "@mykavo/shared";
import { Card, CardHeader } from "@/components/ui/card";
import { loadAskReport } from "@/lib/admin/ask-report";
import type { AskReportRow, CameBack } from "@/lib/admin/ask-report-core";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Ask Kavo report", robots: { index: false } };
export const dynamic = "force-dynamic";

const day = (value: string | Date) => new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const usd = (n: number) => `$${n.toFixed(2)}`;
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

const BACK: Record<CameBack, { label: string; tone: string }> = {
  yes: { label: "Yes", tone: "text-success-strong" },
  no: { label: "No", tone: "text-critical-strong" },
  waiting: { label: "Not yet", tone: "text-ink-secondary" },
};

function Back({ value }: { value: CameBack | null }) {
  return value ? <span className={BACK[value].tone}>{BACK[value].label}</span> : <span className="text-ink-faint">-</span>;
}

function planLine(row: AskReportRow, now: Date): string {
  if (row.paying) return "Pays";
  if (!row.freeProEndsAt) return "Not paying";
  return row.freeProEndsAt > now ? `Free Pro to ${day(row.freeProEndsAt)}` : `Free Pro ended ${day(row.freeProEndsAt)}`;
}

/** Is Ask Kavo useful, and does it bring people back? Admin only, counts only. */
export default async function AskReportPage() {
  const session = await requireSession();
  if (!isPlatformAdmin(session.user)) notFound();

  const now = new Date();
  const { rows, totals: t } = await loadAskReport(now);
  const rated = t.up + t.down;
  const stats = [
    { label: "People who asked", value: String(t.asked), note: `${t.questions} ${t.questions === 1 ? "question" : "questions"}` },
    {
      label: "Came back in 7 days",
      value: t.back7.of ? `${t.back7.yes} of ${t.back7.of}` : "-",
      note: t.back30.of ? `In 30 days: ${t.back30.yes} of ${t.back30.of}` : "In 30 days: too early to say",
    },
    { label: "Good answers", value: rated ? `${t.up} of ${rated}` : "-", note: rated ? `${t.down} not helpful` : "No thumbs yet" },
    { label: "Approved fixes", value: String(t.fixes), note: `AI cost ${usd(t.costUsd)}, ${people(t.paying)} paying` },
  ];

  return (
    <div className="max-w-5xl space-y-5">
      <p className="max-w-2xl text-[14px] leading-6 text-ink-secondary">
        Your customers&apos; use of Ask Kavo since it opened. Your own team is left out. Thumbs are counted from December 26, 2026.
        Only counts are kept, never what people asked.
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-4">
            <p className="text-[12.5px] font-medium text-ink-secondary">{s.label}</p>
            <p className="mt-1 text-[24px] font-semibold tabular-nums text-ink">{s.value}</p>
            <p className="text-[12.5px] text-ink-secondary">{s.note}</p>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader icon={MessagesSquare} title="Person by person" />
        {rows.length === 0 ? (
          <p className="text-[13.5px] text-ink-secondary">No customer has asked Kavo anything yet.</p>
        ) : (
          <div className="-mx-5 overflow-x-auto px-5" tabIndex={0} role="region" aria-label="Ask Kavo use, person by person">
            <table className="w-full min-w-[820px] text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-line text-[12.5px] text-ink-secondary">
                  {["Person", "First asked", "Questions", "Back in 7 days", "Back in 30 days", "Thumbs", "Fixes", "AI cost", "Plan"].map((h) => (
                    <th key={h} scope="col" className="py-2.5 pr-4 font-medium last:pr-0">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <th scope="row" className="max-w-60 py-3 pr-4 font-normal">
                      <span className="block truncate font-medium text-ink">{displayPersonName(r.name, r.email)}</span>
                      <span className="block truncate text-[12.5px] text-ink-secondary">{r.email}</span>
                      <span className="block truncate text-[12.5px] text-ink-secondary">From: {r.source ?? "not recorded"}</span>
                    </th>
                    <td className="py-3 pr-4 text-ink">{r.firstQuestion ? day(r.firstQuestion) : "Never"}</td>
                    <td className="py-3 pr-4 tabular-nums text-ink">
                      {r.questions}
                      {r.daysUsed > 1 ? <span className="block text-[12.5px] text-ink-secondary">on {r.daysUsed} days</span> : null}
                    </td>
                    <td className="py-3 pr-4"><Back value={r.back7} /></td>
                    <td className="py-3 pr-4"><Back value={r.back30} /></td>
                    <td className="whitespace-nowrap py-3 pr-4 tabular-nums text-ink">{r.up + r.down ? `${r.up} up, ${r.down} down` : "-"}</td>
                    <td className="py-3 pr-4 tabular-nums text-ink">{r.fixes}</td>
                    <td className="py-3 pr-4 tabular-nums text-ink">{usd(r.costUsd)}</td>
                    <td className="py-3 text-ink">{planLine(r, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

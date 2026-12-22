import { IntentLink as Link } from "@/components/dashboard/intent-link";
import { ArrowRight } from "lucide-react";
import { KavoMark } from "@/components/ask/kavo-mark";
import { auditFixHref, auditSiteLabel } from "@/lib/ask/audit-prompt";

/**
 * The hand-off from a Site Audit to Ask Kavo: the audit finds the issues,
 * Kavo reads that same audit, finds the cause in the site's code or host and
 * proposes the fixes for the owner to approve.
 *
 * `site` is the audited website's URL; without one (nothing audited yet) the
 * button opens Ask Kavo on its first screen.
 */
export function AskKavoAuditCta({
  site,
  heading = "Fix these with Ask Kavo",
  body = "Kavo reads this audit, works through the issues most important first and finds the cause. Connect your code and hosting and, on Pro and Agency, it prepares the fixes as a pull request: nothing ships until you approve it and the checks pass.",
}: {
  site: string | null;
  heading?: string;
  body?: string;
}) {
  const label = site ? auditSiteLabel(site) : null;
  return (
    <section
      aria-labelledby="ask-kavo-audit-heading"
      className="flex flex-col gap-4 rounded-card bg-[#151515] p-5 text-white sm:flex-row sm:items-center sm:p-6"
    >
      <KavoMark size={44} className="rounded-xl ring-1 ring-white/15" />
      <div className="min-w-0 flex-1">
        <h2 id="ask-kavo-audit-heading" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
          {heading}
          <span className="rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#151515]">
            Beta
          </span>
        </h2>
        <p className="mt-1 text-[13px] leading-5 text-white/70">{body}</p>
      </div>
      <Link
        href={label ? auditFixHref(site) : "/ask"}
        prefetch={false}
        className="inline-flex min-w-0 max-w-full shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-[#FFD400] px-4 py-2 text-[13.5px] font-semibold text-[#151515] transition-transform hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400] motion-reduce:hover:translate-y-0 sm:self-center"
      >
        <span className="truncate">{label ? `Fix ${label} with Kavo` : "Open Ask Kavo"}</span>
        <ArrowRight className="size-3.5 shrink-0" aria-hidden />
      </Link>
    </section>
  );
}

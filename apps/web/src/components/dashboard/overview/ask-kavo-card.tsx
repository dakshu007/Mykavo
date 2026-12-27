import { IntentLink as Link } from "@/components/dashboard/intent-link";
import { ArrowRight, Download, Smartphone, Wrench } from "lucide-react";
import { KavoMark } from "@/components/ask/kavo-mark";
import { auditFixHref } from "@/lib/ask/audit-prompt";
import { ANDROID_MIN_VERSION } from "@/config/android-app";

/**
 * The "fix what matters" row of the Overview: Ask Kavo, the AI website
 * engineer that turns Site Audit findings and detected changes into fixes,
 * beside the Android app download.
 *
 * `site` is the website the audit hand-off names: the one that most needs
 * attention, else the first one.
 */
export function AskKavoRow({ site, appApproved }: { site: string | null; appApproved: boolean }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section
        aria-labelledby="ask-kavo-card-heading"
        className="flex flex-col gap-4 rounded-card bg-[#151515] p-5 text-white sm:flex-row sm:items-center sm:p-6"
      >
        <KavoMark size={48} className="rounded-xl ring-1 ring-white/15" />
        <div className="min-w-0 flex-1">
          <h2 id="ask-kavo-card-heading" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
            Ask Kavo, your website&apos;s AI engineer
            <span className="rounded-full bg-[#FFD400] px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#151515]">
              Beta
            </span>
          </h2>
          <p className="mt-1 text-[13px] leading-5 text-white/70">
            Run the Site Audit, then let Kavo sort the issues: it finds the cause across your stack and proposes the
            fix for you to approve.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href={auditFixHref(site)}
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD400] px-3.5 py-1.5 text-[13px] font-semibold text-[#151515] transition-transform hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400] motion-reduce:hover:translate-y-0"
            >
              <Wrench className="size-3.5" aria-hidden />
              Fix my audit issues
            </Link>
            <Link
              href="/ask"
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3.5 py-1.5 text-[13px] font-medium text-white transition-colors hover:border-[#FFD400] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFD400]"
            >
              Open Ask Kavo
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="android-app-card-heading"
        className="flex flex-col justify-between gap-4 rounded-card bg-card p-5 shadow-card sm:p-6"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-accent"
          >
            <Smartphone className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 id="android-app-card-heading" className="text-[15px] font-semibold text-ink">
              {appApproved ? "Get the Android app" : "The Android app"}
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-ink-secondary">
              Push alerts and one-tap triage on your phone, for Android {ANDROID_MIN_VERSION}+.{" "}
              {appApproved ? "It installs as an APK file." : "Request access and we approve people in batches."}
            </p>
          </div>
        </div>
        {/* The APK is shown to approved accounts only (see @mykavo/shared app-access):
            approved people go to their download page, which records the download;
            everyone else can ask for access. */}
        <Link
          href={appApproved ? "/dashboard/app" : "/android-app"}
          prefetch={false}
          className="inline-flex items-center justify-center gap-1.5 self-start rounded-full border border-line bg-card px-3.5 py-1.5 text-[13px] font-medium text-ink transition-colors hover:border-ink"
        >
          <Download className="size-3.5" aria-hidden />
          {appApproved ? "Download APK for Android" : "Request the Android app"}
        </Link>
      </section>
    </div>
  );
}

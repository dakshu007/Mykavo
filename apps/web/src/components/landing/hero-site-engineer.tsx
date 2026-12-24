import Link from "next/link";
import { ArrowRight, Check, GitPullRequest, MessageSquare, Search, Wrench } from "lucide-react";
import { creditsLine } from "@/lib/ask/limits";

/**
 * The hero's second card, beside the WordPress plugin: the Site Engineer.
 * Monitoring says what changed; this finds the cause and prepares the fix.
 * The steps are a labelled illustration, not customer data.
 */
const STEPS = [
  { icon: MessageSquare, label: "Asked", text: "Why did traffic drop on /pricing?" },
  { icon: Search, label: "Found", text: "A noindex tag added in the last deploy" },
  { icon: GitPullRequest, label: "Ready", text: "The fix, waiting for you to approve it" },
] as const;

export function HeroSiteEngineer() {
  return (
    <div className="flex h-full flex-col rounded-2xl border border-[#151515] bg-white/95 p-5 text-left shadow-[5px_5px_0_#151515] backdrop-blur sm:p-6">
      <div className="flex items-start gap-3.5">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#FFD400] text-[#151515] ring-1 ring-[#151515]">
          <Wrench className="size-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[17px] font-semibold leading-snug text-[#151515]">
            Something wrong? Ask your Site Engineer.
            <span className="rounded-full bg-[#151515] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#FFD400]">Beta</span>
          </p>
          <p className="mt-1 text-[14px] leading-6 text-[#6B6B60]">
            Kavo audits your site, looks for the cause in your code, hosting and CMS, and prepares the fix. Nothing goes
            live until you approve it.
          </p>
        </div>
      </div>

      <ol className="mt-4 space-y-1.5 rounded-xl bg-[#F6F5EE] p-3.5" aria-label="Example: from a question to a fix">
        {STEPS.map((s) => (
          <li key={s.label} className="flex items-start gap-2.5 text-[13px] leading-5">
            <span className="w-11 shrink-0 font-mono text-[11.5px] leading-5 text-[#6B6B60]">{s.label}</span>
            <s.icon className="mt-0.5 size-3.5 shrink-0 text-[#6B6B60]" aria-hidden />
            <span className={s.label === "Ready" ? "font-semibold text-[#151515]" : "text-[#3d3d38]"}>{s.text}</span>
          </li>
        ))}
        <li className="pl-[3.4rem] font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#6B6B60]">Example</li>
      </ol>

      <div className="mt-auto pt-5">
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          <Link prefetch={false}
            href="/ask"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full border-2 border-[#151515] bg-[#FFD400] px-5 text-[14.5px] font-semibold text-[#151515] shadow-[0_3px_0_#151515] transition-[transform,box-shadow] duration-150 hover:translate-y-[3px] hover:shadow-none motion-reduce:transition-none"
          >
            Ask about your site
          </Link>
          <Link prefetch={false}
            href="/ask-kavo?from=home_hero"
            className="group inline-flex items-center justify-center gap-1.5 px-2 text-[14px] font-semibold text-[#151515]"
          >
            How it works
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-[#6B6B60]">
          <Check className="size-3.5 shrink-0" aria-hidden /> Free plan: {creditsLine("free")} · No card
        </p>
      </div>
    </div>
  );
}

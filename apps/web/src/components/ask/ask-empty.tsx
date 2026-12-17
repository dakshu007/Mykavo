"use client";

import {
  ArrowRight,
  ClipboardCheck,
  Gauge,
  Globe,
  Plug,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { BRANDS, BrandTile } from "@/components/ask/brand-logos";
import { KavoMark } from "@/components/ask/kavo-mark";
import { BetaPill } from "@/components/ask/ask-sidebar";
import { auditFixPrompt } from "@/lib/ask/audit-prompt";

/**
 * The first screen of Ask Kavo: the mark, one headline, the composer, the
 * person's recent sites, and six starters in three groups.
 */

interface Starter {
  icon: LucideIcon;
  label: string;
  hint: string;
  prompt: string;
}

const STARTERS: { group: string; items: Starter[] }[] = [
  {
    group: "Audit",
    items: [
      {
        icon: Search,
        label: "Audit my homepage",
        hint: "Tags, indexing, redirects, scripts",
        prompt: "Audit my homepage and tell me what to fix first: ",
      },
      {
        icon: ShieldCheck,
        label: "Is Google blocked?",
        hint: "robots.txt, noindex, canonicals",
        prompt: "Can Google crawl and index my site? Check robots.txt, noindex and canonicals on ",
      },
    ],
  },
  {
    group: "Traffic",
    items: [
      {
        icon: TrendingDown,
        label: "Why did my traffic drop?",
        hint: "Find what changed and where",
        prompt: "My website traffic dropped. What changed and what should I check? My site is ",
      },
      {
        icon: Sparkles,
        label: "Check my tracking",
        hint: "Analytics, tag manager, pixels",
        prompt: "Are my analytics and tag manager tags installed correctly on ",
      },
    ],
  },
  {
    group: "Fix",
    items: [
      {
        icon: Wrench,
        label: "Write the fix",
        hint: "Exact code for the top issue",
        prompt: "Find the most important SEO issue on my site and write the exact fix I can paste in. My site is ",
      },
      {
        icon: Gauge,
        label: "Why is my page heavy?",
        hint: "Scripts, images and requests",
        prompt: "Which scripts, images and third-party tags make this page heavy, and what can I remove safely? Check ",
      },
    ],
  },
];

export function EmptyState({
  composer,
  recentSites,
  onPrompt,
  onSite,
  onClearSites,
  onConnections,
  signedIn,
}: {
  composer: React.ReactNode;
  recentSites: string[];
  onPrompt: (prompt: string) => void;
  onSite: (site: string) => void;
  onClearSites: () => void;
  onConnections: () => void;
  signedIn: boolean;
}) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-10 sm:px-5 sm:py-12">
      <div className="mx-auto mb-5">
        <KavoMark size={64} />
      </div>
      <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-[#151515]/15 bg-white px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6B6B60]">
        <span className="size-1.5 rounded-full bg-[#12B76A]" aria-hidden /> Your website&apos;s AI engineer
      </div>
      <h1 className="text-center text-[30px] font-semibold leading-[1.1] tracking-tight sm:text-[46px]">
        What can Kavo fix on
        <br />
        <span className="relative inline-block">
          <span aria-hidden className="absolute inset-x-[-4px] bottom-[8%] top-[18%] -rotate-1 rounded-md bg-[#FFD400]" />
          <span className="relative">your website today?</span>
        </span>
      </h1>
      <p className="mx-auto mt-4 max-w-xl text-center text-[15px] leading-7 text-[#6B6B60] sm:text-[15.5px]">
        Paste your site. Kavo audits it live, shows you exactly what&apos;s broken with the evidence, and writes the fix. Then
        ask it anything.
      </p>
      {composer}
      <p className="mt-2.5 text-center text-[12px] text-[#9C9E93]">
        Type <kbd className="rounded border border-[#151515]/15 bg-white px-1 font-mono text-[11px] text-[#3D3D36]">/</kbd> for
        the prompt library
      </p>

      {recentSites.length > 0 ? (
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#9C9E93]">Your recent sites</h2>
            <button type="button" onClick={onClearSites} className="text-[12px] text-[#9C9E93] underline-offset-2 hover:text-[#151515] hover:underline">
              Clear
            </button>
          </div>
          <ul className="flex flex-wrap gap-2">
            {recentSites.slice(0, 6).map((site) => (
              <li key={site} className="min-w-0 max-w-full">
                <button
                  type="button"
                  onClick={() => onSite(site)}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#151515]/15 bg-white px-3 py-1.5 text-[13px] font-medium transition hover:border-[#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
                  aria-label={`Audit ${site} again`}
                >
                  <RotateCcw className="size-3.5 shrink-0 text-[#6B6B60]" aria-hidden />
                  <span className="truncate">{site}</span>
                  <span className="shrink-0 text-[12px] font-normal text-[#9C9E93]">Audit again</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => onPrompt(auditFixPrompt())}
        className="group mt-6 flex w-full items-center gap-3 rounded-xl border border-[#151515] bg-[#FFF3B0] px-4 py-3 text-left shadow-[2px_2px_0_#151515] transition hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] motion-reduce:hover:translate-y-0"
      >
        <ClipboardCheck className="size-4.5 shrink-0 text-[#151515]" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold leading-5">Fix my audit issues</span>
          <span className="block text-[12px] leading-4 text-[#6B6B60]">
            Kavo reads your latest MyKavo Site Audit and fixes the worst first
          </span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-[#151515] transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
      </button>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {STARTERS.map((g) => (
          <section key={g.group} aria-labelledby={`starter-${g.group}`}>
            <h2
              id={`starter-${g.group}`}
              className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#9C9E93]"
            >
              {g.group}
            </h2>
            <ul className="grid gap-2">
              {g.items.map((s) => (
                <li key={s.label}>
                  <button
                    type="button"
                    onClick={() => onPrompt(s.prompt)}
                    className="group flex w-full items-start gap-2.5 rounded-xl border border-[#151515]/10 bg-white px-3.5 py-3 text-left transition hover:border-[#151515] hover:shadow-[2px_2px_0_#151515] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515]"
                  >
                    <s.icon className="mt-0.5 size-4 shrink-0 text-[#6B6B60] group-hover:text-[#151515]" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium leading-5">{s.label}</span>
                      <span className="block text-[12px] leading-4 text-[#9C9E93]">{s.hint}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-6 rounded-xl border border-[#151515]/12 bg-white px-4 py-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#151515]">
              <Plug className="size-3.5 shrink-0" aria-hidden /> Connections <BetaPill />
            </p>
            <p className="mt-0.5 text-[12.5px] leading-5 text-[#6B6B60]">
              Connect your host, DNS, code or site builder. Kavo checks them too and proposes fixes you approve.
            </p>
          </div>
          {signedIn ? (
            <button
              type="button"
              onClick={onConnections}
              data-tour="connections-inline"
              className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-[#151515] bg-white px-3 py-1.5 text-[12.5px] font-semibold shadow-[2px_2px_0_#151515] transition hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#151515] motion-reduce:hover:translate-y-0 sm:self-center"
            >
              Set up <ArrowRight className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        <ul className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Services Kavo connects to">
          {Object.entries(BRANDS).map(([id, b]) => (
            <li key={id} title={b.name}>
              <BrandTile provider={id} size={26} />
              <span className="sr-only">{b.name}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[12.5px] text-[#9C9E93]">
        <Globe className="size-3.5 shrink-0" aria-hidden /> Kavo checks public pages only and never logs in to your site.
      </p>
    </div>
  );
}

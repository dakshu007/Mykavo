"use client";

import { BRANDS, BrandTile } from "@/components/ask/brand-logos";
import { LogoTile } from "@/components/brand/logo";
import { fontDisplay } from "../style";
import { useTurns } from "./use-turns";

/** The logo's burst again, this time with a service at the end of every ray. */
export function ToolDial({ tools }: { tools: { id: string; does: string }[] }) {
  const { ref, active, choose } = useTurns(tools.length, 2600);
  const spot = (i: number, r: number) => {
    const a = (i / tools.length) * Math.PI * 2 - Math.PI / 2;
    return { x: 50 + Math.cos(a) * r, y: 50 + Math.sin(a) * r, a };
  };
  return (
    <div ref={ref} className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="relative mx-auto aspect-square w-full max-w-[540px]">
        <svg viewBox="0 0 100 100" className="absolute inset-0 size-full" aria-hidden>
          {tools.map((t, i) => {
            const near = spot(i, 14);
            const far = spot(i, 33);
            const half = i === active ? 3.4 : 1.1;
            const nx = -Math.sin(near.a) * half;
            const ny = Math.cos(near.a) * half;
            return (
              <path
                key={t.id}
                d={`M${near.x.toFixed(2)} ${near.y.toFixed(2)}L${(far.x + nx).toFixed(2)} ${(far.y + ny).toFixed(2)}L${(far.x - nx).toFixed(2)} ${(far.y - ny).toFixed(2)}Z`}
                fill={i === active ? "#FFD400" : "#151515"}
                stroke={i === active ? "#151515" : "none"}
                strokeWidth={0.5}
                strokeLinejoin="round"
                className="kl-ray"
              />
            );
          })}
        </svg>
        <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" aria-hidden>
          <LogoTile size={92} className="size-[72px] rounded-[20px] sm:size-[92px] sm:rounded-[24px]" />
        </span>
        {tools.map((t, i) => {
          const p = spot(i, 42);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={i === active}
              aria-label={BRANDS[t.id]?.name ?? t.id}
              onClick={() => choose(i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && choose(i)}
              style={{ left: `${p.x.toFixed(3)}%`, top: `${p.y.toFixed(3)}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-[16px] transition-transform duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#151515] motion-reduce:transition-none ${i === active ? "scale-[1.18]" : ""}`}
            >
              <BrandTile provider={t.id} size={54} />
            </button>
          );
        })}
      </div>
      <dl>
        {tools.map((t, i) => (
          <div key={t.id} className="flex items-baseline gap-4 border-b border-[#151515]/12 py-2.5 first:border-t">
            <dt className={`${fontDisplay} w-[112px] shrink-0 text-[16px]`}>
              <span className={`rounded-[4px] px-1 transition-colors duration-300 ${i === active ? "bg-[#FFD400]" : ""}`}>{BRANDS[t.id]?.name}</span>
            </dt>
            <dd className={`text-[14.5px] leading-6 transition-colors ${i === active ? "text-[#151515]" : "text-[#5B5B52]"}`}>{t.does}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

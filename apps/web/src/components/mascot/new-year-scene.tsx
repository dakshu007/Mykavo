import { KavoPal } from "./kavo-pal";
import { DigitRows, Firework } from "./new-year";
import { Pixels, Stage } from "./sprite";

/**
 * Midnight in pixels: rooftops with windows lighting up one by one, fireworks,
 * and last year rolling over to the new one with Kavo standing beside it.
 * Everything is a still picture of the new year for reduced motion.
 */

/** Building width and height, in 8px blocks. The row repeats sideways. */
const BUILDINGS = [[7, 7], [5, 11], [8, 6], [4, 14], [6, 9], [9, 5], [5, 12], [7, 8], [4, 10], [8, 7], [6, 13], [7, 6], [5, 9], [9, 8]] as const;
const B = 8;
const SKY_H = 14;
const WIDTH = BUILDINGS.reduce((n, [w]) => n + w, 0);

const starts = BUILDINGS.map((_, i) => BUILDINGS.slice(0, i).reduce((n, [w]) => n + w, 0));
const WINDOWS = BUILDINGS.flatMap(([w, h], i) => {
  const out: { x: number; y: number; at: number; lit: boolean }[] = [];
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const n = (i * 31 + x * 17 + y * 7) % 11;
      if (n < 6) out.push({ x: starts[i]! + x, y: SKY_H - h + y, at: n * 0.35 + i * 0.12, lit: n < 4 });
    }
  }
  return out;
});

function Skyline({ copies }: { copies: number }) {
  return (
    <svg aria-hidden width={WIDTH * B * copies} height={SKY_H * B} shapeRendering="crispEdges" className="block max-w-none">
      <defs>
        <g id="mk-ny-city">
          {BUILDINGS.map(([w, h], i) => (
            <path key={starts[i]} d={`M${starts[i]! * B} ${(SKY_H - h) * B}h${w * B}v${h * B}h-${w * B}z`} fill={i % 2 ? "#26261F" : "#2F2F27"} />
          ))}
          {WINDOWS.map((w) => (
            <rect
              key={`${w.x}-${w.y}`}
              x={w.x * B + 1}
              y={w.y * B + 1}
              width={6}
              height={6}
              fill={w.lit ? "#FFD400" : "#4A4A3E"}
              className={w.lit ? "ny-window" : undefined}
              style={w.lit ? { animationDelay: `${w.at}s` } : undefined}
            />
          ))}
        </g>
      </defs>
      {Array.from({ length: copies }, (_, i) => (
        <use key={i} href="#mk-ny-city" x={i * WIDTH * B} />
      ))}
    </svg>
  );
}

/** The year, whose digits that change roll over from last year's. */
function YearRoll({ year, scale, className = "" }: { year: number; scale: number; className?: string }) {
  const now = String(year);
  const before = String(year - 1);
  return (
    <span className={`flex items-end ${className}`}>
      {now.split("").map((d, i) => (
        <span key={i} className="relative block overflow-hidden" style={{ marginLeft: i ? -scale : 0 }}>
          {before[i] !== d ? (
            <span className="ny-roll-out absolute inset-0 opacity-0">
              <Digit d={before[i]!} scale={scale} />
            </span>
          ) : null}
          <span className={before[i] !== d ? "ny-roll-in block" : "block"}>
            <Digit d={d} scale={scale} />
          </span>
        </span>
      ))}
    </span>
  );
}

function Digit({ d, scale }: { d: string; scale: number }) {
  return (
    <Stage w={3} h={5} scale={scale}>
      <Pixels rows={DigitRows[d]!} />
    </Stage>
  );
}

const BURSTS = [
  { at: 0.2, s: 4.5, on: "left-[57%] top-[7%] hidden lg:block" },
  { at: 1.8, s: 3.5, on: "left-[66%] top-[26%] hidden lg:block" },
  { at: 0.9, s: 6, on: "left-[88%] top-[5%] hidden lg:block" },
  { at: 2.6, s: 4, on: "left-[91%] top-[33%] hidden lg:block" },
  { at: 0.6, s: 4.5, on: "bottom-[130px] right-[7%] sm:left-[9%] sm:right-auto lg:hidden" },
  { at: 2.2, s: 3, on: "bottom-[105px] left-[38%] hidden sm:block lg:hidden" },
] as const;
const STARS = [[3, 12], [11, 44], [19, 8], [27, 30], [38, 18], [46, 6], [53, 38], [61, 9], [69, 28], [80, 14], [87, 42], [96, 10]] as const;

/**
 * Fills its positioned parent; the words sit on top. The year stands clear of
 * the windows, on the rooftops, with Kavo on it. Stars keep to the part of the
 * sky without words.
 */
export function NewYearScene({ year, hops, onWave }: { year: number; hops: number; onWave: () => void }) {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute inset-y-0 right-0 hidden w-[44%] lg:block">
          {STARS.map(([x, y], i) => (
            <span key={x} className="xm-star absolute size-[3px] bg-white/80" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${-(i * 0.7) % 3}s` }} />
          ))}
        </div>
        {BURSTS.map((b) => (
          <span key={b.on} className={`ny-burst absolute ${b.on}`} style={{ ["--at" as string]: `${b.at}s` }}>
            <Firework scale={b.s} />
          </span>
        ))}
        <div className="absolute inset-x-0 bottom-0 flex justify-center overflow-hidden max-lg:h-[80px]">
          <Skyline copies={2} />
        </div>
        <span className="absolute inset-x-0 bottom-0 h-1 bg-[#FFD400]" />
      </div>
      {/* The digits carry one art pixel of margin, so each size is pulled
          down by its own scale to stand on the roofs, and Kavo on the zero. */}
      <div aria-hidden onPointerEnter={onWave} className="absolute bottom-[66px] left-3 flex flex-col items-start sm:left-auto sm:right-7 lg:bottom-[94px] lg:right-7 xl:bottom-[88px] xl:right-5">
        <span key={hops} className={`-mb-[17px] ml-[41px] lg:-mb-[27px] lg:ml-[78px] xl:-mb-[35px] xl:ml-[102px] ${hops ? "pal-hop" : ""}`}>
          <KavoPal scale={5} hat="party" className="lg:hidden" />
          <KavoPal scale={7} hat="party" className="hidden lg:block xl:hidden" />
          <KavoPal scale={9} hat="party" className="hidden xl:block" />
        </span>
        <YearRoll year={year} scale={12} className="lg:hidden" />
        <YearRoll year={year} scale={20} className="hidden lg:flex xl:hidden" />
        <YearRoll year={year} scale={26} className="hidden xl:flex" />
      </div>
    </>
  );
}

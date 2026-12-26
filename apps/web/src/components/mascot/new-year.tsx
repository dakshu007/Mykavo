import { Pixels, Stage } from "./sprite";

/** The New Year cast: the year in big gold pixels, a firework and the city at midnight. */

export const DigitRows: Record<string, readonly string[]> = {
  "0": ["YYY", "Y.Y", "Y.Y", "Y.Y", "YYY"],
  "1": [".Y.", "YY.", ".Y.", ".Y.", "YYY"],
  "2": ["YYY", "..Y", "YYY", "Y..", "YYY"],
  "3": ["YYY", "..Y", ".YY", "..Y", "YYY"],
  "4": ["Y.Y", "Y.Y", "YYY", "..Y", "..Y"],
  "5": ["YYY", "Y..", "YYY", "..Y", "YYY"],
  "6": ["YYY", "Y..", "YYY", "Y.Y", "YYY"],
  "7": ["YYY", "..Y", "..Y", ".Y.", ".Y."],
  "8": ["YYY", "Y.Y", "YYY", "Y.Y", "YYY"],
  "9": ["YYY", "Y.Y", "YYY", "..Y", "YYY"],
};

/** "2027", standing on the ground. */
export function PixelYear({ year, scale = 2, outlined = false, className = "" }: { year: number; scale?: number; outlined?: boolean; className?: string }) {
  const glyphs = String(year).split("").map((d) => DigitRows[d]!);
  const rows = [0, 1, 2, 3, 4].map((y) => glyphs.map((g) => g[y]).join("."));
  return (
    <Stage w={rows[0]!.length} h={5} scale={scale} className={className}>
      <Pixels rows={rows} outlined={outlined} />
    </Stage>
  );
}

const BURST = [
  "......W......",
  "..Y.......Y..",
  ".............",
  "....w.Y.w....",
  ".Y...Y.Y...Y.",
  "....Y...Y....",
  "W..Y..W..Y..W",
  "....Y...Y....",
  ".Y...Y.Y...Y.",
  "....w.Y.w....",
  ".............",
  "..Y.......Y..",
  "......W......",
];

/** A firework, wide open. The bar animates it (.ny-burst). */
export function Firework({ scale = 2, className = "" }: { scale?: number; className?: string }) {
  return (
    <Stage w={13} h={13} scale={scale} className={className}>
      <Pixels rows={BURST} />
    </Stage>
  );
}

/** Rooftops with lit windows, in pixels, that repeat sideways. */
export function CityGround({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden width="100%" height="20" shapeRendering="crispEdges" className={`block ${className}`}>
      <defs>
        <pattern id="mk-city-ground" width="160" height="20" patternUnits="userSpaceOnUse">
          <path d="M0 10h18v10H0zM18 4h16v16H18zM34 12h20v8H34zM54 6h14v14H54zM60 2h2v4h-2zM68 13h22v7H68zM90 8h18v12H90zM108 14h16v6h-16zM124 5h14v15h-14zM138 11h22v9h-22z" fill="#33332C" />
          <path
            d="M22 8h2v2h-2zM28 8h2v2h-2zM22 13h2v2h-2zM6 13h2v2H6zM40 15h2v2h-2zM58 10h2v2h-2zM62 14h2v2h-2zM94 12h2v2h-2zM102 12h2v2h-2zM128 9h2v2h-2zM132 13h2v2h-2zM144 14h2v2h-2zM152 14h2v2h-2z"
            fill="#FFD400"
            opacity="0.75"
          />
        </pattern>
      </defs>
      <rect width="100%" height="20" fill="url(#mk-city-ground)" />
      <rect y="18" width="100%" height="2" fill="#FFD400" />
    </svg>
  );
}

import { Pixels, Stage } from "./sprite";

/** The rest of the Christmas cast: a snowman, Santa's sleigh and a gift. */

const SNOWMAN = [
  "...HHHHH...",
  "...HHHHH...",
  "...YYYYY...",
  ".HHHHHHHHH.",
  "...wWWWW...",
  "..wWKWWKW..",
  "..wWWWOOOO.",
  "...wWWWW...",
  "..YYYYYYY..",
  ".wWWWWYYWW.",
  "wWWWKWYYWWW",
  "wWWWWWWWWWW",
  "wwWWKWWWWWW",
  "wwWWWWWWWWW",
  ".wwwWWWWWW.",
];

export function Snowman({ scale = 2, outlined = false, className = "" }: { scale?: number; outlined?: boolean; className?: string }) {
  return (
    <Stage w={11} h={15} scale={scale} className={className}>
      <Pixels rows={SNOWMAN} outlined={outlined} />
    </Stage>
  );
}

const SLEIGH = [
  "..........W.........",
  "........YYY.........",
  ".......YYYY.........",
  ".......WWWWW........",
  "..BB...WSSKS........",
  ".BBBB..WWSSS........",
  ".BBBBB.YWWWW....W...",
  "WBBBBBYYYWWYSS.WW...",
  "WWWWWWYYYYYYYWWWW...",
  ".DDDDDDDDDDDDDDD....",
  ".DDDDDDDDDDDDDD.....",
  "...Y......Y......Y..",
  "YYYYYYYYYYYYYYYYY...",
];
const DEER = [
  ".......b.b.",
  ".......bbb.",
  "........BB.",
  "........BKB",
  "........BBY",
  ".BBBBBBBB..",
  "WBBBBBBBB..",
  ".BBBBBBBB..",
];
const LEGS_A = ["B.B....B.B.", "B..B..B...B"];
const LEGS_B = ["..BB..BB...", "..B.B.B.B.."];

/** Santa flying to the right behind two reindeer at a gallop. */
export function Sleigh({ scale = 2, className = "" }: { scale?: number; className?: string }) {
  return (
    <Stage w={48} h={14} scale={scale} className={className}>
      <path d="M16 7h9v1h-9zM30 7h8v1h-8z" fill="#8A8B80" />
      <Pixels rows={SLEIGH} />
      {[22, 36].map((x, i) => (
        <g key={x} transform={`translate(${x} ${i ? 0 : 1})`}>
          <Pixels rows={DEER} />
          <g transform="translate(0 8)">
            <Pixels rows={LEGS_A} className="pal-step-a" />
            <Pixels rows={LEGS_B} className="pal-step-b" />
          </g>
        </g>
      ))}
    </Stage>
  );
}

const GIFT = [
  ".YY.YY.",
  "..YYY..",
  "WWWYWWW",
  "wwwYwww",
  "WWWYWWW",
  "WWWYWWW",
];

export function PixelGift({ scale = 2, outlined = false, className = "" }: { scale?: number; outlined?: boolean; className?: string }) {
  return (
    <Stage w={7} h={6} scale={scale} className={className}>
      <Pixels rows={GIFT} outlined={outlined} />
    </Stage>
  );
}

/** Snow on the ground: a row of drifts, in pixels, that repeats sideways. */
export function SnowGround({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden width="100%" height="8" shapeRendering="crispEdges" className={`block ${className}`}>
      <defs>
        <pattern id="mk-snow-ground" width="96" height="8" patternUnits="userSpaceOnUse">
          <path d="M0 4h96v4H0z" fill="#fff" />
          <path d="M8 2h26v2H8zM14 0h12v2H14zM58 2h22v2H58z" fill="#fff" />
          <path d="M0 6h96v2H0z" fill="#CFE0F0" />
        </pattern>
      </defs>
      <rect width="100%" height="8" fill="url(#mk-snow-ground)" />
    </svg>
  );
}

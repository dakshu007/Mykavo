import { Pixels, Stage } from "./sprite";

/**
 * Kavo's character: the gold page from the MyKavo logo, standing on two feet,
 * with the logo's five-ray spark for hair. At Christmas the spark is tucked
 * under a snow-white Santa hat, and at New Year under a striped party hat.
 *
 * It blinks and gives a small hop now and then; `busy` makes it look left and
 * right while Kavo works. Everything stands still for reduced motion.
 */

const BODY = [
  ".............",
  ".............",
  ".............",
  ".............",
  "..YYYYYYYYY..",
  ".YYYYYYYYYYY.",
  ".YYYYYYYYYYY.",
  ".YYYYYYYYYYY.",
  ".YYYYYYYYYYY.",
  ".YYYYYYYYYYY.",
  ".YYYYYYYYYYY.",
  ".YYYYYYYYYYY.",
  "..DDDDDDDDD..",
  "...DD...DD...",
];
const SPARK = [
  "......Y......",
  ".Y....Y....Y.",
  "..Y...Y...Y..",
  "...Y..Y..Y...",
];
const HAT = [
  "..........YY.",
  "....WWWWW.YY.",
  "...WWWWWWWw..",
  "..wwWWWWWw...",
  ".WWWWWWWWWWW.",
];
const PARTY = [
  "......O......",
  ".....WWW.....",
  ".....OOO.....",
  "....WWWWW....",
];
const EYES = ["...KK...KK...", "...KK...KK...", "...KK...KK..."];
const MOUTH = [".....K.K.....", "......K......"];

export type KavoHat = boolean | "party";

export function KavoPal({
  scale = 2,
  hat = false,
  outlined = false,
  busy = false,
  className = "",
}: {
  /** Screen pixels per art pixel. */
  scale?: number;
  hat?: KavoHat;
  /** An ink edge, for light surfaces. */
  outlined?: boolean;
  busy?: boolean;
  className?: string;
}) {
  return (
    <Stage w={13} h={14} scale={scale} className={`${busy ? "pal-busy" : "pal-idle"} ${className}`}>
      <Pixels rows={hat === "party" ? [...PARTY, ...BODY.slice(4)] : hat ? [...HAT, ...BODY.slice(5)] : [...SPARK, ...BODY.slice(4)]} outlined={outlined} />
      <g transform="translate(0 6)">
        <Pixels rows={EYES} className="pal-eyes" />
      </g>
      <g transform="translate(0 9)">
        <Pixels rows={MOUTH} />
      </g>
    </Stage>
  );
}

/**
 * Kavo's character as pixels: the gold page from the MyKavo logo standing on
 * two feet, with the logo's five-ray spark for hair (a Santa hat at
 * Christmas, a party hat at New Year). The same art as the web's
 * components/mascot, turned into as few rectangles as possible so no hairline
 * seams show between pixels on phones with fractional screen densities.
 *
 * Pure functions, no React Native imports, so all of it is unit-tested.
 */

export const SPRITE_COLOURS: Readonly<Record<string, string>> = {
  R: "#e03a35",
  r: "#b3261f",
  Y: "#FFD400", // Kavo's gold
  D: "#E3AE00", // its shadow
  K: "#151515", // ink
  W: "#FFFFFF",
  w: "#CFE0F0", // snow in shadow
  O: "#FF9F1C",
};

export const SPRITE_WIDTH = 13;
export const SPRITE_HEIGHT = 14;

const BODY = [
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
const SANTA = [
  "..........WW.",
  "....RRRRR.WW.",
  "...RRRRRRRr..",
  "..rrRRRRRr...",
  ".WWWWWWWWWWW.",
];
const PARTY = [
  "......O......",
  ".....WWW.....",
  ".....OOO.....",
  "....WWWWW....",
];

/** The eyes and the smile sit on top of the body, so the eyes can blink. */
export const EYES = ["...KK...KK...", "...KK...KK...", "...KK...KK..."];
export const EYES_Y = 6;
export const MOUTH = [".....K.K.....", "......K......"];
export const MOUTH_Y = 9;

export type KavoHat = "none" | "santa" | "party";

/** The hat for a date: Santa's in December, a party hat over New Year. */
export function hatFor(date: Date): KavoHat {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 11) return day >= 29 ? "party" : "santa";
  if (month === 0 && day <= 5) return "party";
  return "none";
}

export function bodyRows(hat: KavoHat): readonly string[] {
  if (hat === "santa") return [...SANTA, ...BODY.slice(1)];
  if (hat === "party") return [...PARTY, ...BODY];
  return [...SPARK, ...BODY];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Cover every cell `on` accepts with non-overlapping rectangles, largest runs first. */
export function mergeRects(width: number, height: number, on: (x: number, y: number) => boolean): Rect[] {
  const used = new Set<number>();
  const free = (x: number, y: number) => x < width && y < height && on(x, y) && !used.has(y * width + x);
  const out: Rect[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!free(x, y)) continue;
      let w = 1;
      while (free(x + w, y)) w++;
      let h = 1;
      const rowFree = (row: number) => {
        for (let i = 0; i < w; i++) if (!free(x + i, row)) return false;
        return true;
      };
      while (rowFree(y + h)) h++;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used.add((y + j) * width + x + i);
      out.push({ x, y, w, h });
    }
  }
  return out;
}

const toPath = (rects: Rect[], dx = 0, dy = 0) =>
  rects.map((r) => `M${r.x + dx} ${r.y + dy}h${r.w}v${r.h}h-${r.w}z`).join("");

const colourAt = (rows: readonly string[], x: number, y: number) => SPRITE_COLOURS[rows[y]?.[x] ?? "."];

/** One SVG path per colour. */
export function spritePaths(rows: readonly string[]): { fill: string; d: string }[] {
  const width = Math.max(...rows.map((r) => r.length));
  return Object.values(SPRITE_COLOURS)
    .map((fill) => ({ fill, d: toPath(mergeRects(width, rows.length, (x, y) => colourAt(rows, x, y) === fill)) }))
    .filter((p) => p.d !== "");
}

/**
 * The silhouette one pixel larger all round, drawn in ink BEHIND the sprite:
 * an outline for light surfaces, and any seam between two colours shows ink
 * rather than the background.
 */
export function outlinePath(rows: readonly string[]): string {
  const width = Math.max(...rows.map((r) => r.length));
  const at = (x: number, y: number) => Boolean(colourAt(rows, x, y));
  const grown = mergeRects(width + 2, rows.length + 2, (gx, gy) => {
    const x = gx - 1;
    const y = gy - 1;
    return at(x, y) || at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1);
  });
  return toPath(grown, -1, -1);
}

/** The nearest size of one art pixel that lands exactly on the screen's own pixels. */
export function snapScale(scale: number, density: number): number {
  const d = density > 0 ? density : 1;
  return Math.max(1, Math.round(scale * d)) / d;
}

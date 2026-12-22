/**
 * Pixel art from text. Every sprite is a few rows of letters; each letter is
 * a colour. Rows are turned into one small SVG path per colour, so a whole
 * character is a few hundred bytes, sharp at any size, and needs no image.
 */

const COLOURS: Record<string, string> = {
  Y: "#FFD400", // Kavo's gold
  D: "#E3AE00", // its shadow
  K: "#151515", // ink
  W: "#FFFFFF",
  w: "#CFE0F0", // snow in shadow
  S: "#F2C49B", // skin
  B: "#C68642", // reindeer, sack
  b: "#8A5A2B",
  H: "#77786D", // felt hat
  O: "#FF9F1C", // carrot
};

/** One path per colour: each run of the same letter is a rectangle. */
function paths(rows: readonly string[]): [string, string][] {
  const out = new Map<string, string>();
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const c = row[x];
      let n = 1;
      while (row[x + n] === c) n++;
      if (COLOURS[c]) out.set(c, `${out.get(c) ?? ""}M${x} ${y}h${n}v1h-${n}z`);
      x += n;
    }
  });
  return [...out].map(([c, d]) => [COLOURS[c], d]);
}

/** Ink around the shape, for light surfaces where white and gold would fade. */
function outline(rows: readonly string[]): string {
  const at = (x: number, y: number) => Boolean(COLOURS[rows[y]?.[x] ?? "."]);
  const width = Math.max(...rows.map((r) => r.length));
  let d = "";
  for (let y = -1; y <= rows.length; y++) {
    for (let x = -1; x <= width; x++) {
      if (!at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) d += `M${x} ${y}h1v1h-1z`;
    }
  }
  return d;
}

/** The pixels of a sprite, to place inside an <svg>. */
export function Pixels({ rows, outlined = false, className }: { rows: readonly string[]; outlined?: boolean; className?: string }) {
  return (
    <g className={className}>
      {outlined ? <path d={outline(rows)} fill={COLOURS.K} /> : null}
      {paths(rows).map(([fill, d]) => (
        <path key={fill} d={d} fill={fill} />
      ))}
    </g>
  );
}

/** A canvas `w` by `h` pixels large, each drawn `scale` screen pixels wide. */
export function Stage({
  w,
  h,
  scale,
  className = "",
  children,
}: {
  w: number;
  h: number;
  scale: number;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <svg
      viewBox={`-1 -1 ${w + 2} ${h + 2}`}
      width={(w + 2) * scale}
      height={(h + 2) * scale}
      shapeRendering="crispEdges"
      aria-hidden
      className={`block shrink-0 overflow-visible ${className}`}
    >
      {children}
    </svg>
  );
}

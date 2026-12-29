/** Small one-colour pixel signs for buttons and links, drawn as squares in the text colour. */

const GLYPHS = {
  right: ["....#...", "....##..", "########", "########", "....##..", "....#..."],
  up: ["########", "....####", "...##.##", "..##..##", ".##...##", "##......"],
  down: ["##....##", ".##..##.", "..####..", "...##..."],
  check: [".......#", "......##", "#....##.", "##..##..", ".####...", "..##...."],
  cross: ["##....##", ".##..##.", "..####..", "..####..", ".##..##.", "##....##"],
  plus: ["...##...", "...##...", "########", "########", "...##...", "...##..."],
  play: ["##......", "####....", "######..", "########", "########", "######..", "####....", "##......"],
  pause: ["###..###", "###..###", "###..###", "###..###", "###..###", "###..###", "###..###"],
  menu: ["##########", "##########", "..........", "##########", "##########", "..........", "##########", "##########"],
  star: ["....##....", "....##....", "...####...", "##########", ".########.", "..######..", "..######..", ".###..###.", ".##....##."],
} as const;

export type GlyphName = keyof typeof GLYPHS;

/** Every glyph's drawing, once per page; each use below only points to it. */
export function GlyphSheet() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden focusable="false">
      {Object.entries(GLYPHS).map(([name, rows]) => {
        let d = "";
        rows.forEach((row, y) => {
          for (const run of row.matchAll(/#+/g)) d += `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`;
        });
        return (
          <symbol key={name} id={`gg-${name}`} viewBox={`0 0 ${rows[0].length} ${rows.length}`}>
            <path d={d} />
          </symbol>
        );
      })}
    </svg>
  );
}

export function Glyph({ name, className = "" }: { name: GlyphName; className?: string }) {
  const w = GLYPHS[name][0].length;
  const h = GLYPHS[name].length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w * 2} height={h * 2} className={`gp-glyph ${className}`} aria-hidden focusable="false">
      <use href={`#gg-${name}`} />
    </svg>
  );
}

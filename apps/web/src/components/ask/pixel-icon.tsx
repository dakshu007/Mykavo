import type { CalloutKind } from "@/lib/ask/ui-callouts";

/**
 * Small pixel drawings in the same hand as Kavo's character: a flame for
 * critical, a warning sign, a light bulb and a tick. "#" is the main colour,
 * "+" the second one, "o" grey.
 */

const ART: Record<CalloutKind, { rows: string[]; main: string; second: string }> = {
  critical: {
    main: "#F04438",
    second: "#FFD400",
    rows: ["....#....", "...##.#..", "..###.##.", ".#####.#.", ".########", "##++####.", "##+++++##", ".##+++##.", "..#####.."],
  },
  warning: {
    main: "#F79009",
    second: "#2A1A00",
    rows: ["....#....", "...###...", "...#+#...", "..##+##..", "..##+##..", ".###+###.", ".#######.", "####+####", "#########"],
  },
  tip: {
    main: "#D9A400",
    second: "#FFE46B",
    rows: ["...###...", ".##+++##.", ".#+++++#.", "#+++++++#", ".#+++++#.", ".##+++##.", "...#+#...", "...ooo...", "...ooo..."],
  },
  ok: {
    main: "#12B76A",
    second: "#12B76A",
    rows: [".........", ".......##", "......###", "#....###.", "##..###..", "######...", ".####....", "..##.....", "........."],
  },
};

export function PixelIcon({ kind, size = 27, className = "" }: { kind: CalloutKind; size?: number; className?: string }) {
  const art = ART[kind];
  return (
    <svg viewBox="0 0 9 9" width={size} height={size} shapeRendering="crispEdges" aria-hidden className={`shrink-0 ${className}`}>
      {art.rows.flatMap((row, y) =>
        [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={c === "#" ? art.main : c === "o" ? "#8C8A7A" : art.second} />)),
      )}
    </svg>
  );
}

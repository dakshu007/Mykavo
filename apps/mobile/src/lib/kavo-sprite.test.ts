import { describe, expect, it } from "vitest";
import {
  bodyRows,
  EYES,
  EYES_Y,
  hatFor,
  mergeRects,
  outlinePath,
  snapScale,
  spritePaths,
  SPRITE_COLOURS,
  SPRITE_HEIGHT,
  SPRITE_WIDTH,
  type KavoHat,
} from "./kavo-sprite";

const HATS: KavoHat[] = ["none", "santa", "party"];

/** Paint a path back into cells, so the art itself can be compared. */
function cells(d: string): string[] {
  const out: string[] = [];
  for (const m of d.matchAll(/M(-?\d+) (-?\d+)h(\d+)v(\d+)h-\d+z/g)) {
    const [x, y, w, h] = m.slice(1).map(Number);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push(`${x + i},${y + j}`);
  }
  return out;
}

describe("Kavo's sprite", () => {
  it.each(HATS)("is the right size with hat %s", (hat) => {
    const rows = bodyRows(hat);
    expect(rows).toHaveLength(SPRITE_HEIGHT);
    for (const row of rows) expect(row).toHaveLength(SPRITE_WIDTH);
  });

  it.each(HATS)("draws every coloured pixel once, and nothing else, with hat %s", (hat) => {
    const rows = bodyRows(hat);
    const painted = spritePaths(rows).flatMap((p) => cells(p.d));
    const wanted = rows.flatMap((row, y) => [...row].flatMap((c, x) => (SPRITE_COLOURS[c] ? [`${x},${y}`] : [])));
    expect(painted.sort()).toEqual(wanted.sort());
  });

  it("puts the eyes on the body", () => {
    const rows = bodyRows("none");
    EYES.forEach((row, j) => [...row].forEach((c, x) => c === "K" && expect(rows[EYES_Y + j][x]).toBe("Y")));
  });

  it("the outline covers the whole sprite", () => {
    const rows = bodyRows("santa");
    const ink = new Set(cells(outlinePath(rows)));
    for (const p of spritePaths(rows)) for (const c of cells(p.d)) expect(ink.has(c)).toBe(true);
  });

  it("merges a solid block into one rectangle", () => {
    expect(mergeRects(4, 3, () => true)).toEqual([{ x: 0, y: 0, w: 4, h: 3 }]);
  });
});

describe("hatFor", () => {
  it("follows the calendar", () => {
    expect(hatFor(new Date(2026, 11, 22))).toBe("santa");
    expect(hatFor(new Date(2026, 11, 31))).toBe("party");
    expect(hatFor(new Date(2027, 0, 5))).toBe("party");
    expect(hatFor(new Date(2027, 0, 6))).toBe("none");
    expect(hatFor(new Date(2027, 6, 1))).toBe("none");
  });
});

describe("snapScale", () => {
  it("lands on whole screen pixels", () => {
    for (const density of [1, 1.5, 2, 2.625, 3, 3.5]) {
      const px = snapScale(2.6, density) * density;
      expect(px).toBeCloseTo(Math.round(px));
      expect(px).toBeGreaterThanOrEqual(1);
    }
  });
});

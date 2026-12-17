import { describe, expect, it } from "vitest";
import {
  BAR_HEIGHT,
  BAR_PADDING,
  barLayout,
  capsuleOffsetForFinger,
  indexAtPoint,
  indexAtX,
  itemOffset,
  MAX_PILL_WIDTH,
} from "./tab-geometry";

/**
 * The hold-and-sweep hit test.
 *
 * Worth testing on its own because every failure mode is silent: an off-by-one
 * sends you to the tab NEXT to the one under your thumb, and a wrong cancel
 * boundary either strands the gesture (never cancels) or makes the bar feel
 * like it drops your finger.
 *
 * Reference geometry: a 412dp phone with four tabs.
 *   pill = 412 - 2*16 - 64 - 10 = 306, item = (306 - 12) / 4 = 73.5
 *   tab 0 spans 6..79.5, tab 1 79.5..153, tab 2 153..226.5, tab 3 226.5..300
 */
const PHONE = barLayout(412, 4);
const at = (x: number) => indexAtX(x, 4, PHONE.itemWidth);

describe("barLayout", () => {
  it("gives the pill everything but the margins and the round button", () => {
    expect(PHONE.pillWidth).toBe(306);
    expect(PHONE.itemWidth).toBeCloseTo(73.5);
  });

  it("keeps every tab above the 44dp touch minimum on a 360dp phone", () => {
    const small = barLayout(360, 4);
    expect(small.itemWidth).toBeGreaterThanOrEqual(44);
  });

  it("stops growing on a tablet", () => {
    expect(barLayout(1200, 4).pillWidth).toBe(MAX_PILL_WIDTH);
  });

  it("never returns a negative width", () => {
    expect(barLayout(40, 4).pillWidth).toBe(0);
    expect(barLayout(412, 0).itemWidth).toBe(0);
  });
});

describe("indexAtX", () => {
  it("picks the tab the finger is inside", () => {
    expect(at(10)).toBe(0);
    expect(at(42)).toBe(0);
    expect(at(116)).toBe(1);
    expect(at(190)).toBe(2);
    expect(at(263)).toBe(3);
  });

  it("switches exactly at the segment boundary, with no dead gap", () => {
    expect(at(79)).toBe(0);
    expect(at(80)).toBe(1);
    expect(at(152.9)).toBe(1);
    expect(at(153)).toBe(2);
  });

  it("clamps at both ends rather than running off", () => {
    expect(at(0)).toBe(0);
    expect(at(-10)).toBe(0);
    expect(at(305)).toBe(3);
    expect(at(320)).toBe(3);
  });

  it("returns null once the finger leaves the pill, which cancels", () => {
    expect(at(-40)).toBeNull();
    expect(at(400)).toBeNull();
  });

  it("never returns an index outside the tab list", () => {
    for (const count of [1, 2, 3, 4, 5]) {
      const { itemWidth } = barLayout(412, count);
      for (let x = -60; x < 460; x += 3) {
        const index = indexAtX(x, count, itemWidth);
        if (index === null) continue;
        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(count);
      }
    }
  });

  it("has nothing to hit on an empty bar", () => {
    expect(indexAtX(10, 0, 50)).toBeNull();
  });
});

describe("indexAtPoint", () => {
  const point = (x: number, y: number) => indexAtPoint(x, y, 4, PHONE.itemWidth);

  it("behaves like indexAtX while the finger is on the bar", () => {
    for (const x of [-20, 0, 10, 80, 160, 300, 320, 400]) {
      expect(point(x, BAR_HEIGHT / 2)).toBe(at(x));
    }
  });

  it("tolerates a thumb wandering off the bar's height mid-sweep", () => {
    expect(point(190, -40)).toBe(2);
    expect(point(190, BAR_HEIGHT + 40)).toBe(2);
  });

  it("cancels once the finger is clearly away from the bar", () => {
    expect(point(190, -120)).toBeNull();
    expect(point(190, BAR_HEIGHT + 120)).toBeNull();
  });
});

describe("capsule placement", () => {
  it("rests on each tab's left edge", () => {
    expect(itemOffset(0, PHONE.itemWidth)).toBe(BAR_PADDING);
    expect(itemOffset(2, PHONE.itemWidth)).toBeCloseTo(BAR_PADDING + 147);
  });

  it("centres under the finger while dragged", () => {
    expect(capsuleOffsetForFinger(150, 4, PHONE.itemWidth)).toBeCloseTo(150 - PHONE.itemWidth / 2);
  });

  it("never leaves the pill, however far the finger goes", () => {
    expect(capsuleOffsetForFinger(-100, 4, PHONE.itemWidth)).toBe(BAR_PADDING);
    expect(capsuleOffsetForFinger(900, 4, PHONE.itemWidth)).toBeCloseTo(itemOffset(3, PHONE.itemWidth));
  });

  it("lands exactly on a tab when the finger is at its centre", () => {
    const centre = itemOffset(1, PHONE.itemWidth) + PHONE.itemWidth / 2;
    expect(capsuleOffsetForFinger(centre, 4, PHONE.itemWidth)).toBeCloseTo(itemOffset(1, PHONE.itemWidth));
  });
});

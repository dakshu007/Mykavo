/**
 * Geometry for the floating tab bar: how wide the pill and each tab are,
 * where the sliding capsule sits, and which tab a finger is over while it
 * holds and sweeps across the bar.
 *
 * Every function is a worklet: the hold-and-sweep gesture runs on the UI
 * thread and calls these directly, so the capsule follows the finger without
 * a round trip through JavaScript. The "worklet" directive is a plain string
 * statement everywhere else, so the same code runs in the unit tests.
 *
 * Kept out of the component so it can be unit-tested - importing anything
 * from react-native pulls its Flow source into the test runner, which cannot
 * parse it. Every failure mode here is silent (you land on the tab NEXT to
 * your thumb), so it is worth testing on its own.
 */

/** Height of the pill and diameter of the round button beside it. */
export const BAR_HEIGHT = 64;
/** Inset between the pill's edge and the capsule. */
export const BAR_PADDING = 6;
/** Space between the pill and the round button. */
export const BAR_GAP = 10;
/** Distance from the screen edges. */
export const BAR_MARGIN = 16;
/** The bar stops growing past this, so it stays a thumb's reach on tablets. */
export const MAX_PILL_WIDTH = 420;

export interface BarLayout {
  /** Width of the pill that holds the tabs. */
  pillWidth: number;
  /** Width of one tab, and of the capsule. */
  itemWidth: number;
}

/**
 * Pill and tab widths for a screen. The round button takes a fixed slot on
 * the right; the pill takes the rest, and its tabs share it equally - the
 * reference's wide, calm segments rather than tight icon circles.
 */
export function barLayout(screenWidth: number, count: number): BarLayout {
  "worklet";
  const available = screenWidth - BAR_MARGIN * 2 - BAR_HEIGHT - BAR_GAP;
  const pillWidth = Math.max(0, Math.min(MAX_PILL_WIDTH, available));
  const itemWidth = count > 0 ? (pillWidth - BAR_PADDING * 2) / count : 0;
  return { pillWidth, itemWidth };
}

/** Left edge of tab `index` (and of the capsule resting on it) inside the pill. */
export function itemOffset(index: number, itemWidth: number): number {
  "worklet";
  return BAR_PADDING + index * itemWidth;
}

/**
 * Where the capsule sits while a finger drags it: centred under the finger,
 * clamped so it never leaves the pill. This is what makes the capsule feel
 * carried rather than snapping from tab to tab.
 */
export function capsuleOffsetForFinger(x: number, count: number, itemWidth: number): number {
  "worklet";
  if (count <= 0) return BAR_PADDING;
  const min = BAR_PADDING;
  const max = BAR_PADDING + (count - 1) * itemWidth;
  return Math.min(max, Math.max(min, x - itemWidth / 2));
}

/**
 * Which tab a finger at `x` (relative to the pill's left edge) is over.
 *
 * Segments are contiguous, so there is no gap to blank the preview while a
 * finger sweeps through. Returns null once the finger leaves the pill by
 * more than `slop` - slide off the bar and lift to change nothing. The slop
 * exists because fingers are imprecise and the pill sits near the screen
 * edge; cancelling the instant a touch strays past the rounded end would
 * make the gesture feel brittle.
 */
export function indexAtX(x: number, count: number, itemWidth: number, slop = 24): number | null {
  "worklet";
  if (count <= 0 || itemWidth <= 0) return null;
  const width = BAR_PADDING * 2 + count * itemWidth;
  if (x < -slop || x > width + slop) return null;
  const index = Math.floor((x - BAR_PADDING) / itemWidth);
  return Math.min(count - 1, Math.max(0, index));
}

/**
 * How far above or below the pill a finger may stray before the drag counts
 * as cancelled. Generous: a thumb sweeping sideways near the bottom of a
 * phone does not travel in a straight line.
 */
export const VERTICAL_SLOP = 56;

/**
 * Which tab a finger at (x, y) is over - (0, 0) being the pill's top-left.
 *
 * The vertical check is the other half of "slide off and lift to cancel":
 * dragging straight up is how a thumb instinctively backs out, so lifting
 * well above the bar must not switch tabs.
 *
 * No default parameter may name a module constant in a worklet: the worklets
 * plugin unpacks captured constants at the top of the BODY, which runs after
 * the parameter defaults, so `height = BAR_HEIGHT` threw "Property
 * 'BAR_HEIGHT' doesn't exist" on the UI thread and closed the app on the
 * first tap on the bar. Defaults are resolved in the body instead
 * (worklets.test.ts checks every worklet for this).
 */
export function indexAtPoint(
  x: number,
  y: number,
  count: number,
  itemWidth: number,
  height?: number,
  slop?: number,
): number | null {
  "worklet";
  const barHeight = height === undefined ? BAR_HEIGHT : height;
  if (y < -VERTICAL_SLOP || y > barHeight + VERTICAL_SLOP) return null;
  return indexAtX(x, count, itemWidth, slop === undefined ? 24 : slop);
}

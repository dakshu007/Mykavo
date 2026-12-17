/**
 * How far the Ask Kavo composer must sit above the bottom of its screen.
 *
 * At rest it clears the floating tab bar. While the keyboard is up it sits
 * just above the keyboard, and the arithmetic has to work whichever way
 * Android handled the keyboard: either the window was resized (the screen
 * got shorter, so the keyboard covers nothing of it) or it was not (the
 * keyboard is drawn over the bottom of the screen, edge to edge). Measuring
 * how much the screen actually shrank and lifting by only the rest covers
 * both, so the composer is never pushed up twice or left under the keys.
 *
 * Pure, so it is unit-tested; the measuring lives in the screen.
 */

/** Space between the composer and the top of the keyboard. */
export const KEYBOARD_GAP = 10;

export function composerInset({
  keyboardHeight,
  shrink,
  rest,
}: {
  /** The keyboard's height, 0 when it is down. */
  keyboardHeight: number;
  /** How much shorter the screen is than with the keyboard down. */
  shrink: number;
  /** The inset at rest: clear of the tab bar. */
  rest: number;
}): number {
  const keyboard = Number.isFinite(keyboardHeight) ? Math.max(0, keyboardHeight) : 0;
  if (keyboard === 0) return rest;
  const resized = Number.isFinite(shrink) ? Math.max(0, shrink) : 0;
  return Math.max(0, keyboard - resized) + KEYBOARD_GAP;
}

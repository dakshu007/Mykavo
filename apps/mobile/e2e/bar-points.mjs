#!/usr/bin/env node
/**
 * Prints the pixel centres of the floating tab bar's tabs, for the smoke run.
 *
 * Reads a `uiautomator dump` XML on stdin and finds the round "Scans" button
 * (its accessibility label is unique). The pill sits immediately to its left,
 * BAR_GAP dp away, and is laid out exactly as src/lib/tab-geometry.ts says,
 * so the tab centres follow from the button's bounds and the screen density.
 *
 * Usage: node bar-points.mjs <densityDpi> <screenWidthPx> < dump.xml
 * Output (shell-sourceable):
 *   BAR_Y=1234
 *   TAB_HOME=123,1234  TAB_ASK=...  TAB_CHANGES=...  TAB_WEBSITES=...
 *   PILL_LEFT=..  PILL_RIGHT=..
 * Exits 1 when the button is not on screen.
 */

const BAR_HEIGHT = 64;
const BAR_PADDING = 6;
const BAR_GAP = 10;
const BAR_MARGIN = 16;
const MAX_PILL_WIDTH = 420;
const NAMES = ["HOME", "ASK", "CHANGES", "WEBSITES"];

const [densityArg, widthArg] = process.argv.slice(2);
const scale = Number(densityArg) / 160;
const screenWidthPx = Number(widthArg);
if (!Number.isFinite(scale) || scale <= 0 || !Number.isFinite(screenWidthPx)) {
  console.error("usage: bar-points.mjs <densityDpi> <screenWidthPx> < dump.xml");
  process.exit(2);
}

let xml = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (xml += d));
process.stdin.on("end", () => {
  const match = /content-desc="Scans(?:, one is running)?"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
  if (!match) {
    console.error("bar-points: the Scans button is not on screen");
    process.exit(1);
  }
  const [left, top, , bottom] = match.slice(1).map(Number);
  const y = Math.round((top + bottom) / 2);
  const widthDp = screenWidthPx / scale;
  const available = widthDp - BAR_MARGIN * 2 - BAR_HEIGHT - BAR_GAP;
  const pillWidth = Math.max(0, Math.min(MAX_PILL_WIDTH, available));
  const itemWidth = (pillWidth - BAR_PADDING * 2) / NAMES.length;
  const pillRight = left - BAR_GAP * scale;
  const pillLeft = pillRight - pillWidth * scale;
  console.log(`BAR_Y=${y}`);
  console.log(`PILL_LEFT=${Math.round(pillLeft)}`);
  console.log(`PILL_RIGHT=${Math.round(pillRight)}`);
  NAMES.forEach((name, i) => {
    const x = pillLeft + (BAR_PADDING + (i + 0.5) * itemWidth) * scale;
    console.log(`TAB_${name}=${Math.round(x)},${y}`);
  });
});

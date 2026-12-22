/** Ask Kavo's day and night look, kept on this device and applied to <html>. */

export type AskTheme = "day" | "night";
const KEY = "mykavo-ask-theme";

/**
 * Runs inline before the page paints, so a night reader never sees a flash
 * of the day theme. Day is the default: it is how Ask Kavo is meant to look.
 */
export const THEME_SCRIPT = `(function(){try{if(localStorage.getItem("${KEY}")==="night")document.documentElement.dataset.askTheme="night"}catch(e){}})()`;

/** What the theme should be when the page is reached without a full load (the script above did not run). */
export function preferredTheme(): AskTheme {
  try {
    return window.localStorage.getItem(KEY) === "night" ? "night" : "day";
  } catch {
    return "day";
  }
}

export function applyTheme(theme: AskTheme | null): void {
  if (theme === "night") document.documentElement.dataset.askTheme = "night";
  else delete document.documentElement.dataset.askTheme;
}

export function saveTheme(theme: AskTheme): void {
  applyTheme(theme);
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    // kept for this visit only
  }
}

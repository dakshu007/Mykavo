/**
 * Where the app has been: the current screen and a short trail of recent
 * screens and actions, kept in memory so a crash report can say what led up
 * to it. No dependencies, so the crash guard can import it without pulling
 * in the network or auth code.
 */

const MAX_TRAIL = 20;
let current = "";
const crumbs: string[] = [];

function stamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Record a step (a screen, a tap, a state change). Oldest steps drop off. */
export function addCrumb(text: string): void {
  crumbs.push(`${stamp()} ${text}`.slice(0, 160));
  if (crumbs.length > MAX_TRAIL) crumbs.splice(0, crumbs.length - MAX_TRAIL);
}

export function noteScreen(pathname: string): void {
  current = pathname.slice(0, 120);
  addCrumb(`screen ${current}`);
}

export function currentScreen(): string {
  return current;
}

/** The trail, oldest first. */
export function trail(): string[] {
  return [...crumbs];
}

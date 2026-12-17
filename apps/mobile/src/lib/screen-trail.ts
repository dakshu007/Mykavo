/**
 * The screen the app is on, kept in memory so a crash report can say where
 * the crash happened. No dependencies, so the crash guard can import it
 * without pulling in the network or auth code.
 */

let current = "";

export function noteScreen(pathname: string): void {
  current = pathname.slice(0, 120);
}

export function currentScreen(): string {
  return current;
}

/**
 * Copy text, without ever crashing for it.
 *
 * expo-clipboard is new in 1.3.0, and its module looks up its native half
 * the moment it is imported: on a binary built without it (a stale dev
 * client, an update that shipped JS ahead of a native rebuild) that lookup
 * throws, and because the chat imports it, the throw would take down the
 * Ask Kavo tab as soon as it is preloaded. So the module is loaded on first
 * use, inside a try, and a phone without it just reports "not copied".
 */

type ClipboardModule = { setStringAsync: (text: string) => Promise<boolean> };

let cached: ClipboardModule | null | undefined;

function load(): ClipboardModule | null {
  if (cached !== undefined) return cached;
  try {
    // Loaded lazily on purpose; see above.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cached = require("expo-clipboard") as ClipboardModule;
  } catch {
    cached = null;
  }
  return cached;
}

/** True once the text is on the clipboard. */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = load();
  if (!clipboard) return false;
  try {
    await clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}

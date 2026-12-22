/**
 * The voice that reads answers aloud. Browsers start with whichever voice the
 * system lists first, often a flat robotic one. This picks the clearest
 * female voice the device has, and offers the next best ones. Pure.
 */

export interface VoiceLike {
  name: string;
  lang: string;
}

/** Clear female voices by the name systems give them, best first within each kind. */
const GOOD = [
  "jessica", "ava", "emma", "jenny", "aria", "zoe", "samantha", "allison", "michelle", "sonia", "libby", "serena",
  "google us english", "google uk english female", "joelle", "nicky", "susan", "karen", "moira", "tessa", "natasha", "clara", "neerja", "zira", "hazel", "heera",
];
/** Male, joke or very old voices that are never the right default. */
const NEVER =
  /\b(david|mark|guy|daniel|alex|fred|ralph|junior|albert|bruce|aaron|arthur|gordon|rishi|oliver|thomas|george|ravi|male|bad news|good news|bahh|bells|boing|bubbles|cellos|jester|organ|superstar|trinoids|whisper|wobble|zarvox|grandma|grandpa|rocko|reed|eddy|flo|sandy|shelley|kathy|espeak)\b/i;

function score(v: VoiceLike, lang: string): number {
  const name = v.name.toLowerCase();
  if (NEVER.test(name.replace("female", ""))) return -1;
  const at = GOOD.findIndex((g) => name.includes(g));
  let s = at >= 0 ? 60 - at : 0;
  if (/natural|neural|premium/.test(name)) s += 100;
  else if (/enhanced|online/.test(name)) s += 50;
  if (/female/.test(name)) s += 20;
  const own = v.lang.replace("_", "-").toLowerCase();
  if (own === lang.toLowerCase()) s += 25;
  else if (own === "en-us") s += 12;
  return s;
}

/** The voices worth offering for a language, best first, at most six. */
export function bestVoices<T extends VoiceLike>(voices: readonly T[], lang: string): T[] {
  const base = lang.slice(0, 2).toLowerCase();
  const seen = new Set<string>();
  const ranked = voices
    .filter((v) => v.lang.slice(0, 2).toLowerCase() === base)
    .map((v) => ({ v, s: score(v, lang) }))
    .sort((a, b) => b.s - a.s)
    .filter(({ v }) => !seen.has(v.name) && seen.add(v.name));
  const good = ranked.filter((r) => r.s >= 0);
  return (good.length > 0 ? good : ranked).slice(0, 6).map((r) => r.v);
}

/** "Microsoft Ava Online (Natural) - English (United States)" is "Ava" to a person. */
export function voiceLabel(name: string): string {
  const short = name
    .replace(/^(Microsoft|Apple|Google)\s+/i, (m) => (/google/i.test(m) ? "Google " : ""))
    .replace(/\s*(Online|Desktop|Mobile)?\s*\((Natural|Premium|Enhanced)\)/i, "")
    .replace(/\s+-\s+.*$/, "")
    .replace(/\s+\([^)]*\)$/, "")
    .trim();
  return short || name;
}

/** Reading speeds, in the order the button steps through them. */
export const SPEEDS: readonly number[] = [1, 1.15, 1.3, 1.5, 0.85];

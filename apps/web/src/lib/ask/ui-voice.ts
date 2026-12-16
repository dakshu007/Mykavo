/**
 * Voice input for the composer: what was typed before the person started
 * speaking, plus what the browser heard, as one message. Pure.
 */

/** The composer text while dictating: the typed text, a space, then the words heard. */
export function withTranscript(base: string, heard: string, max = 4000): string {
  const words = heard.replace(/\s+/g, " ").trim();
  if (!words) return base.slice(0, max);
  const lead = base.trimEnd();
  return (lead ? `${lead} ${words}` : words).slice(0, max);
}

/** A short, human message for a speech recognition error code; null for ones not worth showing. */
export function voiceErrorMessage(code: string): string | null {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in your browser to dictate.";
    case "audio-capture":
      return "No microphone found.";
    case "network":
      return "Voice input needs a connection. Try again, or type instead.";
    case "no-speech":
      return "Didn't catch that. Press the mic and try again.";
    default:
      return null;
  }
}

import { describe, expect, it } from "vitest";
import { voiceErrorMessage, withTranscript } from "./ui-voice";

describe("voice input", () => {
  it("adds what was heard after the typed text", () => {
    expect(withTranscript("", " audit  my site ")).toBe("audit my site");
    expect(withTranscript("Check ", "acme.com please")).toBe("Check acme.com please");
    expect(withTranscript("Check", "")).toBe("Check");
    expect(withTranscript("abc", "defgh", 6)).toBe("abc de");
  });

  it("explains the errors worth showing", () => {
    expect(voiceErrorMessage("not-allowed")).toMatch(/blocked/);
    expect(voiceErrorMessage("aborted")).toBeNull();
    for (const code of ["not-allowed", "audio-capture", "network", "no-speech"]) {
      expect(voiceErrorMessage(code)).not.toMatch(/[–—]/);
    }
  });
});

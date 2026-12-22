import { describe, expect, it } from "vitest";
import { bestVoices, voiceLabel } from "@/lib/ask/ui-voices";
import { clampSidebarWidth, parseListenPrefs } from "@/lib/ask/ui-prefs";

const v = (name: string, lang = "en-US") => ({ name, lang });

describe("bestVoices", () => {
  it("starts with a clear female voice, whatever the system lists first", () => {
    const mac = [v("Albert"), v("Fred"), v("Daniel", "en-GB"), v("Samantha"), v("Ava (Premium)"), v("Zarvox"), v("Thomas", "fr-FR")];
    expect(bestVoices(mac, "en-US").map((x) => x.name)).toEqual(["Ava (Premium)", "Samantha"]);
    const edge = [v("Microsoft David - English (United States)"), v("Microsoft Zira - English (United States)"), v("Microsoft Jenny Online (Natural) - English (United States)")];
    expect(bestVoices(edge, "en-US")[0]!.name).toContain("Jenny");
    const chrome = [v("Google UK English Male", "en-GB"), v("Google UK English Female", "en-GB"), v("Google US English")];
    expect(bestVoices(chrome, "en-US").map((x) => x.name)).toEqual(["Google US English", "Google UK English Female"]);
  });
  it("prefers Jessica when the device has her", () => {
    expect(bestVoices([v("Samantha"), v("Jessica")], "en-US")[0]!.name).toBe("Jessica");
  });
  it("still offers something when only male voices exist, and nothing in another language", () => {
    expect(bestVoices([v("Daniel", "en-GB")], "en-US")).toHaveLength(1);
    expect(bestVoices([v("Thomas", "fr-FR")], "en-US")).toEqual([]);
  });
});

describe("voiceLabel", () => {
  it("shows just the name", () => {
    expect(voiceLabel("Microsoft Ava Online (Natural) - English (United States)")).toBe("Ava");
    expect(voiceLabel("Ava (Premium)")).toBe("Ava");
    expect(voiceLabel("Google US English")).toBe("Google US English");
  });
});

describe("saved choices", () => {
  it("ignores anything malformed", () => {
    expect(parseListenPrefs(null)).toEqual({ voice: null, speed: 1 });
    expect(parseListenPrefs('{"voice":5,"speed":99}')).toEqual({ voice: null, speed: 1 });
    expect(parseListenPrefs('{"voice":"Ava","speed":1.3}')).toEqual({ voice: "Ava", speed: 1.3 });
  });
  it("keeps the sidebar between its limits", () => {
    expect([clampSidebarWidth(10), clampSidebarWidth(300.4), clampSidebarWidth(9_999), clampSidebarWidth(Number.NaN)]).toEqual([220, 300, 420, 264]);
  });
});

import { describe, expect, it } from "vitest";
import { ANSWER_STYLES, isAnswerStyle, STYLE_LABELS, STYLE_OPEN, styleBlock } from "./answer-style";
import { toChatMessages } from "./display";

describe("answer styles", () => {
  it("adds nothing for the default", () => {
    expect(styleBlock("balanced")).toBeNull();
    expect(styleBlock(undefined)).toBeNull();
  });

  it("marks its instructions for the other two", () => {
    for (const style of ["simple", "technical"] as const) expect(styleBlock(style)?.startsWith(STYLE_OPEN)).toBe(true);
  });

  it("has a label for each and accepts only those", () => {
    for (const style of ANSWER_STYLES) {
      expect(isAnswerStyle(style)).toBe(true);
      expect(STYLE_LABELS[style].name).toBeTruthy();
    }
    for (const bad of ["pirate", null, 3, ""]) expect(isAnswerStyle(bad)).toBe(false);
  });

  it("is never shown back to the person", () => {
    const rows = [
      { role: "user", fromPerson: true, content: [{ type: "text", text: "Audit example.com" }, { type: "text", text: styleBlock("simple") }] },
    ];
    const shown = JSON.stringify(toChatMessages(rows));
    expect(shown).toContain("Audit example.com");
    expect(shown).not.toContain("answer_style");
  });
});

import { describe, expect, it } from "vitest";

import { KEYBOARD_GAP, composerInset } from "./keyboard-inset";

describe("composerInset", () => {
  const rest = 100;

  it("clears the tab bar while the keyboard is down", () => {
    expect(composerInset({ keyboardHeight: 0, shrink: 0, rest })).toBe(rest);
  });

  it("sits on the keyboard when it is drawn over the screen (edge to edge)", () => {
    expect(composerInset({ keyboardHeight: 300, shrink: 0, rest })).toBe(300 + KEYBOARD_GAP);
  });

  it("does not lift twice when the window was resized for the keyboard", () => {
    expect(composerInset({ keyboardHeight: 300, shrink: 300, rest })).toBe(KEYBOARD_GAP);
  });

  it("lifts by only the part a partial resize left covered", () => {
    expect(composerInset({ keyboardHeight: 300, shrink: 250, rest })).toBe(50 + KEYBOARD_GAP);
  });

  it("ignores nonsense measurements", () => {
    expect(composerInset({ keyboardHeight: Number.NaN, shrink: 0, rest })).toBe(rest);
    expect(composerInset({ keyboardHeight: -20, shrink: 0, rest })).toBe(rest);
    expect(composerInset({ keyboardHeight: 300, shrink: -50, rest })).toBe(300 + KEYBOARD_GAP);
    expect(composerInset({ keyboardHeight: 300, shrink: Number.POSITIVE_INFINITY, rest })).toBe(300 + KEYBOARD_GAP);
  });
});

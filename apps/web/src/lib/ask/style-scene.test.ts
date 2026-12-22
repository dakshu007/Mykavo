import { describe, expect, it } from "vitest";
import { createScene, nearestStop, sceneWeights } from "@/lib/ask/style-scene";

const seeded = () => {
  let n = 7;
  return () => (n = (n * 16807) % 2147483647) / 2147483647;
};
const average = (pos: number) => {
  const s = createScene(seeded());
  for (let i = 0; i < 60; i++) s.step(pos);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < s.pixels.length; i += 4) {
    r += s.pixels[i]!;
    g += s.pixels[i + 1]!;
    b += s.pixels[i + 2]!;
    expect(s.pixels[i + 3]).toBe(255);
  }
  return { r, g, b };
};

describe("the answer style scenes", () => {
  it("snaps to the nearest style", () => {
    expect([0, 0.49, 0.6, 1.4, 1.6, 2].map(nearestStop)).toEqual([0, 0, 1, 1, 2, 2]);
  });
  it("mixes neighbouring scenes and always adds up to one", () => {
    for (const p of [0, 0.3, 1, 1.7, 2]) expect(sceneWeights(p).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(sceneWeights(0)[0]).toBe(1);
    expect(sceneWeights(2)[2]).toBe(1);
  });
  it("draws a red fire for Technical and a cooler snow scene for Balanced", () => {
    const fire = average(2);
    const snow = average(1);
    expect(fire.r).toBeGreaterThan(fire.b * 1.5);
    expect(snow.b).toBeGreaterThan(snow.r);
  });
});

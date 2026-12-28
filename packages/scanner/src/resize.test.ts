import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { smallWebp } from "./resize";

describe("smallWebp", () => {
  it("makes a small copy and never enlarges", async () => {
    const big = await sharp({ create: { width: 800, height: 800, channels: 3, background: "#c33" } }).jpeg().toBuffer();
    const out = await smallWebp(big, 160);
    expect(out).not.toBeNull();
    const meta = await sharp(out!).metadata();
    expect([meta.format, meta.width]).toEqual(["webp", 160]);

    const tiny = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#c33" } }).png().toBuffer();
    expect((await sharp((await smallWebp(tiny, 160))!).metadata()).width).toBe(40);
  });

  it("returns null for something that is not a picture", async () => {
    expect(await smallWebp(new Uint8Array([1, 2, 3]), 160)).toBeNull();
  });
});

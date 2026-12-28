/**
 * A small square-ish copy of a stored picture, for places that show it tiny.
 * Its own entry point so the web app does not load the scanner with it.
 */

/** WebP at the given width; null when the picture cannot be read. */
export async function smallWebp(data: Uint8Array, width: number): Promise<Uint8Array | null> {
  try {
    const { default: sharp } = await import("sharp");
    // The pixel limit stops a crafted file from filling the memory.
    const out = await sharp(data, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

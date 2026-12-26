import { z } from "zod";
import { IMAGE_ID, MAX_IMAGE_BASE64, MAX_IMAGES, cleanImageName } from "@/lib/ask/images";

/** Base64 of the first three bytes of every JPEG (FF D8 FF). */
const JPEG_START = "/9j/";

/**
 * The pictures a request may bring. The browser sends JPEG only, so anything
 * else is refused. They are used for this request and never stored or logged.
 */
export const imagesSchema = z
  .array(
    z.object({
      id: z.string().regex(IMAGE_ID),
      name: z.string().max(300).transform(cleanImageName),
      data: z
        .string()
        .max(MAX_IMAGE_BASE64)
        .startsWith(JPEG_START)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    }),
  )
  .max(MAX_IMAGES);

/** Largest request an Ask Kavo route reads: three pictures and the longest history. */
export const MAX_ASK_BODY_BYTES = 5_000_000;

export function bodyTooLarge(request: Request): boolean {
  return Number(request.headers.get("content-length") ?? 0) > MAX_ASK_BODY_BYTES;
}

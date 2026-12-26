/**
 * Pictures attached to a question.
 *
 * A picture is kept in the person's own browser (ui-images.ts). It travels
 * with the question, is handed straight to the model, and is never written
 * to our database or storage: the 24-hour working copy only holds a note
 * with its id and file name. Every later request in the conversation brings
 * the latest pictures again, and `withImages` puts them back where the notes
 * are. A picture that was not sent (another device, or an older one) becomes
 * a line saying so, and what Kavo wrote about it is still in its answer.
 *
 * Pure, shared by the browser and the server.
 */

/** Pictures in one question, and the most any request carries for a conversation. */
export const MAX_IMAGES = 3;

/**
 * Longest base64 string for one picture. The browser aims well below it
 * (TARGET_IMAGE_BYTES); three of these still fit the host's request limit.
 */
export const MAX_IMAGE_BASE64 = 1_000_000;
export const TARGET_IMAGE_BYTES = 450_000;

/** The browser turns every picture into this. */
export const IMAGE_TYPE = "image/jpeg";

export const IMAGE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_NAME = 80;

/** What a question remembers about its picture. */
export interface ImageRef {
  id: string;
  name: string;
}

/** A picture on its way to Kavo: base64 JPEG, without the data: prefix. */
export interface SentImage extends ImageRef {
  data: string;
}

/** The note stored in place of a picture. Our own block type, so nothing a person types can pass for one. */
export interface ImageNote extends ImageRef {
  type: "kavo_image";
}

/** A file name safe to show and to put in a prompt: one line, no brackets or control characters. */
export function cleanImageName(name: string): string {
  const clean = name
    .replace(/[\u0000-\u001f\u007f<>"`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= MAX_NAME) return clean || "image";
  return `${clean.slice(0, MAX_NAME - 12).trimEnd()}...${clean.slice(-9)}`;
}

export function imageNote(image: ImageRef): ImageNote {
  return { type: "kavo_image", id: image.id, name: cleanImageName(image.name) };
}

export function isImageNote(block: unknown): block is ImageNote {
  if (!block || typeof block !== "object") return false;
  const b = block as Partial<ImageNote>;
  return b.type === "kavo_image" && typeof b.id === "string" && typeof b.name === "string";
}

type OutBlock =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: typeof IMAGE_TYPE; data: string } };

/** A stored message's content with its pictures back in place, ready for the model. */
export function withImages(content: unknown, sent: ReadonlyMap<string, string>): unknown {
  if (!Array.isArray(content) || !content.some(isImageNote)) return content;
  return content.flatMap((block): unknown[] => {
    if (!isImageNote(block)) return [block];
    const data = sent.get(block.id);
    const out: OutBlock[] = data
      ? [
          { type: "text", text: `Attached picture (${block.name}):` },
          { type: "image", source: { type: "base64", media_type: IMAGE_TYPE, data } },
        ]
      : [{ type: "text", text: `[The person attached a picture here (${block.name}). It stays in their browser and did not come with this message, so you cannot see it now.]` }];
    return out;
  });
}

/** The newest pictures of a conversation, oldest first: what a request brings along. */
export function latestImages(messages: readonly { role: string; images?: readonly ImageRef[] }[], max = MAX_IMAGES): ImageRef[] {
  const seen = new Set<string>();
  const out: ImageRef[] = [];
  for (let i = messages.length - 1; i >= 0 && out.length < max; i--) {
    const images = messages[i]!.images ?? [];
    for (let j = images.length - 1; j >= 0 && out.length < max; j--) {
      const image = images[j]!;
      if (seen.has(image.id)) continue;
      seen.add(image.id);
      out.unshift({ id: image.id, name: image.name });
    }
  }
  return out;
}

/** A question's text with its pictures named, for places that can only hold text. */
export function textWithImageNames(text: string, images: readonly ImageRef[] | undefined): string {
  if (!images?.length) return text;
  return `${text}\n${images.map((i) => `(attached picture: ${cleanImageName(i.name)})`).join("\n")}`;
}

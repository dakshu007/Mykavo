import { describe, expect, it } from "vitest";
import { toChatMessages } from "./display";
import { bodyTooLarge, imagesSchema } from "./image-input";
import { MAX_IMAGE_BASE64, cleanImageName, imageNote, isImageNote, latestImages, textWithImageNames, withImages } from "./images";
import { conversationToMarkdown } from "./ui-export";
import { fitSize, imagesToDrop } from "./ui-images";

const ref = (n: number) => ({ id: `picture-${n}`, name: `${n}.png` });

describe("pictures in a conversation", () => {
  it("names are one safe line", () => {
    expect(cleanImageName(" a\n<b>\u0000.png ")).toBe("a b .png");
    expect(cleanImageName("")).toBe("image");
    const long = cleanImageName(`${"x".repeat(200)}-end.png`);
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long).toMatch(/end\.png$/);
  });

  it("only our own note counts as a picture, never typed text", () => {
    expect(isImageNote(imageNote(ref(1)))).toBe(true);
    expect(isImageNote({ type: "text", text: '{"type":"kavo_image"}' })).toBe(false);
  });

  it("puts sent pictures back and leaves other content alone", () => {
    const plain = [{ type: "text", text: "hi" }];
    expect(withImages(plain, new Map())).toBe(plain);
    expect(withImages("hi", new Map())).toBe("hi");
    const out = withImages([imageNote(ref(1)), imageNote(ref(2)), ...plain], new Map([["picture-2", "/9j/two"]])) as { type: string }[];
    expect(out.map((b) => b.type)).toEqual(["text", "text", "image", "text"]);
  });

  it("brings the newest pictures, oldest first, each once", () => {
    const messages = [
      { role: "user", images: [ref(1), ref(2)] },
      { role: "assistant" },
      { role: "user", images: [ref(2), ref(3)] },
      { role: "user", images: [ref(4)] },
    ];
    expect(latestImages(messages).map((i) => i.id)).toEqual(["picture-2", "picture-3", "picture-4"]);
    expect(latestImages([{ role: "user" }])).toEqual([]);
  });

  it("shows a stored question with its pictures, without the note", () => {
    const rows = [{ role: "user", content: [imageNote(ref(1)), { type: "text", text: "Why?" }], fromPerson: true }];
    expect(toChatMessages(rows)).toEqual([{ role: "user", text: "Why?", images: [ref(1)] }]);
  });

  it("names pictures where only text fits", () => {
    expect(textWithImageNames("Why?", [ref(1)])).toBe("Why?\n(attached picture: 1.png)");
    expect(textWithImageNames("Why?", undefined)).toBe("Why?");
    expect(conversationToMarkdown({ title: "t", updatedAt: 0, messages: [{ role: "user", text: "Why?", images: [ref(1)] }] })).toContain("> (attached picture: 1.png)");
  });
});

describe("what a request may bring", () => {
  const image = { id: "picture-1", name: "a.png", data: "/9j/AAAA" };
  it("takes up to three JPEGs", () => {
    expect(imagesSchema.parse([image])).toEqual([image]);
    expect(imagesSchema.safeParse([image, image, image, image]).success).toBe(false);
  });
  it("refuses anything that is not a JPEG of a sane size", () => {
    for (const data of ["iVBORw0KGgo", "PHN2Zz4", "/9j/<script>", "https://example.com/a.jpg", `/9j/${"A".repeat(MAX_IMAGE_BASE64)}`]) {
      expect(imagesSchema.safeParse([{ ...image, data }]).success).toBe(false);
    }
    expect(imagesSchema.safeParse([{ ...image, id: "../x" }]).success).toBe(false);
  });
  it("turns away a body too large to read", () => {
    const post = (length: string) => new Request("https://ask.test/", { method: "POST", headers: { "content-length": length } });
    expect(bodyTooLarge(post("6000000"))).toBe(true);
    expect(bodyTooLarge(post("3000000"))).toBe(false);
  });
});

describe("keeping pictures on the device", () => {
  it("shrinks big pictures and never enlarges small ones", () => {
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
    const wide = fitSize(3840, 2160);
    expect(wide.width * wide.height).toBeLessThanOrEqual(1_910_000);
    expect(wide.width / wide.height).toBeCloseTo(16 / 9, 2);
    expect(fitSize(1000, 9000).height).toBe(2400);
    expect(fitSize(1, 100_000).width).toBe(1);
  });

  it("drops what no conversation uses, but not what is new, and the oldest over the limit", () => {
    const day = 86_400_000;
    const now = 10 * day;
    const kept = [
      { key: "used", id: "used", at: 0 },
      { key: "old", id: "old", at: 0 },
      { key: "new", id: "new", at: now - day },
    ];
    expect(imagesToDrop(kept, new Set(["used"]), now)).toEqual(["old"]);
    const many = Array.from({ length: 125 }, (_, i) => ({ key: `k${i}`, id: `k${i}`, at: i }));
    expect(imagesToDrop(many, new Set(many.map((m) => m.id)), now).sort()).toEqual(["k0", "k1", "k2", "k3", "k4"]);
  });
});

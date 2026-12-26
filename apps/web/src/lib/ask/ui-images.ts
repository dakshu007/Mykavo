"use client";

/**
 * Pictures attached to questions, kept in this browser (IndexedDB) and
 * nowhere else. Conversations in localStorage only name them. Each picture
 * is redrawn as a JPEG before it is kept: that makes it small enough to send,
 * and leaves out everything hidden in the file, such as where a photo was
 * taken. Every access is wrapped: without storage, pictures still work until
 * the page is closed.
 */

import { IMAGE_TYPE, MAX_IMAGE_BASE64, TARGET_IMAGE_BYTES, cleanImageName, type ImageRef, type SentImage } from "@/lib/ask/images";

export const ACCEPTED_IMAGES = "image/png,image/jpeg,image/webp,image/gif";
/** Larger files than this are not opened at all. */
const MAX_FILE_BYTES = 30_000_000;
/** Enough to read small text in a desktop screenshot, without paying for detail the model drops. */
const MAX_PIXELS = 1_900_000;
const MAX_EDGE = 2_400;

const DB = "mykavo-ask-images";
const STORE = "images";
/** Pictures kept on this device; the oldest go first. */
const MAX_KEPT = 120;
/** A picture no conversation names yet may belong to one still being written. */
const ORPHAN_MS = 2 * 24 * 60 * 60 * 1000;

interface KeptImage extends SentImage {
  key: string;
  owner: string;
  at: number;
}

/** What this page has seen, by id, for browsers without storage and for speed. */
const memory = new Map<string, SentImage>();
const keyOf = (owner: string, id: string) => `${owner}:${id}`;

/** The size a picture is redrawn at: never larger than it was. */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Which kept pictures can go: ones no conversation names any more, then the oldest over the limit. */
export function imagesToDrop(kept: readonly { key: string; id: string; at: number }[], named: ReadonlySet<string>, now: number): string[] {
  const orphans = kept.filter((k) => !named.has(k.id) && now - k.at > ORPHAN_MS);
  const gone = new Set(orphans.map((k) => k.key));
  const rest = kept.filter((k) => !gone.has(k.key)).sort((a, b) => b.at - a.at);
  return [...gone, ...rest.slice(MAX_KEPT).map((k) => k.key)];
}

export function imageSrc(image: { data: string }): string {
  return `data:${IMAGE_TYPE};base64,${image.data}`;
}

/** The pictures in a paste or a drop. */
export function imageFilesFrom(data: DataTransfer | null): File[] {
  return Array.from(data?.files ?? []).filter((f) => f.type.startsWith("image/"));
}

function openPicture(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const done = (fn: () => void) => () => {
      URL.revokeObjectURL(url);
      fn();
    };
    img.onload = done(() => resolve(img));
    img.onerror = done(() => reject(new Error("unreadable")));
    img.src = url;
  });
}

function draw(img: HTMLImageElement, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  // JPEG has no transparency: without this, see-through parts turn black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, IMAGE_TYPE, quality));
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(blob);
  });
}

/** A file made ready to keep and send. Throws an Error whose message can be shown to the person. */
export async function prepareImage(file: File): Promise<SentImage> {
  if (file.size > MAX_FILE_BYTES) throw new Error("That picture is too big. Use one under 30 MB.");
  let img: HTMLImageElement;
  try {
    img = await openPicture(file);
  } catch {
    throw new Error("Your browser couldn't open that picture. Use a PNG, JPG or WebP.");
  }
  let size = fitSize(img.naturalWidth || 1, img.naturalHeight || 1);
  let best: Blob | null = null;
  for (const quality of [0.88, 0.78, 0.66, 0.66, 0.66]) {
    // Still too heavy: from here, make it a little smaller each time as well.
    if (best && quality === 0.66) size = { width: Math.round(size.width * 0.85), height: Math.round(size.height * 0.85) };
    best = await draw(img, size.width, size.height, quality);
    if (!best || best.size <= TARGET_IMAGE_BYTES) break;
  }
  const data = best?.type === IMAGE_TYPE ? await toBase64(best) : "";
  if (!data || data.length > MAX_IMAGE_BASE64) throw new Error("Your browser couldn't prepare that picture. Try another one.");
  return { id: crypto.randomUUID(), name: cleanImageName(file.name || "image"), data };
}

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: "key" }).createIndex("owner", "owner");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Runs one job on the store; null when storage is unavailable or the job failed. */
async function withStore<T>(mode: IDBTransactionMode, job: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    let req: IDBRequest<T> | void;
    const settle = (value: T | null) => {
      db.close();
      resolve(value);
    };
    try {
      const tx = db.transaction(STORE, mode);
      tx.oncomplete = () => settle(req ? req.result : null);
      tx.onerror = () => settle(null);
      tx.onabort = () => settle(null);
      req = job(tx.objectStore(STORE));
    } catch {
      settle(null);
    }
  });
}

export async function keepImages(owner: string, images: readonly SentImage[]): Promise<void> {
  for (const i of images) memory.set(i.id, i);
  // Before it is known who is signed in, a picture lasts as long as the page.
  if (images.length === 0 || !owner) return;
  await withStore("readwrite", (store) => {
    images.forEach((i, n) => store.put({ ...i, key: keyOf(owner, i.id), owner, at: Date.now() + n } satisfies KeptImage));
  });
}

/** The pictures still on this device, in the order asked for. */
export async function loadImages(owner: string, refs: readonly ImageRef[]): Promise<SentImage[]> {
  const found = await Promise.all(
    refs.map(async (ref) => {
      const known = memory.get(ref.id);
      if (known || !owner) return known ?? null;
      const key = keyOf(owner, ref.id);
      const row = await withStore<KeptImage | undefined>("readonly", (store) => store.get(key) as IDBRequest<KeptImage | undefined>);
      if (!row?.data) return null;
      const image: SentImage = { id: row.id, name: row.name, data: row.data };
      memory.set(ref.id, image);
      return image;
    }),
  );
  return found.filter((i): i is SentImage => i !== null);
}

/** Tidy up: `named` are the ids every saved conversation still uses. */
export async function pruneImages(owner: string, named: ReadonlySet<string>): Promise<void> {
  const rows = await withStore<KeptImage[]>("readonly", (store) => store.index("owner").getAll(owner) as IDBRequest<KeptImage[]>);
  if (!rows?.length) return;
  await forget(imagesToDrop(rows, named, Date.now()));
}

/** Deleted with their conversation. */
export function forgetImages(owner: string, ids: readonly string[]): Promise<void> {
  for (const id of ids) memory.delete(id);
  return forget(ids.map((id) => keyOf(owner, id)));
}

async function forget(keys: readonly string[]): Promise<void> {
  if (keys.length === 0) return;
  await withStore("readwrite", (store) => {
    for (const key of keys) store.delete(key);
  });
}

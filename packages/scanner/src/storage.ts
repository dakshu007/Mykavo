/**
 * Artifact storage behind an interface (spec §8: screenshots never live in
 * PostgreSQL). Three backends:
 *
 * - LocalDiskStorage - development default (ARTIFACT_DIR).
 * - R2Storage - production (Cloudflare R2 free tier, S3-compatible API via
 *   aws4fetch SigV4 signing; zero egress fees). Both the worker and the
 *   Netlify-hosted web app authenticate with the same scoped API token.
 * - NetlifyBlobsStorage - legacy production backend (kept for the migration
 *   window and as a fallback).
 *
 * Select with ARTIFACT_STORE=r2 or ARTIFACT_STORE=netlify-blobs; anything
 * else means local disk.
 */

import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, normalize, relative, sep } from "node:path";

export interface ArtifactStorage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  /**
   * True if an object is already stored under this key.
   *
   * Exists so content-addressed screenshots can skip re-uploading bytes that
   * are already there (see scan-page.ts). A false negative only costs one
   * redundant upload, so implementations answer `false` when they cannot
   * tell rather than throwing.
   */
  exists(key: string): Promise<boolean>;
  /**
   * Total stored bytes and object count, for the admin usage page.
   *
   * Optional because only R2 can answer it meaningfully - and even there it
   * costs one Class A list request per 1,000 objects, so callers must treat
   * it as a sampled figure rather than something to call per request.
   * `truncated` is true when the walk hit its page budget, in which case the
   * numbers are a FLOOR, not a total. Reporting a truncated sum as if it
   * were complete would understate storage, which is the direction that
   * loses money quietly.
   */
  usage?(options?: { maxPages?: number }): Promise<StorageUsage>;
  /**
   * A time-limited URL that reads the object directly from storage.
   *
   * Optional: only R2 has one. Used for files too large to pass through a
   * serverless function (blog narration MP3s), where the app checks what may
   * be read and then redirects the browser to this URL.
   */
  signedUrl?(key: string, expiresSeconds: number): Promise<string>;
  /**
   * One page of the bucket's objects, in key order, with sizes and dates.
   *
   * Optional: R2 and local disk answer it. Each page is one Class A request
   * per 1,000 objects on R2, so the full walk is a nightly job (the storage
   * audit), never something a page view does. Resume a walk with the
   * `nextToken` of the previous page, or start after a key (`startAfter`)
   * to pick a time-bounded walk up again the next night.
   */
  listPage?(options?: ListPageOptions): Promise<ListPage>;
}

export interface ListPageOptions {
  startAfter?: string;
  continuationToken?: string;
  /** At most 1,000 (the S3 limit). */
  maxKeys?: number;
}

export interface ListedObject {
  key: string;
  size: number;
  lastModified: Date;
}

export interface ListPage {
  objects: ListedObject[];
  more: boolean;
  nextToken: string | null;
}

export interface StorageUsage {
  bytes: number;
  objects: number;
  truncated: boolean;
}

export class LocalDiskStorage implements ArtifactStorage {
  constructor(private readonly rootDir: string) {}

  private resolve(key: string): string {
    const safe = normalize(key).replace(/^(\.\.(\/|\\|$))+/, "");
    if (safe.includes("..")) throw new Error(`Unsafe artifact key: ${key}`);
    return join(this.rootDir, safe);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.resolve(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.resolve(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }

  /** Development only: walks the folder each call, which is fine for a laptop's handful of files. */
  async listPage(options: ListPageOptions = {}): Promise<ListPage> {
    const maxKeys = Math.min(Math.max(1, options.maxKeys ?? 1000), 1000);
    const all: ListedObject[] = [];
    const walk = async (dir: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.isFile()) {
          const info = await stat(path);
          all.push({ key: relative(this.rootDir, path).split(sep).join("/"), size: info.size, lastModified: info.mtime });
        }
      }
    };
    await walk(this.rootDir);
    all.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const after = options.continuationToken ?? options.startAfter;
    const rest = after ? all.filter((o) => o.key > after) : all;
    const objects = rest.slice(0, maxKeys);
    const more = rest.length > maxKeys;
    return { objects, more, nextToken: more ? objects[objects.length - 1]!.key : null };
  }
}

/** Blob store name shared by the worker (writer) and web app (reader). */
// Deliberately keeps the pre-rename name: every production screenshot/diff
// already lives in this Netlify Blobs store - renaming it would orphan them.
const BLOB_STORE_NAME = "fluxen-artifacts";

// Minimal structural type for the store - @netlify/blobs is ESM-only and
// loaded via dynamic import() (same pattern as lighthouse.ts), so its types
// aren't imported statically.
interface BlobStore {
  set(key: string, data: Blob): Promise<unknown>;
  get(key: string, opts: { type: "arrayBuffer" }): Promise<ArrayBuffer | null>;
  delete(key: string): Promise<void>;
}

export class NetlifyBlobsStorage implements ArtifactStorage {
  private storePromise: Promise<BlobStore> | null = null;

  constructor(
    private readonly credentials?: { siteID: string; token: string },
  ) {}

  private store(): Promise<BlobStore> {
    this.storePromise ??= import("@netlify/blobs").then(({ getStore }) =>
      this.credentials
        ? (getStore({ name: BLOB_STORE_NAME, ...this.credentials }) as BlobStore)
        : // Inside Netlify functions the site context is ambient.
          (getStore(BLOB_STORE_NAME) as BlobStore),
    );
    return this.storePromise;
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    const store = await this.store();
    await store.set(key, new Blob([new Uint8Array(data)], { type: contentType }));
  }

  async get(key: string): Promise<Buffer | null> {
    const store = await this.store();
    const buf = await store.get(key, { type: "arrayBuffer" });
    return buf ? Buffer.from(buf) : null;
  }

  async delete(key: string): Promise<void> {
    const store = await this.store();
    await store.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    const store = await this.store();
    // The legacy store has no metadata-only probe exposed through this
    // structural type, so this fetches the blob. Acceptable: the store is
    // legacy and R2 is the production backend.
    try {
      return (await store.get(key, { type: "arrayBuffer" })) !== null;
    } catch {
      return false;
    }
  }
}

/**
 * One page of an S3 ListObjectsV2 response.
 *
 * Parsed with regexes rather than an XML library on purpose: the only things
 * read are a sequence of integers and one opaque token in a fixed-shape
 * document, and object keys - the part that could contain hostile characters
 * - are never parsed at all. Pulling in an XML parser to read three fields
 * would be a dependency for nothing.
 *
 * Exported so the size arithmetic and the truncation handling can be tested
 * without a bucket, which is where the interesting mistakes live: an
 * unhandled `IsTruncated` silently reports a fraction of real storage.
 */
export function parseListObjectsPage(xml: string): {
  bytes: number;
  objects: number;
  more: boolean;
  nextToken: string | null;
} {
  let bytes = 0;
  let objects = 0;
  for (const match of xml.matchAll(/<Size>(\d+)<\/Size>/g)) {
    bytes += Number(match[1]);
    objects += 1;
  }
  const next = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml);
  const token = next && next[1].length > 0 ? next[1] : null;
  return {
    bytes,
    objects,
    more: /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml),
    nextToken: token,
  };
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Undo XML escaping in a key: named entities and numeric character references. */
function decodeXmlText(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return XML_ENTITIES[ref.toLowerCase()] ?? whole;
  });
}

/**
 * One ListObjectsV2 page as objects (key, size, date), for the storage audit.
 *
 * Same regex approach as parseListObjectsPage, one <Contents> block at a
 * time. Keys are only ever compared and passed back to DELETE, never
 * interpreted, so decoding the five XML entities is all they need. An entry
 * missing a field is skipped rather than guessed.
 */
export function parseListObjectsEntries(xml: string): ListPage {
  const objects: ListedObject[] = [];
  for (const block of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const body = block[1] ?? "";
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(body)?.[1];
    const size = /<Size>(\d+)<\/Size>/.exec(body)?.[1];
    const modified = /<LastModified>([^<]+)<\/LastModified>/.exec(body)?.[1];
    if (key === undefined || size === undefined || modified === undefined) continue;
    const lastModified = new Date(modified);
    if (Number.isNaN(lastModified.getTime())) continue;
    objects.push({ key: decodeXmlText(key), size: Number(size), lastModified });
  }
  const next = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml);
  return {
    objects,
    more: /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml),
    nextToken: next && next[1]!.length > 0 ? decodeXmlText(next[1]!) : null,
  };
}

/**
 * Cloudflare R2 via its S3-compatible endpoint. Keys are used verbatim as
 * object keys; the bucket stays PRIVATE - every read goes through an
 * authorized application route, never a public bucket URL.
 */
export class R2Storage implements ArtifactStorage {
  private clientPromise: Promise<{
    fetch: (input: string, init?: RequestInit) => Promise<Response>;
    sign: (
      input: string,
      init?: RequestInit & { aws?: { signQuery?: boolean } },
    ) => Promise<Request>;
  }> | null = null;

  constructor(
    private readonly config: {
      accountId: string;
      accessKeyId: string;
      secretAccessKey: string;
      bucket: string;
    },
  ) {}

  private client() {
    // aws4fetch is ESM-only - dynamic import, same pattern as @netlify/blobs.
    this.clientPromise ??= import("aws4fetch").then(
      ({ AwsClient }) =>
        new AwsClient({
          accessKeyId: this.config.accessKeyId,
          secretAccessKey: this.config.secretAccessKey,
          service: "s3",
          region: "auto",
        }),
    );
    return this.clientPromise;
  }

  private url(key: string): string {
    const encoded = key.split("/").map(encodeURIComponent).join("/");
    return `https://${this.config.accountId}.r2.cloudflarestorage.com/${this.config.bucket}/${encoded}`;
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    const client = await this.client();
    const body = new Uint8Array(data);
    const res = await client.fetch(this.url(key), {
      method: "PUT",
      headers: {
        "content-type": contentType,
        // R2 rejects a PUT with no Content-Length: 411 MissingContentLength.
        // Passing a Uint8Array body normally lets the runtime set it, and
        // plain Node does - which is why the worker uploads screenshots
        // happily. Next.js patches global fetch, and under that patch on
        // Netlify the same body goes out chunked with no length, so every
        // blog-image upload from the web app failed while the worker's
        // identical code path succeeded. Setting it explicitly makes the
        // request the same in every runtime instead of depending on one.
        "content-length": String(body.byteLength),
      },
      body,
    });
    if (!res.ok) {
      throw new Error(`R2 put failed for ${key}: ${res.status} ${await res.text()}`);
    }
  }

  async get(key: string): Promise<Buffer | null> {
    const client = await this.client();
    const res = await client.fetch(this.url(key), { method: "GET" });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`R2 get failed for ${key}: ${res.status} ${await res.text()}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  async delete(key: string): Promise<void> {
    const client = await this.client();
    const res = await client.fetch(this.url(key), { method: "DELETE" });
    // 404 is fine - delete is idempotent.
    if (!res.ok && res.status !== 404) {
      throw new Error(`R2 delete failed for ${key}: ${res.status} ${await res.text()}`);
    }
  }

  async signedUrl(key: string, expiresSeconds: number): Promise<string> {
    const client = await this.client();
    const url = new URL(this.url(key));
    // SigV4 presigned URLs last at most 7 days.
    url.searchParams.set("X-Amz-Expires", String(Math.min(Math.max(1, Math.floor(expiresSeconds)), 604800)));
    const signed = await client.sign(url.toString(), { method: "GET", aws: { signQuery: true } });
    return signed.url;
  }

  async exists(key: string): Promise<boolean> {
    const client = await this.client();
    // HEAD, not GET: this runs once per page per scan and only the status
    // code is needed. It is a Class B operation, the cheap kind.
    const res = await client.fetch(this.url(key), { method: "HEAD" });
    if (res.ok) return true;
    if (res.status === 404) return false;
    // Anything else (throttling, a blip) is answered as "not stored", which
    // costs one redundant upload rather than losing a screenshot.
    return false;
  }

  async listPage(options: ListPageOptions = {}): Promise<ListPage> {
    const client = await this.client();
    const url = new URL(`https://${this.config.accountId}.r2.cloudflarestorage.com/${this.config.bucket}`);
    url.searchParams.set("list-type", "2");
    url.searchParams.set("max-keys", String(Math.min(Math.max(1, options.maxKeys ?? 1000), 1000)));
    if (options.continuationToken) url.searchParams.set("continuation-token", options.continuationToken);
    else if (options.startAfter) url.searchParams.set("start-after", options.startAfter);
    const res = await client.fetch(url.toString(), { method: "GET" });
    if (!res.ok) {
      throw new Error(`R2 list failed: ${res.status} ${await res.text()}`);
    }
    // Truncated with no token is a protocol contradiction; the caller treats
    // it as a walk that could not finish rather than looping forever.
    return parseListObjectsEntries(await res.text());
  }

  /**
   * Walk the bucket with ListObjectsV2 and sum object sizes.
   *
   * R2 has no "how big is this bucket" API on the S3 endpoint, so the only
   * way to know is to add it up. That is one request per 1,000 objects, so
   * the walk is bounded by `maxPages` and reports `truncated` when it stops
   * early - a floor, clearly labelled, rather than a wrong total.
   *
   * The response is XML. Parsed with a regex over <Size> elements rather
   * than pulling in an XML library: the only thing read is a sequence of
   * integers in a fixed-shape document, and object keys (the part that could
   * contain hostile characters) are never parsed at all.
   */
  async usage(options: { maxPages?: number } = {}): Promise<StorageUsage> {
    const maxPages = Math.max(1, options.maxPages ?? 20);
    const client = await this.client();
    const base = `https://${this.config.accountId}.r2.cloudflarestorage.com/${this.config.bucket}`;

    let bytes = 0;
    let objects = 0;
    let token: string | null = null;

    for (let page = 0; page < maxPages; page += 1) {
      const url = new URL(base);
      url.searchParams.set("list-type", "2");
      url.searchParams.set("max-keys", "1000");
      if (token) url.searchParams.set("continuation-token", token);

      const res = await client.fetch(url.toString(), { method: "GET" });
      if (!res.ok) {
        throw new Error(`R2 list failed: ${res.status} ${await res.text()}`);
      }
      const page = parseListObjectsPage(await res.text());
      bytes += page.bytes;
      objects += page.objects;

      if (!page.more) return { bytes, objects, truncated: false };
      // Truncated with no token is a protocol contradiction; stop rather
      // than loop forever, and say the figure is incomplete.
      if (!page.nextToken) return { bytes, objects, truncated: true };
      token = page.nextToken;
    }

    return { bytes, objects, truncated: true };
  }
}

/** Read R2 config from env; throws if selected but incompletely configured. */
function r2StorageFromEnv(): R2Storage {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET ?? "mykavo";
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "ARTIFACT_STORE=r2 requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY",
    );
  }
  return new R2Storage({ accountId, accessKeyId, secretAccessKey, bucket });
}

export function getDefaultStorage(): ArtifactStorage {
  if (process.env.ARTIFACT_STORE === "r2") {
    return r2StorageFromEnv();
  }
  if (process.env.ARTIFACT_STORE === "netlify-blobs") {
    const siteID = process.env.NETLIFY_BLOBS_SITE_ID ?? process.env.NETLIFY_SITE_ID;
    const token = process.env.NETLIFY_BLOBS_TOKEN ?? process.env.NETLIFY_AUTH_TOKEN;
    // With explicit credentials (the worker, outside Netlify) authenticate
    // manually; without them rely on the ambient Netlify function context.
    return new NetlifyBlobsStorage(
      siteID && token ? { siteID, token } : undefined,
    );
  }
  const root = process.env.ARTIFACT_DIR ?? join(process.cwd(), ".data", "artifacts");
  return new LocalDiskStorage(root);
}

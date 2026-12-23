import { ProviderError, label, normalizeWordPressSite, type Credential, type FetchLike, type Provider, type VerifiedCredential } from "@/lib/ask/providers";
import { clipText, hostOf } from "@/lib/ask/tool-kit";
import { stripTags } from "@/lib/tools/html";

/** What the read-only services (more-services.ts, extra-services.ts, cloud-services.ts, dns-services.ts, site-services.ts, network-services.ts) share. */

/** What a service can be asked for: the connected_service tool's `what`. */
export type What = "builds" | "cdn" | "content" | "deploys" | "dns" | "domains" | "pages" | "posts" | "products" | "servers" | "site";

export interface Read {
  what: What;
  name?: string;
  fetchImpl?: FetchLike;
}

/** Reads one thing from a service. */
export type Reader = (cred: Credential, read: Read) => Promise<unknown>;
/** Checks a key before it is stored. `cred` is what will be stored; `input` is what was typed. */
export type Verify = (cred: Credential, input: Credential, fetchImpl?: FetchLike) => Promise<VerifiedCredential>;

export const enc = encodeURIComponent;
/** Lists stop at this size, so an answer is never cut in the middle of a row. */
const MAX_LIST_CHARS = 10_500;
export const bareHost = (s: string) => hostOf(s).replace(/^www\./, "");

/** Same name or same address, whole: never part of one. */
export function isSame(query: string, ...names: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  // Only an address has a host: "acme/shop" and "acme/docs" are two projects, not one site.
  const host = /^[^\s/]+\.[^\s/]+$/.test(bareHost(query)) ? bareHost(query) : null;
  return names.some((n) => !!n && (n.toLowerCase() === q || (host !== null && bareHost(n) === host)));
}

export function listed<T>(key: string, rows: T[], more = false): Record<string, unknown> {
  let size = 0;
  let shown = 0;
  while (shown < rows.length && (size += JSON.stringify(rows[shown]).length + 1) <= MAX_LIST_CHARS) shown++;
  const cut = shown < rows.length || more;
  return { [key]: rows.slice(0, shown), ...(cut ? { total: more ? `at least ${rows.length}` : rows.length, note: `Only the first ${shown} are listed.` } : {}) };
}

export const countLabel = (n: number, one: string, many: string, first?: string | null) =>
  `${n} ${n === 1 ? one : many}${first ? ` (${first}${n > 1 ? ", ..." : ""})` : ""}`;

/** "No app called x. Kavo can see: a, b." */
export function missing(service: string, noun: string, query: string, names: string[]): ProviderError["message"] {
  const seen = names.slice(0, 15).map((n) => clipText(n, 100)).join(", ");
  return `No ${service} ${noun} called "${query}". ${
    names.length ? `The connected key can see: ${seen}${names.length > 15 ? ` and ${names.length - 15} more` : ""}.` : "The connected key can't see any."
  } If the right one is missing, the key may belong to another account.`;
}

/** The end of a build log, without colour codes. */
export function logTail(text: string, max = 3_000): string {
  const clean = text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").replace(/\r+/g, "\n").replace(/section_(start|end):\d+:[^\n]*\n?/g, "").trim();
  return clean.length > max ? `...${clean.slice(-max)}` : clean;
}

export const refused = (err: unknown): err is ProviderError & { status: 401 | 403 } => err instanceof ProviderError && (err.status === 401 || err.status === 403);

/** The closest zone a domain belongs to: shop.example.com is in example.com. */
export function zoneFor<T>(query: string, zones: T[], nameOf: (z: T) => string): T | null {
  const host = bareHost(query);
  return (
    zones
      .filter((z) => nameOf(z) && (host === nameOf(z).toLowerCase() || host.endsWith(`.${nameOf(z).toLowerCase()}`)))
      .sort((a, b) => nameOf(b).length - nameOf(a).length)[0] ?? null
  );
}

export const bearer = (cred: Credential) => ({ authorization: `Bearer ${cred.token}` });

export const basic = (user: string, secret: string) => ({ authorization: `Basic ${Buffer.from(`${user}:${secret}`).toString("base64")}` });

/** The address of a tool people run themselves, without the page they copied it from (/job/shop, /app#/...). */
export const toolAddress = (provider: Provider, raw: string | undefined, pages: RegExp) =>
  normalizeWordPressSite((raw ?? "").trim().replace(/^((?:https?:\/\/)?[^/]+)(.*)$/i, (_, host: string, path: string) => host + path.replace(pages, "")), provider);

/** A repository's address without a username or token someone put in it. */
export const cleanRepo = (url: string | null | undefined) => url?.replace(/^([a-z+]+:\/\/)[^/@]*@/i, "$1") ?? null;

export const isoTime = (ms?: number | null) => (ms ? new Date(ms).toISOString() : null);

/** The first of these reads the key allows. A key made with only some permissions still connects. */
export async function firstAllowed<T>(reads: (() => Promise<T>)[]): Promise<T> {
  let error: unknown;
  for (const read of reads) {
    try {
      return await read();
    } catch (err) {
      if (!refused(err)) throw err;
      error ??= err;
    }
  }
  throw error;
}

export type RecordRow = { type: string | null; name: string | null; value: string | null; ttl?: number | null; priority?: number | null };

/** DNS: the domains there, or the records of the closest one to `name`. */
export async function readDns<T>(
  provider: Provider,
  name: string | undefined,
  zones: T[],
  nameOf: (z: T) => string,
  records: (z: T) => Promise<RecordRow[]>,
): Promise<Record<string, unknown>> {
  const names = zones.map(nameOf);
  if (!name) return listed("domains", names);
  const zone = zoneFor(name, zones, nameOf);
  if (!zone) throw new ProviderError(provider, 404, missing(label(provider), "domain", name, names));
  return { domain: nameOf(zone), ...listed("records", (await records(zone)).map((r) => ({ ...r, value: clipText(r.value, 200) }))) };
}

/** Rows with this name, or a clear "not there". Without a name, all of them. */
export function named<T>(provider: Provider, noun: string, name: string | undefined, rows: T[], namesOf: (r: T) => (string | null | undefined)[]): T[] {
  if (!name) return rows;
  const kept = rows.filter((r) => isSame(name, ...namesOf(r)));
  if (kept.length === 0) throw new ProviderError(provider, 404, missing(label(provider), noun, name, rows.map((r) => namesOf(r).find(Boolean) ?? "")));
  return kept;
}

/** Several things share that name (one app per team, "Build" in every project): say which there are, never pick one. */
export const several = (names: string[]) => ({ several: names.slice(0, 30), next: "More than one has that name. Ask again with one of these, written the same way." });

const NOT_CONTENT = /^(_.*|sys|id|uuid|nodeType|marks|markDefs|spans|direction|dimensions|variation|slice_label|link_type|isBroken)$/;
const MAX_FIELDS = 60;
const MAX_FIELD_CHARS = 4_000;

/** What every CMS answers for a name: the first three matches with their content, and the names of the rest. */
export function found<T>(rows: T[], total: number, view: (r: T) => Record<string, unknown>, content: (r: T) => unknown, textChars?: number): Record<string, unknown> {
  return { matches: total, entries: rows.slice(0, 3).map((r) => ({ ...view(r), ...contentFields(content(r), textChars) })), ...(rows.length > 3 ? { others: rows.slice(3, 20).map(view) } : {}), ...(rows.length === 0 ? { note: "Nothing published matches. Drafts are not included." } : {}) };
}

/** Text typed in an editor arrives as HTML. Only its words are kept. */
const words = (s: string) => (/<\/?[a-z][^>]*>/i.test(s) ? stripTags(s) : s);

/**
 * The words, numbers and switches in a CMS entry, as "price: 29", however deep the CMS nests them.
 * `textChars`: how much of one text is kept. A CMS with the whole page in one field needs more.
 */
export function contentFields(entry: unknown, textChars = 300): { fields: Record<string, string | number | boolean>; cut?: true } {
  const fields: Record<string, string | number | boolean> = {};
  let count = 0;
  let size = 0;
  let cut = false;
  const walk = (value: unknown, path: string, depth: number): void => {
    if (cut || value === null || value === undefined || value === "") return;
    if (typeof value === "object") {
      if (depth > 9) return;
      // A line of rich text: the words matter, not that it is a "paragraph".
      const line = value as { text?: unknown; spans?: unknown };
      if (typeof line.text === "string" && Array.isArray(line.spans)) return walk(line.text, path, depth + 1);
      for (const [k, v] of Object.entries(value)) if (!NOT_CONTENT.test(k)) walk(v, path ? `${path}.${k}` : k, depth + 1);
      return;
    }
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return;
    const shown = typeof value === "string" ? (clipText(words(value), textChars) ?? "") : value;
    if (count >= MAX_FIELDS || size + path.length + String(shown).length > MAX_FIELD_CHARS) {
      cut = true;
      return;
    }
    fields[path || "value"] = shown;
    count++;
    size += path.length + String(shown).length;
  };
  walk(entry, "", 0);
  return { fields, ...(cut ? { cut: true as const } : {}) };
}

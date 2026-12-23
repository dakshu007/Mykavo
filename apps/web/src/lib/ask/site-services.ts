import { ProviderError, serviceJson, type Credential, type FetchLike, type MoreProvider } from "@/lib/ask/providers";
import { basic, bearer, countLabel, enc, firstAllowed, found, isSame, listed, named, refused, toolAddress, type Reader, type Verify, type What } from "@/lib/ask/service-kit";
import { clipText } from "@/lib/ask/tool-kit";

/**
 * The fifth set of read-only services behind connected_service, for content,
 * stores and site builders: Strapi, Drupal, Contentstack, Builder.io, Magento,
 * Duda.
 *
 * Only GET requests. Strapi, Drupal and Magento live on the customer's own
 * host, so they go through the SSRF-pinned transport. Answers are built
 * field by field: a CMS can return an author's email or a file's storage
 * details next to the words Kavo needs. User accounts are never requested.
 */
export type SiteProvider = Extract<MoreProvider, "strapi" | "drupal" | "contentstack" | "builder" | "magento" | "duda">;

export const SITE_READS = {
  strapi: ["content"],
  drupal: ["content"],
  contentstack: ["content"],
  builder: ["content"],
  magento: ["products", "pages", "site"],
  duda: ["site", "pages"],
} as const satisfies Record<SiteProvider, readonly What[]>;

const invalid = (provider: SiteProvider, message: string) => new ProviderError(provider, 400, message);
/** One text field often holds the whole page in these, so more of it is kept. */
const PAGE_TEXT = 2_000;

/** What to look for: "https://acme.com/plans/our-pricing" is the page /plans/our-pricing, whose own part is our-pricing. */
export function pageQuery(name: string): { path: string; last: string; isPath: boolean } {
  const text = name.trim();
  const isPath = /^\S*\/\S*$/.test(text);
  const parts = text.replace(/^(https?:\/\/[^/]+|[^/\s]+\.[^/\s]+(?=\/))/i, "").replace(/[?#].*$/, "").split("/").filter(Boolean);
  return { path: `/${parts.join("/")}`, last: parts.at(-1) ?? "", isPath };
}

/** Reads several lists at once. One that is refused or gone is left out, unless none answers. */
async function eachList<T, R>(keys: T[], read: (key: T) => Promise<R[]>): Promise<R[]> {
  const parts = await Promise.all(keys.map(async (key) => {
    try {
      return { rows: await read(key), error: null };
    } catch (err) {
      if (!refused(err) && !(err instanceof ProviderError && err.status === 404)) throw err;
      return { rows: [], error: err };
    }
  }));
  const failed = parts.find((p) => p.error);
  if (failed && parts.every((p) => p.error)) throw failed.error;
  return parts.flatMap((p) => p.rows);
}

const newest = <T>(rows: T[], at: (r: T) => string | null | undefined) => [...rows].sort((a, b) => (at(b) ?? "").localeCompare(at(a) ?? ""));
/** The page that is exactly there comes before pages that only mention it. */
const exactFirst = <T>(rows: T[], exact: (r: T) => boolean) => [...rows.filter(exact), ...rows.filter((r) => !exact(r))];

// ---------- Strapi ----------
// user: the content types to read, as their API IDs. A read-only token can't list them.

type StrapiRow = Record<string, unknown> & { updatedAt?: string; publishedAt?: string };
const STRAPI_TYPE = /^[a-z0-9][a-z0-9-]{0,80}$/;
/** People's details, which Kavo never asks for, even when they are typed in here. */
const PEOPLE = /^(users?|customers?|orders?|contacts?|leads?|subscribers?|submissions?|form-submissions?)$/;
const MAX_TYPES = 8;
const strapiTypes = (raw: string | undefined) => [...new Set((raw ?? "").split(/[\s,]+/).map((t) => t.toLowerCase().replace(/^\/?(api\/)?/, "")).filter(Boolean))];

/** Storage details, record keeping, and anything about a person's account. */
const STRAPI_HIDDEN = /^(id|documentId|createdAt|updatedAt|publishedAt|createdBy|updatedBy|locale|localizations|formats|hash|ext|mime|size|sizeInBytes|width|height|focalPoint|provider|provider_metadata|previewUrl|email|username|password|blocked|confirmed|role|.*Token)$/;
function strapiContent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strapiContent);
  if (typeof value !== "object" || value === null) return value;
  const row = value as Record<string, unknown>;
  // Strapi 4 keeps the fields one level down.
  const fields = typeof row.attributes === "object" && row.attributes ? { ...row, ...(row.attributes as Record<string, unknown>), attributes: undefined } : row;
  // A line of rich text says it is a "paragraph". Only its words matter.
  const line = "children" in row || typeof row.text === "string";
  return Object.fromEntries(Object.entries(fields).filter(([k]) => !STRAPI_HIDDEN.test(k) && !(line && k === "type")).map(([k, v]) => [k, strapiContent(v)]));
}

async function strapiList(cred: Credential, type: string, query: string, fetchImpl?: FetchLike): Promise<{ rows: { type: string; row: StrapiRow }[]; total: number }> {
  const answer = await serviceJson<{ data?: StrapiRow | StrapiRow[] | null; meta?: { pagination?: { total?: number } } }>("strapi", `${cred.site}/api/${enc(type)}?${query}`, { headers: bearer(cred), secrets: [cred.token], hosted: true, fetchImpl });
  // A single type answers with one entry, not a list.
  const data = Array.isArray(answer.data) ? answer.data : answer.data ? [answer.data] : [];
  const flat = data.map((d) => ({ type, row: { ...d, ...(typeof d.attributes === "object" ? (d.attributes as StrapiRow) : {}) } }));
  return { rows: flat, total: answer.meta?.pagination?.total ?? flat.length };
}
const strapiTitle = (r: StrapiRow) => [r.title, r.name, r.heading, r.headline, r.label, r.slug].map((t) => (typeof t === "string" ? clipText(t, 160) : null)).find(Boolean) ?? null;

const readStrapi: Reader = async (cred, { name, fetchImpl }) => {
  const types = strapiTypes(cred.user);
  const view = ({ type, row }: { type: string; row: StrapiRow }) => ({ title: strapiTitle(row), type, slug: typeof row.slug === "string" ? row.slug : null, publishedAt: row.publishedAt ?? null, updatedAt: row.updatedAt ?? null });
  const read = (keys: string[], query: string) => eachList(keys, async (t) => (await strapiList(cred, t, query, fetchImpl)).rows);
  const sorted = (rows: Awaited<ReturnType<typeof read>>) => newest(rows, (r) => r.row.updatedAt);
  if (!name) return { contentTypes: types, ...listed("recent", sorted(await read(types, "sort=updatedAt:desc&pagination[pageSize]=10")).map(view)) };
  const type = types.find((t) => isSame(name, t));
  if (type) {
    const { rows, total } = await strapiList(cred, type, "populate=*&sort=updatedAt:desc&pagination[pageSize]=20", fetchImpl);
    return found(rows, total, view, (r) => strapiContent(r.row), PAGE_TEXT);
  }
  const { path, last, isPath } = pageQuery(name);
  const search = isPath ? last : name.trim();
  // A home page has no name of its own to look for.
  if (!search) return { contentTypes: types, note: "Ask for the home page by its content type, such as homepage." };
  const rows = exactFirst(sorted(await read(types, `populate=*&_q=${enc(search)}&pagination[pageSize]=10`)), (r) => typeof r.row.slug === "string" && [path, path.slice(1), last].includes(r.row.slug));
  return { ...found(rows, rows.length, view, (r) => strapiContent(r.row), PAGE_TEXT), searchedIn: types };
};

const verifyStrapi: Verify = async (cred, input, fetchImpl) => {
  cred.site = toolAddress("strapi", input.site, /\/(admin|api)(\/.*)?$/i);
  const types = strapiTypes(input.user);
  if (types.length === 0) throw invalid("strapi", "Enter the content types Kavo should read, such as articles, pages.");
  if (types.length > MAX_TYPES) throw invalid("strapi", `Enter up to ${MAX_TYPES} content types.`);
  const wrong = types.find((t) => !STRAPI_TYPE.test(t));
  if (wrong) throw invalid("strapi", `"${wrong.slice(0, 40)}" is not an API ID. It looks like articles or blog-posts.`);
  const people = types.find((t) => PEOPLE.test(t));
  if (people) throw invalid("strapi", `Leave out "${people}". Kavo never reads people's details.`);
  const totals = await Promise.all(types.map(async (t) => {
    try {
      return (await strapiList(cred, t, "pagination[pageSize]=1", fetchImpl)).total;
    } catch (err) {
      if (err instanceof ProviderError && err.status === 404) throw invalid("strapi", `Strapi has nothing published called "${t}". Use the plural API ID from the Content-Type Builder, such as articles. A single type uses its singular API ID.`);
      if (err instanceof ProviderError && err.status === 403) throw new ProviderError("strapi", 403, `The token works, but it can't read "${t}". Make a token with the Read-only type.`);
      throw err;
    }
  }));
  cred.user = types.join(", ");
  return { accountLabel: `${new URL(cred.site).hostname}: ${countLabel(totals.reduce((a, b) => a + b, 0), "published entry", "published entries")}`, credential: cred };
};

// ---------- Drupal ----------
// token: the user's password. JSON:API is part of Drupal, and only reads unless its owner changed that.

const drupal = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("drupal", `${cred.site}/jsonapi${path}`, { headers: { ...basic(cred.user ?? "", cred.token), accept: "application/vnd.api+json" }, secrets: [cred.token, Buffer.from(`${cred.user}:${cred.token}`).toString("base64")], hosted: true, fetchImpl });
type DrupalNode = { type?: string; attributes?: Record<string, unknown> & { title?: string; changed?: string; path?: { alias?: string | null } } };
type DrupalEntry = { links?: Record<string, unknown>; meta?: { links?: { me?: unknown } } };

const DRUPAL_TYPE = /^node--([a-z0-9_]{1,64})$/;
const drupalTypes = (entry: DrupalEntry) => Object.keys(entry.links ?? {}).flatMap((k) => DRUPAL_TYPE.exec(k)?.[1] ?? []);
const DRUPAL_HIDDEN = /^(drupal_internal__.*|revision_.*|langcode|default_langcode|content_translation_.*|status|title|created|changed|promote|sticky|path|comment|comment_node_.*|metatag_normalized)$/;

/** A rich text field arrives twice, raw and ready to show. One is enough. */
function drupalContent(node: DrupalNode): unknown {
  const text = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(text);
    if (typeof v !== "object" || v === null) return v;
    const { value, summary } = v as Record<string, unknown>;
    return "format" in v && "value" in v ? (summary ? { value, summary } : value) : v;
  };
  return Object.fromEntries(Object.entries(node.attributes ?? {}).filter(([k]) => !DRUPAL_HIDDEN.test(k)).map(([k, v]) => [k, text(v)]));
}

const readDrupal: Reader = async (cred, { name, fetchImpl }) => {
  const types = drupalTypes(await drupal<DrupalEntry>(cred, "", fetchImpl));
  const shown = types.slice(0, MAX_TYPES);
  const view = (n: DrupalNode) => ({ title: clipText(n.attributes?.title, 160), type: n.type?.replace(/^node--/, "") ?? null, path: n.attributes?.path?.alias ?? null, updatedAt: n.attributes?.changed ?? null });
  const read = async (keys: string[], limit: number, filter = "", brief = false) =>
    newest(await eachList(keys, async (t) => (await drupal<{ data?: DrupalNode[] }>(cred, `/node/${enc(t)}?filter[status]=1&sort=-changed&page[limit]=${limit}${filter}${brief ? `&fields[node--${t}]=title,path,changed` : ""}`, fetchImpl)).data ?? []), (n) => n.attributes?.changed);
  const partial = types.length > shown.length ? { searchedIn: shown, notSearched: types.slice(MAX_TYPES, 40) } : {};
  if (!name) return { contentTypes: types.slice(0, 60), ...listed("recent", (await read(shown, 8, "", true)).map(view)) };
  const type = types.find((t) => isSame(name.replace(/[\s-]+/g, "_"), t));
  if (type) {
    const rows = await read([type], 20);
    return found(rows, rows.length, view, drupalContent, PAGE_TEXT);
  }
  // Drupal can't look a page up by its address, so its title is searched, and the newest pages are compared by address.
  const { path, last, isPath } = pageQuery(name);
  const words = isPath ? last.replace(/[-_]+/g, " ") : name.trim();
  const exact = (n: DrupalNode) => isPath && n.attributes?.path?.alias === path;
  const byTitle = words ? await read(shown, 10, `&filter[t][condition][path]=title&filter[t][condition][operator]=CONTAINS&filter[t][condition][value]=${enc(words)}`) : [];
  const byAddress = isPath && !byTitle.some(exact) ? (await read(shown, 50)).filter(exact) : [];
  const rows = exactFirst([...byAddress, ...byTitle], exact);
  return { ...found(rows, rows.length, view, drupalContent, PAGE_TEXT), ...partial };
};

const verifyDrupal: Verify = async (cred, input, fetchImpl) => {
  cred.site = toolAddress("drupal", input.site, /\/(user|node|admin|jsonapi)(\/.*)?$/i);
  if (!cred.user) throw invalid("drupal", "Enter the username and its password.");
  let entry: DrupalEntry;
  try {
    entry = await drupal<DrupalEntry>(cred, "", fetchImpl);
  } catch (err) {
    if (err instanceof ProviderError && err.status === 404) throw invalid("drupal", "This site has no JSON:API. In Drupal, open Extend and switch on the JSON:API and HTTP Basic Authentication modules. Both come with Drupal.");
    throw err;
  }
  // Drupal does not refuse a wrong password here: it answers as if nobody signed in.
  if (!entry.meta?.links?.me) throw new ProviderError("drupal", 401, "Drupal did not accept the sign-in. Check the username and password, and that the HTTP Basic Authentication module is switched on. After several wrong tries Drupal blocks the user for a few hours.");
  const types = drupalTypes(entry);
  return { accountLabel: `${new URL(cred.site).hostname}: ${countLabel(types.length, "content type", "content types", types[0])}`, credential: cred };
};

// ---------- Contentstack ----------
// token: a delivery token, which only reads what is published in one environment. user: the stack's API key. site: region. team: environment.

const CONTENTSTACK_HOSTS: Record<string, string> = {
  us: "cdn.contentstack.io",
  eu: "eu-cdn.contentstack.com",
  au: "au-cdn.contentstack.com",
  "azure-na": "azure-na-cdn.contentstack.com",
  "azure-eu": "azure-eu-cdn.contentstack.com",
  "gcp-na": "gcp-na-cdn.contentstack.com",
  "gcp-eu": "gcp-eu-cdn.contentstack.com",
};
type StackType = { uid?: string; title?: string; options?: { is_page?: boolean } };
type StackEntry = Record<string, unknown> & { title?: string; url?: string; updated_at?: string };

const contentstack = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("contentstack", `https://${CONTENTSTACK_HOSTS[cred.site ?? "us"] ?? CONTENTSTACK_HOSTS.us}/v3/${path}`, { headers: { api_key: cred.user ?? "", access_token: cred.token }, secrets: [cred.token], fetchImpl });
const stackTypes = (cred: Credential, fetchImpl?: FetchLike) => contentstack<{ content_types?: StackType[]; count?: number }>(cred, "content_types?include_count=true", fetchImpl);
const stackEntries = async (cred: Credential, type: string, query: string, fetchImpl?: FetchLike) =>
  (await contentstack<{ entries?: StackEntry[] }>(cred, `content_types/${enc(type)}/entries?environment=${enc(cred.team ?? "")}&${query}`, fetchImpl)).entries ?? [];

const STACK_HIDDEN = /^(uid|locale|created_at|updated_at|created_by|updated_by|publish_details|ACL|parent_uid|is_dir|file_size|content_type|attrs)$/;
function stackContent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stackContent);
  if (typeof value !== "object" || value === null) return value;
  const row = value as Record<string, unknown>;
  // A line of rich text says it is a "p". Only its words matter.
  const line = "children" in row || typeof row.text === "string";
  return Object.fromEntries(Object.entries(row).filter(([k]) => !STACK_HIDDEN.test(k) && !(line && k === "type")).map(([k, v]) => [k, stackContent(v)]));
}

const readContentstack: Reader = async (cred, { name, fetchImpl }) => {
  const { content_types: all = [], count = all.length } = await stackTypes(cred, fetchImpl);
  // Pages first: a wrong price or title is usually on one.
  const types = [...all].sort((a, b) => Number(b.options?.is_page ?? false) - Number(a.options?.is_page ?? false)).filter((t) => t.uid);
  const shown = types.slice(0, MAX_TYPES);
  const view = ({ type, row }: { type: string; row: StackEntry }) => ({ title: clipText(row.title, 160), type, url: row.url ?? null, updatedAt: row.updated_at ?? null });
  const read = async (keys: StackType[], query: string) =>
    newest(await eachList(keys, async (t) => (await stackEntries(cred, t.uid ?? "", query, fetchImpl)).map((row) => ({ type: t.uid ?? "", row }))), (r) => r.row.updated_at);
  const partial = types.length > shown.length || count > all.length ? { searchedIn: shown.map((t) => t.uid), notSearched: types.slice(MAX_TYPES, 40).map((t) => t.uid) } : {};
  if (!name) return { contentTypes: types.slice(0, 60).map((t) => t.uid), ...listed("recent", (await read(shown, "desc=updated_at&limit=5")).map(view)) };
  const type = types.find((t) => isSame(name, t.uid, t.title));
  if (type) {
    const rows = await read([type], "desc=updated_at&limit=20");
    return found(rows, rows.length, view, (r) => stackContent(r.row), PAGE_TEXT);
  }
  const { path, last, isPath } = pageQuery(name);
  const words = (isPath ? last.replace(/[-_]+/g, " ") : name.trim()).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const query = { $or: [...(isPath ? [{ url: path }] : []), ...(words ? [{ title: { $regex: words, $options: "i" } }] : [])] };
  const rows = exactFirst(await read(shown, `query=${enc(JSON.stringify(query))}&limit=10`), (r) => isPath && r.row.url === path);
  return { ...found(rows, rows.length, view, (r) => stackContent(r.row), PAGE_TEXT), ...partial };
};

const verifyContentstack: Verify = async (cred, input, fetchImpl) => {
  const region = (input.site?.trim().toLowerCase() || "us").replace(/^(aws-)?(na|us)$/, "us").replace(/^aws-/, "");
  if (!(region in CONTENTSTACK_HOSTS)) throw invalid("contentstack", `The region is one of: ${Object.keys(CONTENTSTACK_HOSTS).join(", ")}.`);
  if (!cred.user) throw invalid("contentstack", "Enter the stack's API key.");
  const team = input.team?.trim();
  if (!team) throw invalid("contentstack", "Enter the environment the token is for, such as production.");
  Object.assign(cred, { site: region, team });
  try {
    const { content_types: types = [], count } = await stackTypes(cred, fetchImpl);
    const first = types.find((t) => t.uid)?.uid;
    if (first) {
      await stackEntries(cred, first, "limit=1", fetchImpl).catch((err: unknown) => {
        throw err instanceof ProviderError && err.status >= 400 && err.status < 500 ? new ProviderError("contentstack", err.status, `The key works, but not for the environment "${team.slice(0, 60)}". Enter the environment this delivery token was made for.`) : err;
      });
    }
    return { accountLabel: `${team}: ${countLabel(count ?? types.length, "content type", "content types", types[0]?.title)}`, credential: cred };
  } catch (err) {
    // A stack in another region looks like a wrong API key.
    if (err instanceof ProviderError && err.status === 412) throw new ProviderError("contentstack", 412, "Contentstack does not know that API key. Check it, and that the region is the one your stack is in.");
    throw err;
  }
};

// ---------- Builder.io ----------
// token: the public API key, which is in the website's own code and only reads. user: the models to read.

type BuilderEntry = { name?: string; published?: string; lastUpdated?: number; data?: Record<string, unknown> & { title?: string; url?: string } };
const BUILDER_MODEL = /^[a-z0-9][a-z0-9_-]{0,80}$/i;
const builderModels = (raw: string | undefined) => [...new Set((raw ?? "").split(/[\s,]+/).filter(Boolean))];
const builderEntries = async (cred: Credential, model: string, query: string, fetchImpl?: FetchLike) =>
  ((await serviceJson<{ results?: BuilderEntry[] }>("builder", `https://cdn.builder.io/api/v3/content/${enc(model)}?apiKey=${enc(cred.token)}&noTargeting=true&${query}`, { headers: {}, secrets: [cred.token], fetchImpl })).results ?? [])
    .filter((r) => (r.published ?? "published") === "published")
    .map((row) => ({ model, row }));

const BUILDER_CODE = /^(blocks|blocksString|cssCode|jsCode|tsCode|customFonts|state|inputs|httpRequests|themeId)$/;
/** How a block looks, or which picture it shows. What it says is what matters. */
const BUILDER_LOOK = /^(@.*|id|name|tagName|class|style|styles|src|srcset|image|images|sizes|noWebp|lazyLoad|aspectRatio|backgroundSize|backgroundPosition|breakpoints|css|html|code|space|width|height|maxWidth|stackColumnsAt|model|entry|key|color|type)$/i;
/** The words and links a visitor sees, in page order. */
function builderText(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) builderText(v, out);
  else if (typeof value === "object" && value !== null) {
    const row = value as Record<string, unknown>;
    if (row["@type"] === "@builder.io/sdk:Element") {
      builderText((row.component as { options?: unknown } | undefined)?.options, out);
      builderText(row.children, out);
      return out;
    }
    for (const [k, v] of Object.entries(row)) {
      if (BUILDER_LOOK.test(k)) continue;
      if (typeof v === "string" || typeof v === "number") out.push(/link|url|href/i.test(k) ? `Link: ${v}` : String(v));
      else builderText(v, out);
    }
  }
  return out;
}
const builderContent = (r: BuilderEntry) => ({ ...Object.fromEntries(Object.entries(r.data ?? {}).filter(([k]) => !BUILDER_CODE.test(k))), text: builderText(r.data?.blocks) });

const readBuilder: Reader = async (cred, { name, fetchImpl }) => {
  const models = builderModels(cred.user ?? "page");
  const view = ({ model, row }: { model: string; row: BuilderEntry }) => ({ title: clipText(row.data?.title ?? row.name, 160), model, url: row.data?.url ?? null, updatedAt: row.lastUpdated ? new Date(row.lastUpdated).toISOString() : null });
  const read = async (keys: string[], query: string) => (await eachList(keys, (m) => builderEntries(cred, m, query, fetchImpl))).sort((a, b) => (b.row.lastUpdated ?? 0) - (a.row.lastUpdated ?? 0));
  const names = () => read(models, "limit=100&fields=name,published,lastUpdated,data.title,data.url");
  if (!name) return { models, ...listed("recent", (await names()).map(view)) };
  const show = (rows: Awaited<ReturnType<typeof read>>) => found(rows, rows.length, view, (r) => builderContent(r.row), PAGE_TEXT);
  const model = models.find((m) => isSame(name, m));
  if (model) return show(await read([model], "limit=20"));
  const { path, isPath } = pageQuery(name);
  if (isPath) return show(await read(models, `limit=5&query.data.url=${enc(path)}`));
  const words = name.trim().toLowerCase();
  const wanted = (await names()).filter(({ row }) => [row.name, row.data?.title].some((t) => t?.toLowerCase().includes(words)));
  // Found by title in the short list. The first three are then read in full.
  const full = await Promise.all(wanted.slice(0, 3).map(async (w) => (w.row.data?.url ? (await builderEntries(cred, w.model, `limit=1&query.data.url=${enc(w.row.data.url)}`, fetchImpl))[0] : undefined) ?? w));
  return show([...full, ...wanted.slice(3)]);
};

const verifyBuilder: Verify = async (cred, input, fetchImpl) => {
  if (/^bpk-/i.test(cred.token)) throw invalid("builder", "That is a private key, which can change your content. Paste the Public API Key instead.");
  const models = builderModels(input.user || "page");
  if (models.length > MAX_TYPES || models.some((m) => !BUILDER_MODEL.test(m))) throw invalid("builder", `Enter up to ${MAX_TYPES} model names, such as page, blog-article.`);
  cred.user = models.join(", ");
  const rows = (await Promise.all(models.map((m) => builderEntries(cred, m, "limit=100&fields=name,published,data.title", fetchImpl)))).flat();
  if (rows.length === 0) throw invalid("builder", `The key works, but nothing is published in ${cred.user}. Enter the model names exactly as Builder.io shows them under Models.`);
  return { accountLabel: `${countLabel(rows.length, "published entry", "published entries")} in ${cred.user}`, credential: cred };
};

// ---------- Magento and Adobe Commerce ----------
// token: an integration's access token. Orders and customers are never requested.

const magento = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) => serviceJson<T>("magento", `${cred.site}/rest/V1/${path}`, { headers: bearer(cred), secrets: [cred.token], hosted: true, fetchImpl });
/** Magento's search: rows that match any of these. */
const magentoSearch = (any: [field: string, value: string, how: "eq" | "like"][], pageSize: number) =>
  [...any.map(([field, value, how], i) => ["field", field, "value", how === "like" ? `%${value}%` : value, "condition_type", how].reduce((q, part, n, all) => (n % 2 ? q : `${q}searchCriteria[filter_groups][0][filters][${i}][${part}]=${enc(all[n + 1] ?? "")}&`), "")), `searchCriteria[pageSize]=${pageSize}&searchCriteria[currentPage]=1`].join("");

type MagentoProduct = { sku?: string; name?: string; price?: number; status?: number; visibility?: number; type_id?: string; updated_at?: string; custom_attributes?: { attribute_code?: string; value?: unknown }[] };
type MagentoPage = { identifier?: string; title?: string; meta_title?: string | null; meta_description?: string | null; content?: string | null; update_time?: string; active?: boolean };
type MagentoStore = { code?: string; locale?: string; base_currency_code?: string; timezone?: string; base_url?: string; secure_base_url?: string };
const PRODUCT_FIELDS = "fields=items[sku,name,price,status,visibility,type_id,updated_at,custom_attributes],total_count";
const VISIBILITY: Record<number, string> = { 1: "hidden", 2: "in the catalog only", 3: "in search only", 4: "in the catalog and search" };

const readMagento: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "site") {
    const stores = await magento<MagentoStore[]>(cred, "store/storeConfigs", fetchImpl);
    return listed("stores", stores.map((s) => ({ code: s.code ?? null, address: s.secure_base_url ?? s.base_url ?? null, language: s.locale ?? null, currency: s.base_currency_code ?? null, timezone: s.timezone ?? null })));
  }
  const { path, last, isPath } = pageQuery(name ?? "");
  const slug = last.replace(/\.html?$/i, "");
  if (what === "pages") {
    const view = (p: MagentoPage) => ({ title: clipText(p.title, 160), url: p.identifier === "home" ? "/" : `/${p.identifier ?? ""}`, live: p.active ?? null, seoTitle: p.meta_title || null, seoDescription: clipText(p.meta_description || null, 300), updatedAt: p.update_time ?? null });
    const any: Parameters<typeof magentoSearch>[0] = !name ? [] : isPath ? [["identifier", path === "/" ? "home" : path.slice(1), "eq"], ...(slug ? [["title", slug.replace(/[-_]+/g, " "), "like"] as [string, string, "like"]] : [])] : [["title", name.trim(), "like"], ["identifier", name.trim(), "eq"]];
    const { items = [], total_count: total = 0 } = await magento<{ items?: MagentoPage[]; total_count?: number }>(cred, `cmsPage/search?${magentoSearch(any, 50)}`, fetchImpl);
    if (!name) return listed("pages", items.map(view), total > items.length);
    return found(exactFirst(items, (p) => isPath && `/${p.identifier}` === path), total, view, (p) => ({ content: p.content }), PAGE_TEXT);
  }
  const view = (p: MagentoProduct) => {
    const attribute = (code: string) => p.custom_attributes?.find((a) => a.attribute_code === code)?.value;
    const text = (code: string) => (typeof attribute(code) === "string" ? clipText(String(attribute(code)), 300) || null : null);
    const special = text("special_price");
    return { sku: p.sku ?? null, name: clipText(p.name, 160), price: p.price ?? null, ...(special ? { specialPrice: special, specialFrom: text("special_from_date"), specialTo: text("special_to_date") } : {}), enabled: p.status === undefined ? null : p.status === 1, shown: VISIBILITY[p.visibility ?? 0] ?? null, ...(p.type_id === "configurable" || p.type_id === "bundle" ? { note: "Its price comes from its options." } : {}), urlKey: text("url_key"), seoTitle: text("meta_title"), seoDescription: text("meta_description"), updatedAt: p.updated_at ?? null };
  };
  const any: Parameters<typeof magentoSearch>[0] = !name ? [] : isPath ? [["url_key", slug, "eq"], ["sku", name.trim(), "eq"]] : [["sku", name.trim(), "eq"], ["name", name.trim(), "like"]];
  const { items = [], total_count: total = 0 } = await magento<{ items?: MagentoProduct[]; total_count?: number }>(cred, `products?${magentoSearch(any, name ? 20 : 50)}&${PRODUCT_FIELDS}`, fetchImpl);
  if (!name) return listed("products", items.map(view), total > items.length);
  if (items.length === 0) return { matches: 0, products: [], note: "No product with that SKU, name or address." };
  const sorted = exactFirst(items, (p) => isSame(name, p.sku, p.name));
  // Stock is only in a product's own answer, and needs one more permission.
  const stock = await magento<{ extension_attributes?: { stock_item?: { qty?: number; is_in_stock?: boolean } } }>(cred, `products/${enc(sorted[0]?.sku ?? "")}?fields=extension_attributes[stock_item[qty,is_in_stock]]`, fetchImpl).then((p) => p.extension_attributes?.stock_item, () => undefined);
  return listed("products", sorted.map((p, i) => ({ ...view(p), ...(i === 0 && stock ? { inStock: stock.is_in_stock ?? null, quantity: stock.qty ?? null } : {}) })), total > items.length);
};

const verifyMagento: Verify = async (cred, input, fetchImpl) => {
  cred.site = toolAddress("magento", input.site, /\/(admin[^/]*|rest|index\.php)(\/.*)?$/i);
  try {
    // An access token made for only some of these still connects.
    await firstAllowed([
      () => magento(cred, "store/storeConfigs", fetchImpl),
      () => magento(cred, `products?${magentoSearch([], 1)}&fields=total_count`, fetchImpl),
      () => magento(cred, `cmsPage/search?${magentoSearch([], 1)}`, fetchImpl),
    ]);
  } catch (err) {
    if (refused(err)) throw new ProviderError("magento", err.status, "Magento refused the token. Check that it is the integration's Access Token, that the integration is active with the permissions in the steps, and that Allow OAuth Access Tokens to be used as standalone Bearer tokens is set to Yes.");
    if (err instanceof ProviderError && err.status === 404) throw new ProviderError("magento", 404, "No Magento API at that address. Enter the address of the store itself.");
    throw err;
  }
  return { accountLabel: `Store on ${new URL(cred.site).hostname}`, credential: cred };
};

// ---------- Duda ----------

type DudaSeo = { title?: string | null; description?: string | null; no_index?: boolean };
type DudaSite = { site_name?: string; site_domain?: string | null; site_default_domain?: string | null; canonical_url?: string | null; publish_status?: string; last_published_date?: string | null; modification_date?: string | null; certificate_status?: string | null; force_https?: boolean; site_seo?: DudaSeo | null };
type DudaPage = { title?: string; path?: string; draft_status?: string; seo?: DudaSeo | null };
const duda = <T>(cred: Credential, path: string, fetchImpl?: FetchLike) =>
  serviceJson<T>("duda", `https://${cred.site === "eu" ? "api.eu.duda.co" : "api.duda.co"}/api/sites/multiscreen${path}`, { headers: basic(cred.user ?? "", cred.token), secrets: [cred.token, Buffer.from(`${cred.user}:${cred.token}`).toString("base64")], fetchImpl });
const dudaSites = (cred: Credential, fetchImpl?: FetchLike) => duda<{ results?: DudaSite[]; total_responses?: number }>(cred, "?offset=0&limit=200&sort=LAST_PUBLISHED_DATE&direction=DESC", fetchImpl);
/** Duda's times are UTC, but do not say so. */
const dudaTime = (at?: string | null) => (at ? at.replace(/(\d)$/, "$1Z") : null);
const DUDA_STATUS: Record<string, string> = { PUBLISHED: "published", UNPUBLISHED: "taken offline", NOT_PUBLISHED_YET: "never published" };
const dudaSeo = (seo?: DudaSeo | null) => ({ seoTitle: clipText(seo?.title || null, 200), seoDescription: clipText(seo?.description || null, 300), noIndex: seo?.no_index ?? null });

const readDuda: Reader = async (cred, { what, name, fetchImpl }) => {
  if (what === "pages" && !name) throw new ProviderError("duda", 400, "Say which site: give its domain.");
  const { results = [], total_responses: total = 0 } = await dudaSites(cred, fetchImpl);
  const kept = named("duda", "site", name, results, (s) => [s.site_domain, s.site_default_domain, s.site_name, s.canonical_url]);
  const row = (s: DudaSite) => ({ site: s.site_domain || s.site_default_domain || s.site_name || null, status: DUDA_STATUS[s.publish_status ?? ""] ?? s.publish_status ?? null, lastPublished: dudaTime(s.last_published_date) });
  const site = kept[0];
  if (what === "pages") {
    const { results: pages = [] } = await duda<{ results?: DudaPage[] }>(cred, `/${enc(site?.site_name ?? "")}/pages`, fetchImpl);
    return { ...(site ? row(site) : {}), ...listed("pages", pages.map((p) => ({ title: clipText(p.title, 160), path: p.path ?? null, ...dudaSeo(p.seo), ...(p.draft_status ? { draft: true } : {}) }))) };
  }
  if (!name || !site) return listed("sites", kept.map(row), total > results.length);
  return { ...row(site), changed: dudaTime(site.modification_date), address: site.canonical_url ?? null, certificate: site.certificate_status?.toLowerCase().replace(/_/g, " ") ?? null, forcesHttps: site.force_https ?? null, ...dudaSeo(site.site_seo) };
};

const verifyDuda: Verify = async (cred, input, fetchImpl) => {
  if (!cred.user) throw invalid("duda", "Enter the API username and its password.");
  const region = input.site?.trim().toLowerCase() || "us";
  if (region !== "us" && region !== "eu") throw invalid("duda", "The region is us or eu.");
  cred.site = region;
  const { results = [], total_responses: total } = await dudaSites(cred, fetchImpl);
  return { accountLabel: countLabel(total ?? results.length, "site", "sites", results[0]?.site_domain || results[0]?.site_default_domain), credential: cred };
};

export const isSiteProvider = (p: MoreProvider): p is SiteProvider => p in SITE_READS;
export const SITE_READERS: Record<SiteProvider, Reader> = { strapi: readStrapi, drupal: readDrupal, contentstack: readContentstack, builder: readBuilder, magento: readMagento, duda: readDuda };
export const SITE_VERIFY: Record<SiteProvider, Verify> = { strapi: verifyStrapi, drupal: verifyDrupal, contentstack: verifyContentstack, builder: verifyBuilder, magento: verifyMagento, duda: verifyDuda };

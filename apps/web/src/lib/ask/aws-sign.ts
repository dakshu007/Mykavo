import { createHash, createHmac } from "node:crypto";

/**
 * AWS Signature Version 4 for the few read-only calls Ask Kavo makes, so the
 * whole AWS SDK is not needed. GET requests, and the JSON services
 * (CodeDeploy) that read with POST.
 * https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html
 */

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s, "utf8").digest();

/** RFC 3986 encoding, as AWS wants it: encodeURIComponent plus ! ' ( ) *. */
export function awsEncode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface AwsKeys {
  accessKeyId: string;
  secretAccessKey: string;
}

interface SignOptions {
  keys: AwsKeys;
  region: string;
  service: string;
  now?: Date;
  /** Signed too. */
  extra?: Record<string, string>;
}

/** The headers that authorize one GET. */
export const signAwsGet = (rawUrl: string, opts: SignOptions) => signAws("GET", rawUrl, "", opts);

/** The headers that authorize one POST with this exact body. */
export const signAwsPost = (rawUrl: string, body: string, opts: SignOptions) => signAws("POST", rawUrl, body, opts);

function signAws(method: "GET" | "POST", rawUrl: string, body: string, opts: SignOptions): Record<string, string> {
  const url = new URL(rawUrl);
  const amzDate = (opts.now ?? new Date()).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const signed: Record<string, string> = { host: url.host, "x-amz-date": amzDate };
  for (const [k, v] of Object.entries(opts.extra ?? {})) signed[k.toLowerCase()] = v.trim();
  const names = Object.keys(signed).sort();
  const signedHeaders = names.join(";");
  // The path is encoded once more on top of what the URL already carries.
  const path = url.pathname.split("/").map(awsEncode).join("/") || "/";
  const query = [...url.searchParams.entries()]
    .map(([k, v]): [string, string] => [awsEncode(k), awsEncode(v)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonical = [method, path, query, ...names.map((n) => `${n}:${signed[n]}`), "", signedHeaders, sha256(body)].join("\n");
  const scope = `${day}/${opts.region}/${opts.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${opts.keys.secretAccessKey}`, day), opts.region), opts.service), "aws4_request");
  const signature = hmac(key, toSign).toString("hex");
  // fetch sets the host header itself.
  const sent = Object.fromEntries(Object.entries(signed).filter(([k]) => k !== "host"));
  return {
    ...sent,
    authorization: `AWS4-HMAC-SHA256 Credential=${opts.keys.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

// ---------- XML answers (CloudFront, Route 53, STS) ----------

export interface XmlNode {
  name: string;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/gi, (whole, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? whole;
    const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** A small reader for AWS's plain XML: elements and text. Attributes, comments and doctypes are skipped, and nothing external is ever loaded. */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: "", children: [], text: "" };
  const stack: XmlNode[] = [root];
  const token = /<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>|([^<]+)/g;
  for (const m of xml.matchAll(token)) {
    const top = stack[stack.length - 1] ?? root;
    if (m[4] !== undefined) {
      top.text += m[4];
    } else if (m[2]) {
      if (m[1]) {
        if (stack.length > 1 && top.name === m[2]) stack.pop();
      } else {
        const node: XmlNode = { name: m[2], children: [], text: "" };
        top.children.push(node);
        if (!m[3]) stack.push(node);
      }
    }
  }
  return root;
}

/** Every element at a path below a node, e.g. all(root, "A", "Items", "B"). */
export function all(node: XmlNode | undefined, ...path: string[]): XmlNode[] {
  let level = node ? [node] : [];
  for (const name of path) level = level.flatMap((n) => n.children.filter((c) => c.name === name));
  return level;
}

/** The text of the first element at a path, or null. */
export function textAt(node: XmlNode | undefined, ...path: string[]): string | null {
  const found = all(node, ...path)[0];
  return found ? decodeXml(found.text).trim() || null : null;
}

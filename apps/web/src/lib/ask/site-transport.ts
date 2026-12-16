import { request as httpsRequest } from "node:https";
import type { IncomingHttpHeaders } from "node:http";
import { UnsafeUrlError, pinnedLookup, resolveSafeHost } from "@/lib/security/ssrf";

/**
 * Authenticated requests to a host the customer typed in (their WordPress
 * site, their Shopify store), for Ask Kavo (Beta) connected services.
 *
 * safeFetch only sends unauthenticated GETs, and these calls need an
 * Authorization header (and Shopify's token exchange is a POST), so this uses
 * the same SSRF primitives safeFetch is built on: the host is vetted
 * (denylist, DNS, every resolved address against private, loopback,
 * link-local, metadata and reserved ranges) and the socket is pinned to
 * exactly those addresses, so a second DNS answer can never move it. On top
 * of that: https only, no credentials or custom ports in the URL, redirects
 * are never followed (a redirect would carry the customer's credentials to
 * another host), a timeout, and a size cap on the response.
 *
 * Returns a standard Response so callers handle it like any other fetch.
 */

const MAX_BYTES = 3 * 1024 * 1024;

export class SiteTransportError extends Error {
  constructor(
    public readonly code: "UNSAFE" | "TIMEOUT" | "FAILED" | "TOO_LARGE",
    message: string,
  ) {
    super(message);
    this.name = "SiteTransportError";
  }
}

function toHeaders(raw: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      try {
        headers.append(name, item);
      } catch {
        // a header value fetch would refuse too
      }
    }
  }
  return headers;
}

/** Checks a URL may be called at all: https, default port, no credentials. Throws SiteTransportError. */
export function assertHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SiteTransportError("UNSAFE", "That address is not a valid URL.");
  }
  if (url.protocol !== "https:") throw new SiteTransportError("UNSAFE", "Only https addresses are allowed.");
  if (url.username || url.password) throw new SiteTransportError("UNSAFE", "The address must not contain a username or password.");
  if (url.port && url.port !== "443") throw new SiteTransportError("UNSAFE", "Custom ports are not allowed.");
  return url;
}

export async function pinnedSiteFetch(
  rawUrl: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {},
): Promise<Response> {
  const url = assertHttpsUrl(rawUrl);
  let addresses: Awaited<ReturnType<typeof resolveSafeHost>>;
  try {
    addresses = await resolveSafeHost(url.hostname);
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new SiteTransportError(
        "UNSAFE",
        err.code === "DNS_FAILURE" ? "The site's address could not be found." : "That address is not allowed.",
      );
    }
    throw new SiteTransportError("FAILED", "The site could not be reached.");
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, init.timeoutMs ?? 15_000);

  try {
    const { status, headers, body } = await new Promise<{ status: number; headers: Headers; body: Buffer }>((resolve, reject) => {
      const req = httpsRequest(
        url,
        {
          method: init.method ?? "GET",
          agent: false,
          lookup: pinnedLookup(addresses),
          signal: controller.signal,
          headers: {
            ...(init.headers ?? {}),
            "accept-encoding": "identity",
            ...(init.body !== undefined ? { "content-length": String(Buffer.byteLength(init.body)) } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          let received = 0;
          res.on("data", (chunk: Buffer) => {
            received += chunk.byteLength;
            if (received > MAX_BYTES) {
              res.destroy();
              reject(new SiteTransportError("TOO_LARGE", "The site sent too much data."));
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: toHeaders(res.headers), body: Buffer.concat(chunks) }));
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.end(init.body);
    });
    if (status < 200 || status > 599) throw new SiteTransportError("FAILED", "The site sent an unusable response.");
    const nullBody = status === 204 || status === 205 || status === 304;
    return new Response(nullBody ? null : new Uint8Array(body), { status, headers });
  } catch (err) {
    if (err instanceof SiteTransportError) throw err;
    if (timedOut) throw new SiteTransportError("TIMEOUT", "The site took too long to answer.");
    throw new SiteTransportError("FAILED", "The site could not be reached.");
  } finally {
    clearTimeout(timer);
  }
}

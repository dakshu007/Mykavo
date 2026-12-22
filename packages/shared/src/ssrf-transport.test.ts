import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * safeFetch against a real server. Loopback is (rightly) refused, so the name
 * resolves to a public address and only the socket is pointed at the local
 * server; the request itself is the one production sends.
 */
const local = vi.hoisted(() => ({ port: 0 }));
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "93.184.216.34", family: 4 }]) }));
vi.mock("node:http", async (original) => {
  const real = await original<typeof import("node:http")>();
  return {
    ...real,
    request: (url: URL, options: object, cb: (res: IncomingMessage) => void) =>
      real.request({ ...options, lookup: undefined, host: "127.0.0.1", port: local.port, path: url.pathname }, cb),
  };
});

import { safeFetch } from "./ssrf";

const seen: { method?: string; ifNoneMatch?: string }[] = [];
let server: Server;

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ method: req.method, ifNoneMatch: req.headers["if-none-match"] });
    if (req.url === "/broken-redirect") return void res.writeHead(304).end();
    if (req.headers["if-none-match"] === '"v1"') return void res.writeHead(304, { etag: '"v1"' }).end();
    res.writeHead(200, { etag: '"v1"', "content-type": "text/html" }).end("<h1>Hello</h1>");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  local.port = (server.address() as AddressInfo).port;
});
afterAll(() => void server.close());
beforeEach(() => void (seen.length = 0));

describe("safeFetch over the wire", () => {
  it("sends GET without a condition by default", async () => {
    const res = await safeFetch("http://site.example/");
    expect(res).toMatchObject({ status: 200, body: "<h1>Hello</h1>" });
    expect(seen).toEqual([{ method: "GET", ifNoneMatch: undefined }]);
  });

  it("sends HEAD when asked", async () => {
    const res = await safeFetch("http://site.example/", { method: "HEAD", readBody: () => false });
    expect(res.status).toBe(200);
    expect(seen[0].method).toBe("HEAD");
  });

  it("returns 304 for a copy that is still current, and the page when it is not", async () => {
    expect(await safeFetch("http://site.example/", { etag: '"v1"' })).toMatchObject({ status: 304, body: "" });
    expect(await safeFetch("http://site.example/", { etag: '"old"' })).toMatchObject({ status: 200, body: "<h1>Hello</h1>" });
  });

  it("still refuses a 304 nobody asked for", async () => {
    await expect(safeFetch("http://site.example/broken-redirect")).rejects.toMatchObject({ code: "FETCH_FAILED" });
  });
});

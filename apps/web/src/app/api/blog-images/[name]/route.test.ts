import { beforeEach, describe, expect, it, vi } from "vitest";

const { get, smallWebp } = vi.hoisted(() => ({ get: vi.fn(), smallWebp: vi.fn() }));
vi.mock("@mykavo/scanner/storage", () => ({ getDefaultStorage: () => ({ get }) }));
vi.mock("@mykavo/scanner/resize", () => ({ smallWebp }));

import { GET } from "./route";

const call = (name: string, query = "") =>
  GET(new Request(`https://mykavo.app/api/blog-images/${name}${query}`), { params: Promise.resolve({ name }) });

describe("GET /api/blog-images/[name]", () => {
  beforeEach(() => {
    get.mockReset().mockResolvedValue(new Uint8Array(1000));
    smallWebp.mockReset().mockResolvedValue(new Uint8Array(10));
  });

  it("serves the original without a size", async () => {
    const res = await call("abc.jpg");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect((await res.arrayBuffer()).byteLength).toBe(1000);
    expect(smallWebp).not.toHaveBeenCalled();
  });

  it("serves the small copy for the avatar size", async () => {
    const res = await call("abc.jpg", "?w=160");
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect((await res.arrayBuffer()).byteLength).toBe(10);
    expect(res.headers.get("cache-control")).toContain("immutable");
  });

  it("ignores any other size, so nobody can ask for endless versions", async () => {
    await call("abc.jpg", "?w=161");
    expect(smallWebp).not.toHaveBeenCalled();
  });

  it("falls back to the original, briefly cached, when the copy fails", async () => {
    smallWebp.mockResolvedValue(null);
    const res = await call("abc.jpg", "?w=160");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).not.toContain("immutable");
  });

  it("refuses names outside the store", async () => {
    expect((await call("..%2Fsecret.jpg")).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });
});

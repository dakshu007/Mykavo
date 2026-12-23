import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ posts: vi.fn(), authors: vi.fn() }));
vi.mock("@mykavo/database", () => ({
  prisma: { blogPost: { findMany: db.posts }, blogAuthor: { findMany: db.authors } },
}));
vi.mock("@/lib/youtube", async (original) => ({
  ...(await original<typeof import("@/lib/youtube")>()),
  getTutorialVideos: vi.fn().mockResolvedValue([]),
}));

import sitemap, { revalidate } from "./sitemap";

const at = new Date("2026-12-01T00:00:00Z");

describe("sitemap", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    db.posts.mockReset().mockResolvedValue([{ slug: "a-post", updatedAt: at }]);
    db.authors.mockReset().mockResolvedValue([{ slug: "an-author", updatedAt: at }]);
  });

  it("is never prerendered, because the build has no database", () => {
    expect(revalidate).toBe(0);
  });

  it("lists every post and author with its date", async () => {
    const entries = await sitemap();
    const find = (path: string) => entries.find((e) => e.url.endsWith(path));
    expect(find("/blog/a-post")).toMatchObject({ lastModified: at, priority: 0.7 });
    expect(find("/blog/author/an-author")).toMatchObject({ lastModified: at, priority: 0.5 });
    expect(new Set(entries.map((e) => e.url)).size).toBe(entries.length);
  });

  it("tries again after a database hiccup", async () => {
    db.posts.mockRejectedValueOnce(new Error("hiccup"));
    expect((await sitemap()).some((e) => e.url.endsWith("/blog/a-post"))).toBe(true);
    expect(db.posts).toHaveBeenCalledTimes(2);
  });

  it("fails rather than answer with a short list, even during a build", async () => {
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    db.posts.mockRejectedValue(new Error("database down"));
    await expect(sitemap()).rejects.toThrow("database down");
    expect(db.posts).toHaveBeenCalledTimes(3);
  });
});

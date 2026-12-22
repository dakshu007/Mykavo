import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";
import { askAddress, guestSignup, isAskHost, isMainHost, withoutHints } from "./host";

describe("Ask Kavo's address", () => {
  it("tells the two hosts apart, and leaves previews and localhost alone", () => {
    expect(isAskHost("ask.mykavo.app")).toBe(true);
    expect(isAskHost("ASK.mykavo.app:443")).toBe(true);
    expect(isAskHost("ask.mykavo.app.evil.example")).toBe(false);
    expect(isAskHost(null)).toBe(false);
    expect(isMainHost("mykavo.app")).toBe(true);
    for (const host of ["localhost:3000", "deploy-preview-1--mykavo.netlify.app", "ask.mykavo.app"]) expect(isMainHost(host)).toBe(false);
  });

  it("carries the question, the chat and other parameters across", () => {
    const url = new URL(askAddress({ q: "Why did /pricing & traffic drop?", utm_source: ["a", "b"], c: undefined }, { signedIn: false }));
    expect(url.origin + url.pathname).toBe("https://ask.mykavo.app/");
    expect(url.searchParams.get("q")).toBe("Why did /pricing & traffic drop?");
    expect(url.searchParams.getAll("utm_source")).toEqual(["a", "b"]);
    expect(url.searchParams.has("c")).toBe(false);
    expect(url.searchParams.has("in")).toBe(false);
  });

  it("sends a guest who asked on the landing page to sign up, with the question kept", () => {
    const to = guestSignup({ q: " Why did /pricing & traffic drop? ", go: "1" }, false);
    const next = new URL(to ?? "", "https://mykavo.app").searchParams.get("next");
    expect(new URL(next ?? "", "https://mykavo.app").searchParams.get("q")).toBe("Why did /pricing & traffic drop?");
    expect(guestSignup({ q: "x", go: "1" }, true)).toBeNull();
    expect(guestSignup({ q: "x" }, false)).toBeNull();
    expect(guestSignup({ q: "  ", go: "1" }, false)).toBeNull();
    expect(askAddress({ q: "x", go: "1" }, { signedIn: false })).toBe("https://ask.mykavo.app/?q=x");
  });

  it("adds the hints only for someone signed in, never from the caller's own URL", () => {
    expect(askAddress({ in: "1", w: "ws_evil" }, { signedIn: false, workspaceId: "ws_1" })).toBe("https://ask.mykavo.app/");
    expect(askAddress({ w: "ws_evil" }, { signedIn: true, workspaceId: "ws_1" })).toBe("https://ask.mykavo.app/?in=1&w=ws_1");
    expect(withoutHints("https://ask.mykavo.app/?in=1&w=ws_1&c=abc#x")).toBe("/?c=abc#x");
  });
});

describe("routing on ask.mykavo.app", () => {
  const forAsk = <T extends { has?: ReadonlyArray<{ type: string; value?: string }> }>(rules: T[]) =>
    rules.filter((r) => r.has?.some((h) => h.type === "host" && h.value === "ask.mykavo.app"));

  it("serves the app at / and never redirects its own address", async () => {
    const rewrites = await nextConfig.rewrites!();
    const before = Array.isArray(rewrites) ? rewrites : rewrites.beforeFiles!;
    expect(forAsk(before)).toEqual([expect.objectContaining({ source: "/", destination: "/ask" })]);
    const redirects = forAsk(await nextConfig.redirects!());
    expect(redirects.map((r) => [r.source === "/ask", r.permanent])).toEqual([
      [true, false],
      [false, false],
    ]);
  });

  it("keeps its files and API, and sends every other page to mykavo.app", async () => {
    const rule = forAsk(await nextConfig.redirects!())[1]!;
    const pattern = new RegExp(`^/${rule.source.slice("/:path".length)}$`);
    for (const stays of ["/api/ask/chat", "/_next/static/a.js", "/ask/kavo-loader.svg", "/icon.png", "/ask", "/"]) {
      expect(pattern.test(stays), stays).toBe(false);
    }
    for (const goes of ["/pricing", "/dashboard/websites/new", "/ask-kavo", "/blog/a-post", "/askew"]) {
      expect(pattern.test(goes), goes).toBe(true);
    }
  });
});

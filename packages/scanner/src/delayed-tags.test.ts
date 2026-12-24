/**
 * Delayed analytics tags, on a real Chromium with a local origin server. The
 * SSRF resolver is stubbed as in scan-page.egress.test.ts: "site.test" is the
 * local server and every other host is refused, so the tag scripts themselves
 * never load; as in any scan, their <script> element is what is recorded.
 *
 * Skipped when Playwright's Chromium is not installed. Set
 * SCANNER_TEST_CHROMIUM to point at another Chromium binary.
 */

import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser } from "playwright";
import { identifyScriptService, type SafeAddress } from "@mykavo/shared";
import type { ArtifactStorage } from "./storage";

const stub = vi.hoisted(() => ({
  resolver: async (hostname: string): Promise<SafeAddress[]> => {
    if (hostname.toLowerCase() === "site.test") return [{ address: "127.0.0.1", family: 4 }];
    const { UnsafeUrlError } = await import("@mykavo/shared/ssrf");
    throw new UnsafeUrlError("BLOCKED_IP", "This host resolves to a blocked address.");
  },
}));

vi.mock("@mykavo/shared", async () => {
  const actual = await vi.importActual<typeof import("@mykavo/shared")>("@mykavo/shared");
  return {
    ...actual,
    createSafeHostResolver: () => stub.resolver,
    assertSafeUrl: (url: string | URL) => actual.assertSafeUrl(url, { resolver: stub.resolver }),
  };
});

import { TagRecheckBudget } from "./delayed-tags";
import { startEgressProxy, type EgressProxy } from "./egress-proxy";
import { scanPage } from "./scan-page";
import type { ScanPageOptions } from "./types";

describe("TagRecheckBudget", () => {
  it("stops waiting for a tag that is gone from the whole website", () => {
    const budget = new TagRecheckBudget();
    for (let i = 0; i < 5; i++) {
      expect(budget.worthChecking(["Google Analytics"])).toEqual(["Google Analytics"]);
      budget.record({ found: [], missing: ["Google Analytics"] });
    }
    expect(budget.worthChecking(["Google Analytics", "Meta Pixel"])).toEqual(["Meta Pixel"]);
  });

  it("keeps looking when the tag loads late on other pages, up to a limit", () => {
    const budget = new TagRecheckBudget();
    budget.record({ found: ["Google Analytics"], missing: [] });
    for (let i = 0; i < 39; i++) budget.record({ found: [], missing: ["Google Analytics"] });
    expect(budget.worthChecking(["Google Analytics"])).toEqual(["Google Analytics"]);
    budget.record({ found: [], missing: ["Google Analytics"] });
    expect(budget.worthChecking(["Google Analytics"])).toEqual([]);
  });

  it("is not affected by pages that needed no second look", () => {
    const budget = new TagRecheckBudget();
    for (let i = 0; i < 10; i++) budget.record(null);
    expect(budget.worthChecking(["Google Analytics"])).toEqual(["Google Analytics"]);
  });
});

const chromiumPath = process.env.SCANNER_TEST_CHROMIUM ?? chromium.executablePath();

const storage: ArtifactStorage = {
  put: async () => {},
  exists: async () => false,
} as unknown as ArtifactStorage;

const ADD = `function add(src) { const s = document.createElement("script"); s.src = src; document.head.append(s); }`;
const GTAG = "https://www.googletagmanager.com/gtag/js?id=G-TEST";
const QUEUE = `window.dataLayer = []; function gtag() { dataLayer.push(arguments); } gtag("js", new Date()); gtag("config", "G-TEST");`;
/** The way MyKavo's own site does it (use-engaged.ts). */
const onInteraction = (js: string) =>
  `for (const e of ["pointerdown", "pointermove", "keydown", "touchstart", "wheel", "scroll"]) addEventListener(e, () => { ${js} }, { once: true });`;

const PAGES: Record<string, string> = {
  "/direct": `<script src="${GTAG}"></script>`,
  "/interaction": `<script>${ADD} ${QUEUE} ${onInteraction(`add("${GTAG}"); add("https://cdn.other.test/widget.js"); add("/late.js")`)}</script>`,
  "/timer": `<script>${ADD} addEventListener("load", () => setTimeout(() => add("${GTAG}"), 4000));</script>`,
  "/removed": `<script>${ADD}</script>`,
  "/snippet-left": `<script>${QUEUE}</script>`,
  "/moves-on": `<script>${onInteraction(`location.href = "/direct"`)}</script>`,
  "/error": `<script>${ADD} ${onInteraction(`add("${GTAG}")`)}</script>`,
};

let server: Server;
let port = 0;
let browser: Browser;
let proxy: EgressProxy;

// Concurrent: each scan is mostly waiting, in its own browser context.
describe.skipIf(!existsSync(chromiumPath)).concurrent("scanPage with delayed analytics tags", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = req.url ?? "";
      res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : "text/html");
      res.statusCode = path === "/error" ? 500 : 200;
      res.end(path.endsWith(".js") ? "" : `<html><head><title>Fixture</title>${PAGES[path] ?? ""}</head><body><h1>Hi</h1></body></html>`);
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    port = (server.address() as { port: number }).port;
    proxy = await startEgressProxy({ resolver: stub.resolver });
    browser = await chromium.launch({ executablePath: chromiumPath, proxy: { server: proxy.server } });
  });

  afterAll(async () => {
    await browser?.close();
    await proxy?.close();
    await new Promise<void>((done) => server.close(() => done()));
  });

  const scan = async (path: string, options: Partial<ScanPageOptions> = {}) => {
    const result = await scanPage(browser, `http://site.test:${port}${path}`, storage, {
      artifactPrefix: "test",
      postLoadDelayMs: 10,
      expectedTags: ["Google Analytics"],
      ...options,
    });
    return { result, services: result.scripts.map((s) => identifyScriptService(s.src)) };
  };

  it("finds a tag held back until the first interaction, and records nothing else that came with it", async () => {
    const plain = await scan("/interaction", { expectedTags: [] });
    expect(plain.services).toEqual([]);
    expect(plain.result.tagRecheck).toBeNull();

    const { result } = await scan("/interaction");
    expect(result.scripts).toEqual([{ src: GTAG, domain: "www.googletagmanager.com", isThirdParty: true }]);
    expect(result.tagRecheck).toEqual({ found: ["Google Analytics"], missing: [] });
    // The page itself is recorded as it was before the interaction.
    expect(result.requestCount).toBe(plain.result.requestCount);
    expect(result.pageWeightBytes).toBe(plain.result.pageWeightBytes);
    expect(result.domHash).toBe(plain.result.domHash);
    expect(result.screenshotHash).toBe(plain.result.screenshotHash);
  }, 60_000);

  it("finds a tag loaded 4 seconds after load, within the default wait", async () => {
    const { result, services } = await scan("/timer");
    expect(services).toEqual(["Google Analytics"]);
    expect(result.tagRecheck?.missing).toEqual([]);
  }, 60_000);

  it.each(["/removed", "/snippet-left"])("still finds the tag missing on %s", async (path) => {
    const { result, services } = await scan(path, { tagRecheckMs: 1_000 });
    expect(services).toEqual([]);
    expect(result.tagRecheck).toEqual({ found: [], missing: ["Google Analytics"] });
  }, 60_000);

  it("does not count a tag of another page the scanned one moved on to", async () => {
    const { result } = await scan("/moves-on", { tagRecheckMs: 1_500 });
    expect(result.finalUrl).toContain("/moves-on");
    expect(result.tagRecheck?.missing).toEqual(["Google Analytics"]);
  }, 60_000);

  it("does not look again when the tag is there, or the page is an error", async () => {
    const direct = await scan("/direct");
    expect(direct.services).toEqual(["Google Analytics"]);
    expect(direct.result.tagRecheck).toBeNull();
    expect((await scan("/error")).result.tagRecheck).toBeNull();
  }, 60_000);
});

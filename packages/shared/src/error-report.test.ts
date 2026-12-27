import { describe, expect, it } from "vitest";
import { cleanStack, createThrottle, isBrowserNoise, isOurFault, scrubText, toErrorReport } from "./error-report";

describe("scrubText", () => {
  it("removes email addresses, other people's websites and ip addresses", () => {
    const out = scrubText("Mail to dana@example.com about https://shop.example.com/cart?user=9 from 203.0.113.7 failed");
    expect(out).toBe("Mail to [email] about [address] from [ip] failed");
  });

  it("keeps our own addresses, without their query", () => {
    expect(scrubText("GET https://ask.mykavo.app/api/ask/chat?q=hello failed")).toBe("GET https://ask.mykavo.app/api/ask/chat failed");
    expect(scrubText("https://mykavo.app.example.com/x")).toBe("[address]");
  });

  it("removes secrets", () => {
    const key = ["sk", "test", "a1B2c3D4e5".repeat(3)].join("-");
    for (const text of [`bad key ${key}`, `Authorization: Bearer ${"x9".repeat(14)}`, "password=hunter2 rejected", "postgres://user:pw@db.example.com/x"]) {
      const out = scrubText(text);
      expect(out).toMatch(/\[(secret|address)\]/);
      expect(out).not.toMatch(/a1B2c3|x9x9|hunter2|user:pw/);
    }
  });

  it("keeps only the reason of a database error, not the values", () => {
    const out = scrubText(
      '\nInvalid `prisma.askMessage.create()` invocation:\n\n{\n  data: {\n    content: "my private question"\n  }\n}\n\nUnique constraint failed on the fields: (`id`)',
    );
    expect(out).toBe("Database query failed: Unique constraint failed on the fields: (`id`)");
  });

  it("removes quoted page content", () => {
    expect(scrubText('Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON')).not.toContain("DOCTYPE");
    expect(scrubText("locator.click: Timeout 5000ms exceeded.\nCall log:\n  - <button>Buy now</button>")).toBe("locator.click: Timeout 5000ms exceeded.");
    expect(scrubText(`Could not read "${"a page about shoes and socks ".repeat(4)}"`)).toBe('Could not read "[text]"');
  });

  it("stays fast and short on a huge message", () => {
    const started = Date.now();
    expect(scrubText(`${"a@".repeat(200_000)} ${"-_".repeat(100_000)}`).length).toBeLessThan(520);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("cleanStack", () => {
  it("drops the message and any query", () => {
    expect(cleanStack("TypeError: dana@example.com\n    at run (https://mykavo.app/a.js?dpl=1:2:3)")).toBe(
      "Error\n    at run (https://mykavo.app/a.js:2:3)",
    );
  });
  it("reads Safari, Firefox and Hermes stacks", () => {
    expect(cleanStack("save@https://mykavo.app/a.js:1:20\n@https://mykavo.app/b.js:3:4")).toContain("at save (https://mykavo.app/a.js:1:20)");
    expect(cleanStack("Error: x\n    at open (address at index.android.bundle:1:234)")).toContain("(index.android.bundle:1:234)");
  });
  it("is null without code locations", () => {
    expect(cleanStack("only words")).toBeNull();
    expect(cleanStack(undefined)).toBeNull();
  });
});

describe("toErrorReport", () => {
  it("sends ids, counts and codes, and nothing else", () => {
    const r = toErrorReport(
      "ask: apply failed",
      { proposalId: "cm123", attempts: 2, code: "TIMEOUT", email: "dana@example.com", question: "my secret plan", shop: "shoes.example.com", userId: "not an id at all" },
      new Error("boom"),
    );
    expect(r.details).toEqual({ proposalId: "cm123", attempts: 2, code: "TIMEOUT" });
    expect(JSON.stringify(r)).not.toMatch(/dana|secret plan|shoes/);
    expect(r.title).toBe("ask: apply failed");
    expect(r.value).toBe("boom");
  });
  it("uses the logged text when there is no error object, and the cause when there is one", () => {
    expect(toErrorReport("x failed", { error: "no such table" }).value).toBe("no such table");
    expect(toErrorReport("x failed", {}, new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } })).value).toBe(
      "TypeError: fetch failed (cause: ECONNREFUSED)",
    );
    expect(toErrorReport("x failed", {}, undefined).value).toBe("No further detail was logged.");
    expect(toErrorReport("x failed", {}, null).value).toBe("No further detail was logged.");
  });
});

describe("what is worth reporting", () => {
  it("leaves out a customer's website that is down, and keeps our own failures", () => {
    expect(isOurFault("page scan failed", { code: "NAVIGATION_TIMEOUT" })).toBe(false);
    expect(isOurFault("page scan failed", { code: "BROWSER_CRASH" })).toBe(true);
    expect(isOurFault("page scan failed", { code: "SCAN_FAILED" })).toBe(true);
    expect(isOurFault("audit failed", { code: "AUDIT_FAILED" })).toBe(true);
    expect(isOurFault("audit failed", { code: "NO_FCP" })).toBe(false);
    expect(isOurFault("site audit failed", { code: "UNSAFE_URL" })).toBe(false);
    expect(isOurFault("site audit failed", { siteAuditId: "a1" })).toBe(true);
    expect(isOurFault("comparison failed")).toBe(true);
  });
  it("leaves out browser noise", () => {
    for (const m of ["ResizeObserver loop completed", "Script error.", "TypeError Failed to fetch", ""]) expect(isBrowserNoise(m)).toBe(true);
    expect(isBrowserNoise("x is undefined", "at a (chrome-extension://abc/x.js:1:1)")).toBe(true);
    expect(isBrowserNoise("Cannot read properties of undefined")).toBe(false);
  });
});

describe("createThrottle", () => {
  it("caps one problem and the total, then starts again", () => {
    const allow = createThrottle({ perKey: 2, total: 3, windowMs: 1_000 });
    expect([allow("a", 5_000), allow("a", 5_001), allow("a", 5_002), allow("b", 5_003), allow("c", 5_004)]).toEqual([true, true, false, true, false]);
    expect(allow("a", 6_001)).toBe(true);
  });
});

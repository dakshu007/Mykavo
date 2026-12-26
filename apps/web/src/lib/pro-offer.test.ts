import { describe, expect, it } from "vitest";
import { offerAllowedOn } from "./pro-offer";

describe("where the floating Kavo shows", () => {
  it("shows on the marketing pages, tools and blog", () => {
    for (const p of ["/", "/pricing", "/blog", "/blog/404-error", "/tools/noindex-checker", "/ask-kavo", "/ai-blog-writer"]) {
      expect(offerAllowedOn(p, "mykavo.app")).toBe(true);
    }
  });
  it("stays away from the app, sign-in, clients' pages and Ask Kavo", () => {
    for (const p of ["/dashboard", "/login", "/signup", "/status/x", "/r/token", "/invite/x", "/ask", "/support", "/unsubscribe"]) {
      expect(offerAllowedOn(p, "mykavo.app")).toBe(false);
    }
    expect(offerAllowedOn("/", "ask.mykavo.app")).toBe(false);
  });
});

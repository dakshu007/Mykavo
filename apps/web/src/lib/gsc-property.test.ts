import { describe, expect, it } from "vitest";
import { matchProperty } from "./gsc-property";

const p = (siteUrl: string, permissionLevel = "siteOwner") => ({ siteUrl, permissionLevel });

describe("matchProperty", () => {
  it("prefers the domain property, then the site's own address", () => {
    expect(matchProperty([p("https://acme.com/"), p("sc-domain:acme.com")], "https://www.acme.com")).toBe("sc-domain:acme.com");
    expect(matchProperty([p("https://acme.com/"), p("https://www.acme.com/")], "https://www.acme.com/")).toBe("https://www.acme.com/");
    expect(matchProperty([p("https://acme.com/")], "https://www.acme.com")).toBe("https://acme.com/");
  });
  it("leaves the choice to the person when it isn't clear", () => {
    expect(matchProperty([p("http://acme.com/"), p("http://www.acme.com/")], "https://acme.com")).toBeNull();
    // A parent domain, a subfolder, another site, or no access.
    expect(matchProperty([p("sc-domain:acme.com")], "https://blog.acme.com")).toBeNull();
    expect(matchProperty([p("https://acme.com/shop/")], "https://acme.com")).toBeNull();
    expect(matchProperty([p("sc-domain:notacme.com")], "https://acme.com")).toBeNull();
    expect(matchProperty([p("sc-domain:acme.com", "siteUnverifiedUser")], "https://acme.com")).toBeNull();
    expect(matchProperty([], "not a url")).toBeNull();
  });
});

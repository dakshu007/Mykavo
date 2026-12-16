import { describe, expect, it } from "vitest";
import { extractDomains, mergeRecentSites } from "./ui-sites";

describe("extractDomains", () => {
  it("finds bare domains and URLs, lowercased and without www", () => {
    expect(extractDomains("Audit https://WWW.Example.com/pricing?x=1 and shop.example.co.uk please")).toEqual([
      "example.com",
      "shop.example.co.uk",
    ]);
  });

  it("handles punctuation at the end of a sentence", () => {
    expect(extractDomains("My site is yourstore.com.")).toEqual(["yourstore.com"]);
    expect(extractDomains("(see acme.io), then beta.dev!")).toEqual(["acme.io", "beta.dev"]);
  });

  it("ignores emails, file names and abbreviations", () => {
    expect(extractDomains("email me at hi@acme.com about robots.txt, sitemap.xml and index.html e.g. this")).toEqual([]);
  });

  it("keeps ports out and removes duplicates", () => {
    expect(extractDomains("a.com:8080 and http://a.com")).toEqual(["a.com"]);
  });
});

describe("mergeRecentSites", () => {
  it("puts new sites first, dedupes and caps", () => {
    expect(mergeRecentSites(["a.com", "b.com"], ["b.com", "c.com"])).toEqual(["b.com", "c.com", "a.com"]);
    expect(mergeRecentSites(["a", "b", "c"], ["d"], 2)).toEqual(["d", "a"]);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { freshenPost, parsePost } from "@/components/blog/blocks";
import { currentYear, freshBody, freshPost, freshSummary, freshTitle } from "./fresh-year";

describe("currentYear", () => {
  it("turns at midnight in India, not in UTC", () => {
    expect(currentYear(new Date("2026-12-31T18:29:59Z"))).toBe(2026);
    expect(currentYear(new Date("2026-12-31T18:30:00Z"))).toBe(2027);
  });
});

describe("freshTitle", () => {
  it.each([
    ["10 Best Website Monitoring Tools in 2026 (Free & Paid)", "10 Best Website Monitoring Tools in 2027 (Free & Paid)"],
    ["Core Web Vitals 2026: How to Improve LCP, INP and CLS", "Core Web Vitals 2027: How to Improve LCP, INP and CLS"],
    ["Supabase vs Neon (2026): Which Postgres Should You Use?", "Supabase vs Neon (2027): Which Postgres Should You Use?"],
    ["Free Website Change Tracker: Track Website Changes (2026)", "Free Website Change Tracker: Track Website Changes (2027)"],
    ["How to Add Google Analytics to WordPress (GA4, 2026)", "How to Add Google Analytics to WordPress (GA4, 2027)"],
  ])("moves %s", (from, to) => {
    expect(freshTitle(from, 2027)).toBe(to);
    expect(freshTitle(from, 2026)).toBe(from);
  });

  it.each([
    "Prices checked in December 2026",
    "Prices checked Dec 2026",
    "Black Friday, November 27, 2026",
    "Released on 30 March 2026",
    "What changed in 2025 and 2026",
    "FAQ structured data in 2026: what changed",
    "Core updates in 2026, and the one coming in January",
    "Best laptops of 2019",
    "The 2026-10-20 release",
    "Certificates issued since 2026",
  ])("leaves the fact in %s", (text) => {
    expect(freshTitle(text, 2027)).toBe(text);
  });

  it("keeps moving in later years and never moves back", () => {
    expect(freshTitle("Best SEO Tools in 2026", 2029)).toBe("Best SEO Tools in 2029");
    expect(freshTitle("Best SEO Tools in 2028", 2027)).toBe("Best SEO Tools in 2028");
  });
});

describe("freshSummary", () => {
  it("moves one sentence and keeps the dated one", () => {
    expect(freshSummary("The 12 best tools for 2026. Prices checked in December 2026.", 2027)).toBe(
      "The 12 best tools for 2027. Prices checked in December 2026.",
    );
  });
});

describe("freshBody", () => {
  it("moves headings, questions, own links and evergreen phrases only", () => {
    const md = [
      "## Which schema types still work in 2026?",
      "Q: Is blogging still worth it in 2026?",
      "- [10 Best Tools in 2026](https://mykavo.app/blog/website-monitoring-tools)",
      "- [State of SEO in 2026](https://example.com/state)",
      "The core team confirmed it as fully supported in 2026.",
      "Here are the best plugins in 2026. We checked prices in December 2026.",
      "| Before March 15, 2026 | 398 days |",
      "```",
      "## best in 2026",
      "```",
    ].join("\n");
    expect(freshBody(md, 2027).split("\n")).toEqual([
      "## Which schema types still work in 2027?",
      "Q: Is blogging still worth it in 2027?",
      "- [10 Best Tools in 2027](https://mykavo.app/blog/website-monitoring-tools)",
      "- [State of SEO in 2026](https://example.com/state)",
      "The core team confirmed it as fully supported in 2026.",
      "Here are the best plugins in 2027. We checked prices in December 2026.",
      "| Before March 15, 2026 | 398 days |",
      "```",
      "## best in 2026",
      "```",
    ]);
  });
});

describe("freshenPost", () => {
  it("keeps every heading's published anchor, so old links still land", () => {
    const parsed = parsePost("## Robots.txt and AI crawlers in 2026\n\nText\n\n{{faq}}\nQ: Still worth it in 2026?\nA: Yes.\n{{/faq}}");
    const fresh = freshenPost(parsed, 2027);
    expect(fresh.headings[0]).toMatchObject({ text: "Robots.txt and AI crawlers in 2027", id: "robots-txt-and-ai-crawlers-in-2026" });
    expect(fresh.headings[0]!.id).toBe(parsed.headings[0]!.id);
    expect(fresh.segments.at(-1)).toMatchObject({ items: [{ question: "Still worth it in 2027?" }] });
  });
});

describe("freshPost", () => {
  it("moves the public fields and leaves the rest of the row", () => {
    const post = { slug: "a-2026", title: "Best (2026)", excerpt: null, seoTitle: "Best 2026", seoDescription: "Best for 2026." };
    expect(freshPost(post, 2027)).toEqual({ slug: "a-2026", title: "Best (2027)", excerpt: null, seoTitle: "Best 2027", seoDescription: "Best for 2027." });
  });
});

it("a rebuild is booked for the first minutes of January 1 in India", () => {
  const workflow = readFileSync(new URL("../../../../.github/workflows/deploy-web.yml", import.meta.url), "utf8");
  expect(workflow).toContain('cron: "37 18 31 12 *"');
});

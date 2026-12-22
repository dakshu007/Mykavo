import { describe, expect, it } from "vitest";
import { followUpsFor, readFindings, speechChunks, toSpeech } from "./ui-findings";

const ANSWER = `Your homepage is mostly healthy.

> [!CRITICAL]
> The **/pricing** page is set to noindex.

> [!OK]
> HTTPS works.

\`\`\`html
> [!CRITICAL]
- [ ] not a task
\`\`\`

## Fix list
- [ ] Remove the noindex tag from [/pricing](https://acme.test/pricing)
- [x] Add a canonical`;

describe("readFindings", () => {
  it("counts what the answer flagged and ignores code", () => {
    expect(readFindings(ANSWER)).toEqual({
      counts: { critical: 1, warning: 0, tip: 0, ok: 1 },
      total: 2,
      hasCode: true,
      hasFixList: true,
    });
  });
  it("finds nothing in plain prose", () => {
    expect(readFindings("Just a [!TIP] in a sentence.")).toMatchObject({ total: 0, hasCode: false, hasFixList: false });
  });
});

describe("followUpsFor", () => {
  const labels = (a: Parameters<typeof followUpsFor>[0]) => followUpsFor(a).map((f) => f.label);
  it("offers a re-check after an audit with fixes", () => {
    expect(labels({ text: ANSWER, checks: ["Auditing acme.test"] })).toEqual(["Check my fixes", "Where do I paste this?", "Explain it for my client"]);
  });
  it("puts the preview first once a change is proposed", () => {
    expect(labels({ text: ANSWER, checks: ["x"], proposals: [{ kind: "pull_request" }] })[0]).toBe("Check the preview");
  });
  it("offers no preview for a blog post, which has none", () => {
    expect(labels({ text: "Here is the plan.", checks: ["x"], proposals: [{ kind: "blog_post" }] })).not.toContain("Check the preview");
  });
  it("offers a simpler explanation after a general answer", () => {
    expect(labels({ text: "A canonical tag names the main version of a page.", checks: [] })).toEqual(["Explain it simply", "Check it on my site"]);
  });
  it("never offers more than four", () => {
    expect(followUpsFor({ text: "> [!WARNING]\n> x", checks: ["x"], proposals: [{ kind: "pull_request" }] }).length).toBeLessThanOrEqual(4);
  });
});

describe("speech", () => {
  it("reads words, not markup, code or addresses", () => {
    const spoken = toSpeech(ANSWER);
    expect(spoken).toContain("Critical:\nThe /pricing page is set to noindex.");
    expect(spoken).toContain("Remove the noindex tag from /pricing");
    expect(spoken).not.toMatch(/[*#`>[\]]|not a task|https/);
  });
  it("breaks long text at sentences and loses nothing", () => {
    const long = Array.from({ length: 12 }, (_, i) => `Sentence number ${i} says something useful.`).join(" ");
    const chunks = speechChunks(long);
    expect(chunks.every((c) => c.length <= 180)).toBe(true);
    expect(chunks.join(" ")).toBe(long);
  });
  it("copes with one endless word", () => {
    expect(speechChunks("a".repeat(400)).join("")).toBe("a".repeat(400));
  });
});

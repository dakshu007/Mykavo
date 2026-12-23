import { describe, expect, it } from "vitest";
import { planFrom, planHelpPrompt, planParts, planVerifyPrompt, startStep } from "@/lib/ask/ui-plan";
import type { Briefing } from "@/lib/ask/briefing";

const list = "Here is what to do.\n\n- [ ] Fix the title: say what it is\n- [x] Add a canonical\n- [ ] Link from the blog";
const site = (over: Partial<Briefing["sites"][number]> = {}) => ({ id: "w1", host: "acme.com", state: "ok" as const, open: 0, lastScanAt: null, ...over });
const briefing = (over: Partial<Briefing> = {}): Briefing => ({ sites: [site()], totalSites: 1, needAttention: 0, canApprove: true, ...over });

describe("planFrom", () => {
  it("takes the newest finished answer with a fix list, and the first open step as next", () => {
    const plan = planFrom(
      [
        { role: "assistant", text: "- [ ] An older list" },
        { role: "user", text: "and now?" },
        { role: "assistant", text: list },
        { role: "assistant", text: "No list here." },
        { role: "assistant", text: "- [ ] Still being written", status: "Writing the answer" },
      ],
      {},
    )!;
    expect(plan.answerIndex).toBe(2);
    expect(plan.done).toBe(1);
    expect(plan.next?.text).toBe("Fix the title: say what it is");
  });

  it("follows the person's ticks and ends with nothing next", () => {
    const first = planFrom([{ role: "assistant", text: list }], {})!;
    const ticks = Object.fromEntries(first.items.map((i) => [i.key, true]));
    const plan = planFrom([{ role: "assistant", text: list }], { 0: ticks })!;
    expect(plan.done).toBe(3);
    expect(plan.next).toBeNull();
    expect(planVerifyPrompt(plan)).toContain("- Add a canonical");
  });

  it("is null without a list", () => {
    expect(planFrom([{ role: "assistant", text: "All good." }], {})).toBeNull();
  });
});

describe("planParts", () => {
  it("splits a headline from its detail only when it reads that way", () => {
    expect(planParts("Fix the title: say what it is")).toEqual({ title: "Fix the title", detail: "Say what it is" });
    expect(planParts("Link from the blog")).toEqual({ title: "Link from the blog", detail: null });
  });
  it("keeps a question within what the server accepts", () => {
    expect(planHelpPrompt({ key: "k", text: "x".repeat(9_000), done: false }).length).toBeLessThanOrEqual(3_900);
  });
});

describe("startStep", () => {
  const top = { id: "c1", title: "Title removed", severity: "HIGH" as const, detectedAt: "2026-12-22T00:00:00Z" };
  it("puts a site that is down before everything else", () => {
    const s = startStep(briefing({ totalSites: 2, sites: [site({ state: "critical", top }), site({ id: "w2", host: "down.com", state: "down" })] }), 4)!;
    expect(s.title).toBe("down.com is down");
  });
  it("then the worst change, then open fixes, then a search, then an audit", () => {
    expect(startStep(briefing({ sites: [site({ state: "attention", top })] }), 4)!).toMatchObject({
      title: "Title removed",
      change: { id: "c1", title: "Title removed", host: "acme.com" },
    });
    expect(startStep(briefing(), 1)).toMatchObject({ title: "Finish your open fix", run: { kind: "fixes" } });
    const s = startStep(briefing(), 0)!;
    expect(s.run).toMatchObject({ kind: "prompt" });
    expect(s.title).toBe("Everything looks healthy");
    expect(startStep(briefing({ sites: [site({ state: "waiting" })] }), 0)!.title).toBe("Find out where acme.com stands");
  });
  it("says nothing to someone with no websites", () => {
    expect(startStep(null, 0)).toBeNull();
    expect(startStep(briefing({ sites: [], totalSites: 0 }), 3)).toBeNull();
  });
});

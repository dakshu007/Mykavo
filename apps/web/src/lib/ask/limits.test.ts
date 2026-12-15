import { describe, expect, it } from "vitest";
import {
  allowedModels,
  askCostMicroUsd,
  defaultModelFor,
  resolveAskModel,
  askQuotaFor,
  conversationTitle,
  dailyBudgetMicroUsd,
  earlierTranscript,
  MAX_HISTORY_CHARS,
  findSiteUrl,
  startOfUtcDay,
} from "./limits";

describe("askQuotaFor", () => {
  it("gives Free a one-time taste and paid plans a daily allowance", () => {
    expect(askQuotaFor("free")).toEqual({ kind: "lifetime", questions: 6 });
    expect(askQuotaFor("starter")).toEqual({ kind: "daily", questions: 15 });
    expect(askQuotaFor("pro")).toEqual({ kind: "daily", questions: 30 });
    expect(askQuotaFor("agency")).toEqual({ kind: "daily", questions: 60 });
  });

  it("treats an unknown plan as Free", () => {
    expect(askQuotaFor("mystery")).toEqual({ kind: "lifetime", questions: 6 });
  });
});

describe("dailyBudgetMicroUsd", () => {
  it("defaults to $12 a day and reads a configured value", () => {
    expect(dailyBudgetMicroUsd(undefined)).toBe(12_000_000);
    expect(dailyBudgetMicroUsd("")).toBe(12_000_000);
    expect(dailyBudgetMicroUsd("20")).toBe(20_000_000);
    expect(dailyBudgetMicroUsd("0")).toBe(0);
  });

  it("falls back to the default for nonsense, never to unlimited", () => {
    expect(dailyBudgetMicroUsd("lots")).toBe(12_000_000);
    expect(dailyBudgetMicroUsd("-5")).toBe(12_000_000);
  });
});

describe("askCostMicroUsd", () => {
  it("prices Opus 5.5 input, output, cache writes and cache reads", () => {
    expect(askCostMicroUsd("claude-opus-5-5", { inputTokens: 1_000, outputTokens: 500 })).toBe(14_000);
    expect(
      askCostMicroUsd("claude-opus-5-5", {
        inputTokens: 0,
        outputTokens: 0,
        cacheCreationTokens: 1_000,
        cacheReadTokens: 10_000,
      }),
    ).toBe(7_000);
  });

  it("prices an unknown model as Opus, never as free", () => {
    expect(askCostMicroUsd("claude-new-model", { inputTokens: 1_000, outputTokens: 0 })).toBe(4_000);
  });
});

describe("conversation helpers", () => {
  it("makes a one-line sidebar title", () => {
    expect(conversationTitle("  Why did my\ntraffic drop?  ")).toBe("Why did my traffic drop?");
    expect(conversationTitle("x".repeat(80))).toHaveLength(60);
    expect(conversationTitle("   ")).toBe("New conversation");
  });

  it("finds the site a question is about", () => {
    expect(findSiteUrl("audit https://shop.example.com/pricing, please")).toBe("https://shop.example.com/pricing");
    expect(findSiteUrl("is example.co.uk indexed?")).toBe("https://example.co.uk");
    expect(findSiteUrl("why did my traffic drop")).toBeNull();
  });

  it("counts days in UTC", () => {
    expect(startOfUtcDay(new Date("2026-12-15T23:30:00+05:30")).toISOString()).toBe("2026-12-15T00:00:00.000Z");
  });
});

describe("model choice", () => {
  it("lets Pro and Agency choose Opus or Sonnet, defaulting to Opus", () => {
    for (const plan of ["pro", "agency"]) {
      expect(allowedModels(plan)).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"]);
      expect(defaultModelFor(plan)).toBe("claude-opus-5-5");
      expect(resolveAskModel(plan, "claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
      expect(resolveAskModel(plan, null)).toBe("claude-opus-5-5");
    }
  });

  it("locks Free and Starter to Sonnet, whatever they ask for", () => {
    for (const plan of ["free", "starter", "unknown"]) {
      expect(allowedModels(plan)).toEqual(["claude-sonnet-5-5"]);
      expect(resolveAskModel(plan, "claude-opus-5-5")).toBe("claude-sonnet-5-5");
      expect(resolveAskModel(plan, undefined)).toBe("claude-sonnet-5-5");
    }
  });

  it("ignores a model that isn't offered", () => {
    expect(resolveAskModel("pro", "claude-fable-5-2")).toBe("claude-opus-5-5");
  });
});

describe("earlierTranscript", () => {
  it("is null with nothing to restore", () => {
    expect(earlierTranscript(undefined)).toBeNull();
    expect(earlierTranscript([{ role: "user", text: "  " }])).toBeNull();
  });

  it("labels each side and wraps it as restored context", () => {
    const t = earlierTranscript([
      { role: "user", text: "Audit example.com" },
      { role: "assistant", text: "Your title is missing." },
    ])!;
    expect(t.startsWith("<earlier_conversation>")).toBe(true);
    expect(t).toContain("User: Audit example.com");
    expect(t).toContain("Kavo: Your title is missing.");
  });

  it("keeps the newest messages within the size cap", () => {
    const history = Array.from({ length: 40 }, (_, i) => ({ role: "user" as const, text: `${i} ${"x".repeat(2_000)}` }));
    const t = earlierTranscript(history)!;
    expect(t.length).toBeLessThan(MAX_HISTORY_CHARS + 300);
    expect(t).toContain("User: 39 ");
    expect(t).not.toContain("User: 0 ");
  });
});

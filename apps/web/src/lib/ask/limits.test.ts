import { describe, expect, it } from "vitest";
import {
  cutOutputTokens,
  freeDailyBudgetMicroUsd,
  monthlyBudgetMicroUsd,
  spendStop,
  type SpendState,
  ASK_MODELS,
  allowedModels,
  canChooseModel,
  askCostMicroUsd,
  defaultModelFor,
  resolveAskModel,
  askQuotaFor,
  conversationTitle,
  currentModelId,
  dailyBudgetMicroUsd,
  earlierTranscript,
  MAX_HISTORY_CHARS,
  findSiteUrl,
  creditsLeft,
  olderVersionOf,
  creditsLine,
  startOfUtcDay,
  startOfUtcMonth,
  toCredits,
} from "./limits";

describe("askQuotaFor", () => {
  it("gives Free one-time credits and paid plans monthly ones", () => {
    expect(askQuotaFor("free")).toEqual({ kind: "lifetime", credits: 20 });
    expect(askQuotaFor("pro")).toEqual({ kind: "monthly", credits: 800 });
    expect(askQuotaFor("agency")).toEqual({ kind: "monthly", credits: 3_000 });
    expect(askQuotaFor("mystery")).toEqual(askQuotaFor("free"));
    expect(creditsLine("free")).toBe("20 AI credits to start");
    expect(creditsLine("agency")).toBe("3,000 AI credits a month");
  });

  it("turns real cost into credits and never goes below zero", () => {
    expect(toCredits(3_891)).toBe(0.39);
    expect(creditsLeft(askQuotaFor("free"), 0)).toBe(20);
    // A review's reward is a negative amount in the ledger.
    expect(creditsLeft(askQuotaFor("free"), 200_000 - 250_000)).toBe(25);
    expect(creditsLeft(askQuotaFor("free"), 143_390)).toBe(5.6);
    expect(creditsLeft(askQuotaFor("free"), 900_000)).toBe(0);
  });

  it("starts months in UTC, across a year end", () => {
    const now = new Date("2026-12-22T23:30:00-05:00");
    expect(startOfUtcMonth(now).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(startOfUtcMonth(now, 1).toISOString()).toBe("2027-01-01T00:00:00.000Z");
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
  it("lets Pro and Agency choose Haiku, Sonnet or Opus, defaulting to Opus", () => {
    for (const plan of ["pro", "agency"]) {
      expect(allowedModels(plan)).toEqual(["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6"]);
      expect(defaultModelFor(plan)).toBe("claude-opus-5-6");
      expect(resolveAskModel(plan, "claude-haiku-5-5")).toBe("claude-haiku-5-5");
      expect(resolveAskModel(plan, null)).toBe("claude-opus-5-6");
      expect(canChooseModel(plan)).toBe(true);
    }
  });

  it("gives Starter Haiku and Sonnet, defaulting to Sonnet, never Opus", () => {
    expect(allowedModels("starter")).toEqual(["claude-haiku-5-5", "claude-sonnet-5-6"]);
    expect(defaultModelFor("starter")).toBe("claude-sonnet-5-6");
    expect(resolveAskModel("starter", "claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(resolveAskModel("starter", "claude-opus-5-6")).toBe("claude-sonnet-5-6");
  });

  it("locks Free (and unknown plans) to Haiku, whatever they ask for", () => {
    for (const plan of ["free", "unknown"]) {
      expect(allowedModels(plan)).toEqual(["claude-haiku-5-5"]);
      expect(resolveAskModel(plan, "claude-opus-5-6")).toBe("claude-haiku-5-5");
      expect(resolveAskModel(plan, "claude-sonnet-5-6")).toBe("claude-haiku-5-5");
      expect(resolveAskModel(plan, undefined)).toBe("claude-haiku-5-5");
      expect(canChooseModel(plan)).toBe(false);
    }
  });

  it("prices Haiku on its long-prompt rate card above 100K prompt tokens", () => {
    expect(askCostMicroUsd("claude-haiku-5-5", { inputTokens: 10_000, outputTokens: 1_000 })).toBe(1_500);
    expect(askCostMicroUsd("claude-haiku-5-5", { inputTokens: 120_000, outputTokens: 1_000 })).toBe(62_500);
  });

  it("shows Kavo's own model names", () => {
    expect(ASK_MODELS.map((m) => m.name)).toEqual(["Kavo Swift", "Kavo Pro", "Kavo Max"]);
  });

  it("moves conversations and apps that name an older version to the current one", () => {
    expect(resolveAskModel("pro", "claude-sonnet-5-5")).toBe("claude-sonnet-5-6");
    expect(resolveAskModel("pro", "claude-opus-5-5")).toBe("claude-opus-5-6");
    expect(resolveAskModel("free", "claude-opus-5-5")).toBe("claude-haiku-5-5");
    expect(currentModelId("claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(olderVersionOf("claude-opus-5-6")).toBe("claude-opus-5-5");
    expect(olderVersionOf("claude-haiku-5-5")).toBeNull();
  });

  it("prices every offered model by its own rate", () => {
    expect(askCostMicroUsd("claude-opus-5-6", { inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 10_000 })).toBe(16_000);
    expect(askCostMicroUsd("claude-sonnet-5-6", { inputTokens: 1_000, outputTokens: 500 })).toBe(7_000);
  });

  it("ignores a model that isn't offered", () => {
    expect(resolveAskModel("pro", "claude-fable-5-2")).toBe("claude-opus-5-6");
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

describe("spending limits", () => {
  const ok: SpendState = {
    plan: "free",
    answering: false,
    spentToday: 0,
    spentThisMonth: 0,
    freeSpentToday: 0,
    workspaceSpent: 0,
    running: 0,
    dailyBudget: 12_000_000,
    monthlyBudget: 60_000_000,
    freeDailyBudget: 1_500_000,
  };

  it("stops at each limit", () => {
    expect(spendStop(ok)).toBeNull();
    expect(spendStop({ ...ok, spentToday: 12_000_000 })).toBe("daily");
    expect(spendStop({ ...ok, spentThisMonth: 60_000_000 })).toBe("monthly");
    expect(spendStop({ ...ok, freeSpentToday: 1_500_000 })).toBe("free_daily");
    expect(spendStop({ ...ok, workspaceSpent: 200_000 })).toBe("credits");
    expect(spendStop({ ...ok, running: 2 })).toBe("running");
  });

  it("keeps the free pool away from paying customers", () => {
    expect(spendStop({ ...ok, plan: "pro", freeSpentToday: 9_000_000 })).toBeNull();
  });

  it("lets a started answer finish a little past the credits, never far", () => {
    expect(spendStop({ ...ok, answering: true, workspaceSpent: 200_000 })).toBeNull();
    expect(spendStop({ ...ok, answering: true, workspaceSpent: 250_000 })).toBe("credits");
  });

  it("never reads a bad setting as no cap", () => {
    for (const bad of [undefined, "", "abc", "-1", "Infinity"]) {
      expect(monthlyBudgetMicroUsd(bad)).toBe(60_000_000);
      expect(freeDailyBudgetMicroUsd(bad)).toBe(1_500_000);
    }
    expect(monthlyBudgetMicroUsd("0")).toBe(0);
  });

  it("estimates a cut round from its text and its time", () => {
    expect(cutOutputTokens(1, 3_500, 1_000)).toBe(1_000);
    expect(cutOutputTokens(1, 0, 20_000)).toBe(1_200);
    expect(cutOutputTokens(5_000, 10, 10)).toBe(5_000);
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("@mykavo/database", () => ({ prisma: {} }));

import { openToolUseIds, stoppedResults } from "@/lib/ask/turns";

describe("openToolUseIds", () => {
  it("finds tool calls in an assistant message", () => {
    const content = [
      { type: "thinking", thinking: "" },
      { type: "text", text: "Checking" },
      { type: "tool_use", id: "t1", name: "audit_page", input: {} },
      { type: "tool_use", id: "t2", name: "check_robots_txt", input: {} },
    ];
    expect(openToolUseIds(content)).toEqual(["t1", "t2"]);
  });
  it("is empty for a plain answer or bad content", () => {
    expect(openToolUseIds([{ type: "text", text: "Done" }])).toEqual([]);
    expect(openToolUseIds("text")).toEqual([]);
    expect(openToolUseIds(null)).toEqual([]);
  });
});

describe("stoppedResults", () => {
  it("answers every open call as an error", () => {
    expect(stoppedResults(["a", "b"])).toEqual([
      { type: "tool_result", tool_use_id: "a", content: "Stopped by the person before this check finished.", is_error: true },
      { type: "tool_result", tool_use_id: "b", content: "Stopped by the person before this check finished.", is_error: true },
    ]);
  });
});

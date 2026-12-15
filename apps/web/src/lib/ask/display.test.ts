import { describe, expect, it } from "vitest";
import { toChatMessages } from "./display";

describe("toChatMessages", () => {
  it("shows questions and joins one answer's rounds, hiding tool plumbing and thinking", () => {
    const rows = [
      { role: "user", fromPerson: true, content: [{ type: "text", text: "Audit example.com" }] },
      {
        role: "assistant",
        fromPerson: false,
        content: [
          { type: "thinking", thinking: "", signature: "x" },
          { type: "text", text: "Let me look." },
          { type: "tool_use", id: "t1", name: "audit_page", input: { url: "https://example.com" } },
        ],
      },
      {
        role: "user",
        fromPerson: false,
        content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }],
      },
      { role: "assistant", fromPerson: false, content: [{ type: "text", text: "## Fix first\n1. Title" }] },
      { role: "user", fromPerson: true, content: [{ type: "text", text: "Thanks" }] },
    ];
    expect(toChatMessages(rows)).toEqual([
      { role: "user", text: "Audit example.com" },
      { role: "assistant", text: "Let me look.\n\n## Fix first\n1. Title", checks: ["Auditing example.com"] },
      { role: "user", text: "Thanks" },
    ]);
  });

  it("copes with empty or malformed content", () => {
    expect(toChatMessages([{ role: "assistant", fromPerson: false, content: null }])).toEqual([
      { role: "assistant", text: "", checks: [] },
    ]);
  });
});

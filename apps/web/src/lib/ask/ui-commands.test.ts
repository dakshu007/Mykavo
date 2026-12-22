import { describe, expect, it } from "vitest";
import { applySlashCommand, matchSlashCommands, PLAYBOOK_GROUPS, SLASH_COMMANDS } from "./ui-commands";

describe("slash commands", () => {
  it("opens only for a single /word at the start", () => {
    expect(matchSlashCommands("hello")).toBeNull();
    expect(matchSlashCommands(" /audit")).toBeNull();
    expect(matchSlashCommands("/audit now")).toBeNull();
    expect(matchSlashCommands("/")).toHaveLength(SLASH_COMMANDS.length);
  });

  it("puts prefix matches first, then other matches", () => {
    expect(matchSlashCommands("/re")!.map((c) => c.id)).toEqual(["redirects", "compare", "ai-search", "schema", "client-report"]);
    expect(matchSlashCommands("/AUD")!.map((c) => c.id)).toEqual(["audit"]);
    expect(matchSlashCommands("/google")!.map((c) => c.id)).toEqual(["robots"]);
    expect(matchSlashCommands("/zzz")).toEqual([]);
  });

  it("fills in the site only for prompts that take one", () => {
    const audit = SLASH_COMMANDS.find((c) => c.id === "audit")!;
    const add = SLASH_COMMANDS.find((c) => c.id === "add-site")!;
    expect(applySlashCommand(add, "mine.example")).toBe(add.prompt);
    const report = SLASH_COMMANDS.find((c) => c.id === "client-report")!;
    expect(applySlashCommand(audit, "example.com")).toMatch(/: example\.com$/);
    expect(applySlashCommand(audit, null)).toBe(audit.prompt);
    expect(applySlashCommand(report, "example.com")).toBe(report.prompt);
  });

  it("has a starter for every group, and every starter takes a site", () => {
    for (const g of PLAYBOOK_GROUPS) expect(SLASH_COMMANDS.filter((c) => c.group === g.id && !c.needsThread).length).toBeGreaterThanOrEqual(2);
    for (const c of SLASH_COMMANDS) expect(c.prompt.endsWith(" ")).toBe(!c.needsThread);
  });

  it("uses no long dashes in any copy", () => {
    for (const c of SLASH_COMMANDS) expect(`${c.label}${c.description}${c.prompt}`).not.toMatch(/[–—]/);
  });
});

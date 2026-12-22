import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADMIN_TOOLS, adminToolsFor, isAdmin, searchTools } from "./admin-tools";
import { screenName } from "./screen-name";

const ALL = { usage: true, users: true, appRequests: true, tracking: true, automations: true, marketing: true, blog: true };

describe("admin tools", () => {
  it("shows nothing to people who are not operators", () => {
    expect(adminToolsFor(undefined)).toEqual([]);
    expect(isAdmin({ usage: false, blog: false })).toBe(false);
  });

  it("shows only what the account may open", () => {
    expect(adminToolsFor({ usage: false, blog: true }).map((t) => t.id)).toEqual(["blog"]);
    expect(adminToolsFor(ALL)).toHaveLength(ADMIN_TOOLS.length);
  });

  it("every tool has a screen and a name for tracking", () => {
    for (const tool of ADMIN_TOOLS) {
      const base = new URL(`../app${tool.href}`, import.meta.url).pathname;
      expect(existsSync(`${base}.tsx`) || existsSync(`${base}/index.tsx`), tool.href).toBe(true);
      expect(screenName(tool.href), tool.href).not.toBeNull();
    }
  });

  it("finds a tool by what it does, not only its name", () => {
    expect(searchTools(ADMIN_TOOLS, "revenue").map((t) => t.id)).toEqual(["command"]);
    expect(searchTools(ADMIN_TOOLS, "brevo").map((t) => t.id)).toEqual(["email-marketing"]);
    expect(searchTools(ADMIN_TOOLS, "  APK ").map((t) => t.id)).toEqual(["app-requests"]);
    expect(searchTools(ADMIN_TOOLS, "")).toHaveLength(ADMIN_TOOLS.length);
    expect(searchTools(ADMIN_TOOLS, "zebra")).toEqual([]);
  });
});

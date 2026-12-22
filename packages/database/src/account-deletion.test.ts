import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

/**
 * Tables that name a person, workspace or website without a foreign key, so
 * no cascade reaches them. Each is either cleared by account-deletion.ts or
 * listed here with why it may stay.
 */
const MAY_STAY: Record<string, string> = {
  User: "deleted itself",
  AiUsage: "kept for cost totals, workspace replaced with 'deleted'",
  PendingArtifactDeletion: "the list of files still to remove, emptied by the worker",
  EmailAutomation: "names the admin who edited it",
  AutomationFlow: "names the admin who edited it",
  BrevoSyncRun: "names the admin who started it",
  ProductRelease: "names the admin who started it",
};
const PERSONAL = /^(workspaceId|identifier|recipient|email|.*[uU]serId|.*Email)$/;
const OWNERS = new Set(["User", "Workspace", "Website", "MonitoredPage", "Scan", "SiteConnection"]);

const source = readFileSync(join(__dirname, "account-deletion.ts"), "utf8");

describe("account deletion covers every table", () => {
  const models = Prisma.dmmf.datamodel.models;
  const cascades = (model: (typeof models)[number]) =>
    model.fields.some((f) => f.relationOnDelete === "Cascade" && f.relationFromFields?.length && OWNERS.has(f.type));

  it("clears, or explains, each table that holds personal data without a cascade", () => {
    const missed = models
      .filter((m) => m.fields.some((f) => PERSONAL.test(f.name)) && !cascades(m) && !(m.name in MAY_STAY))
      .map((m) => m.name)
      .filter((name) => !source.includes(`db.${name[0]!.toLowerCase()}${name.slice(1)}.`));
    expect(missed).toEqual([]);
  });

  it("removes the person last, so a run that was cut off can be repeated", () => {
    expect(source.lastIndexOf("db.user.deleteMany")).toBeGreaterThan(source.lastIndexOf("db.workspace.deleteMany"));
    expect(source.lastIndexOf("db.user.deleteMany")).toBeGreaterThan(source.lastIndexOf("await deleteLooseUserRows"));
  });
});

import { describe, expect, it } from "vitest";
import {
  adminDeleteAccountSchema,
  confirmsDeletion,
  deleteOwnAccountSchema,
  deletionConsequences,
  deletionReasonLabel,
} from "./core";

describe("typed confirmation", () => {
  it("accepts delete in any case, and nothing else", () => {
    for (const ok of ["delete", "DELETE", " Delete "]) expect(confirmsDeletion(ok)).toBe(true);
    for (const no of ["", "yes", "delet", "delete it"]) expect(confirmsDeletion(no)).toBe(false);
  });

  it("is required by both routes", () => {
    expect(deleteOwnAccountSchema.safeParse({}).success).toBe(false);
    expect(deleteOwnAccountSchema.safeParse({ confirm: "yes" }).success).toBe(false);
    expect(adminDeleteAccountSchema.safeParse({ confirm: "" }).success).toBe(false);
    expect(deleteOwnAccountSchema.safeParse(null).success).toBe(false);
  });

  it("never requires a reason and refuses made-up ones", () => {
    expect(deleteOwnAccountSchema.safeParse({ confirm: "delete" }).success).toBe(true);
    expect(deleteOwnAccountSchema.safeParse({ confirm: "delete", reason: "nope" }).success).toBe(false);
    expect(deleteOwnAccountSchema.safeParse({ confirm: "delete", feedback: "x".repeat(2001) }).success).toBe(false);
  });

  it("emails the person unless the admin says not to", () => {
    expect(adminDeleteAccountSchema.parse({ confirm: "delete" }).notify).toBe(true);
    expect(adminDeleteAccountSchema.parse({ confirm: "delete", notify: false }).notify).toBe(false);
  });
});

describe("what the person is told", () => {
  const none = { websites: 0, workspaces: 1, teammates: 0, paid: false, shopifyStores: [] };
  it("counts websites and teammates, and mentions a paid plan only when there is one", () => {
    expect(deletionConsequences(none).join(" ")).not.toMatch(/paid|other/);
    const text = deletionConsequences({ ...none, websites: 1, teammates: 2, paid: true }).join(" ");
    expect(text).toContain("1 website,");
    expect(text).toContain("2 other people");
    expect(text).toContain("paid plan");
  });
  it("shows a readable reason", () => {
    expect(deletionReasonLabel("too_expensive")).toBe("It costs too much");
    expect(deletionReasonLabel(null)).toBe("No reason given");
    expect(deletionReasonLabel("old_id")).toBe("old_id");
  });
});

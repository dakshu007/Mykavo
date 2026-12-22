import { describe, expect, it } from "vitest";
import { accountDeletedEmail } from "./account-deleted-email";

describe("accountDeletedEmail", () => {
  it("confirms the deletion and asks why only when they did not say", () => {
    const asked = accountDeletedEmail({ name: "Yuki Tanaka", hadPaidPlan: false, gaveFeedback: false });
    expect(asked.text).toContain("Hi Yuki,");
    expect(asked.text).toContain("what were you hoping");
    expect(asked.text).not.toContain("charged");
    const told = accountDeletedEmail({ name: "", hadPaidPlan: true, gaveFeedback: true });
    expect(told.text).toMatch(/^Hi,/);
    expect(told.text).not.toContain("what were you hoping");
    expect(told.text).toContain("not be charged again");
  });

  it("escapes the name and uses no long dashes", () => {
    const { html, text } = accountDeletedEmail({ name: "<b>x</b>", hadPaidPlan: true, gaveFeedback: false });
    expect(html).not.toContain("<b>x</b>");
    expect(text).not.toMatch(/[\u2013\u2014]/);
  });
});

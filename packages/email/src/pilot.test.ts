import { describe, expect, it } from "vitest";
import { PILOT_ENDED_COPY, PILOT_ENDING_COPY, pilotAppliedEmail, pilotApprovedEmail } from "./pilot";
import { trialEndedEmail, trialEndingEmail } from "./templates";

const applied = {
  name: "Alex <b>Morgan</b>\nBcc: x",
  email: "alex@example.com",
  website: "https://example.com",
  note: "<script>alert(1)</script>",
  hasAccount: false,
  spotsLeft: 1,
  reviewUrl: "https://mykavo.app/dashboard/pro-requests",
};

describe("free Pro offer emails", () => {
  it("tells the admin who applied, with nothing they typed left as HTML", () => {
    const mail = pilotAppliedEmail(applied);
    expect(mail.subject).not.toContain("\n");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<b>Morgan");
    expect(mail.text).toContain("1 spot left");
    expect(mail.text).toContain(applied.reviewUrl);
  });

  it("says when it ends, or that they must sign up with the same address first", () => {
    const on = pilotApprovedEmail({ name: "Alex Morgan", email: "alex@example.com", endsOn: "Monday, January 25", url: "https://mykavo.app/dashboard" });
    expect(on.text).toContain("until Monday, January 25");
    const waiting = pilotApprovedEmail({ name: "Alex", email: "alex@example.com", endsOn: null, url: "https://mykavo.app/signup" });
    expect(waiting.text).toContain("Create your account with alex@example.com");
    for (const m of [on, waiting]) expect(m.text + m.subject).not.toMatch(/[\u2013\u2014]/);
  });

  it("never mentions the old 14-day, 3-website trial at the end of the month", () => {
    const ending = trialEndingEmail(
      { name: "Alex", daysLeft: 3, endsOn: "Monday, January 25", price: 39, scans: 4, changes: 2, websites: 1, upgradeUrl: "https://mykavo.app/dashboard/billing" },
      PILOT_ENDING_COPY,
    );
    const ended = trialEndedEmail({ name: "Alex", pausedWebsites: [], upgradeUrl: "https://mykavo.app/dashboard/billing" }, PILOT_ENDED_COPY);
    expect(ending.text).toContain("$39 a month");
    for (const m of [ending, ended]) expect(m.text).not.toMatch(/14-day|covers 3|covered 3/);
  });
});

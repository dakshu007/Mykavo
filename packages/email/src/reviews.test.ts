import { describe, expect, it } from "vitest";
import { lowReviewEmail } from "./reviews";

const base = { name: "Alex\nBcc: x", email: "alex@example.com", rating: 1, text: "<script>alert(1)</script>", plan: "Free", reviewsUrl: "https://mykavo.app/dashboard/reviews" };

describe("low review email", () => {
  it("shows the stars and words, with nothing they typed left as HTML", () => {
    const mail = lowReviewEmail(base);
    expect(mail.subject).toBe("Alex Bcc: x gave MyKavo 1 star");
    expect(mail.html).not.toContain("<script>");
    expect(mail.text).toContain(base.reviewsUrl);
  });

  it("works without words and has no dashes", () => {
    const mail = lowReviewEmail({ ...base, name: "", rating: 3, text: null });
    expect(mail.subject).toBe("alex@example.com gave MyKavo 3 stars");
    expect(mail.text).toContain("did not write anything");
    expect(mail.text + mail.html).not.toMatch(/[\u2013\u2014]/);
  });
});

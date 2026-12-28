/** Tells the admin straight away about a review of 1 to 3 stars (docs/REVIEWS.md). */

import { esc, shell } from "./verify-email";

export interface LowReviewData {
  name: string;
  email: string;
  rating: number;
  text: string | null;
  plan: string;
  reviewsUrl: string;
}

export function lowReviewEmail(data: LowReviewData): { subject: string; html: string; text: string } {
  // One line, so nothing a person typed can break the subject.
  const name = data.name.replace(/\s+/g, " ").trim() || data.email;
  const stars = `${data.rating} star${data.rating === 1 ? "" : "s"}`;
  const words = data.text ?? "They did not write anything.";
  const subject = `${name} gave MyKavo ${stars}`;
  const next = "Reply to this email to write to them. A quick, honest answer helps most.";
  const html = shell(`
    <p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">New review</p>
    <h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(name)} gave MyKavo ${esc(stars)}</h1>
    <p style="margin:0 0 6px;font-size:13px;color:#5c6270">What should we do better?</p>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#16181d;white-space:pre-wrap;word-break:break-word">${esc(words)}</p>
    <p style="margin:0 0 14px;font-size:14px;color:#5c6270">${esc(data.email)}, ${esc(data.plan)} plan. ${esc(next)}</p>
    <a href="${esc(data.reviewsUrl)}" style="display:inline-block;background:#3556f4;color:#ffffff;text-decoration:none;font-weight:500;font-size:14px;padding:11px 22px;border-radius:9999px">See all reviews</a>
  `);
  const text = `${subject}\n\nWhat should we do better?\n${words}\n\n${data.email}, ${data.plan} plan. ${next}\n\nSee all reviews: ${data.reviewsUrl}`;
  return { subject, html, text };
}

/**
 * Emails of the free Pro offer (docs/FREE_PRO_OFFER.md): the alert to the
 * admin when someone applies, the good news to the person approved, and the
 * wording of the trial reminder and trial-ended emails for these 30 days
 * (the default wording talks about the old 14-day, 3-website trial).
 */

import type { EmailCopy } from "./copy";
import { esc, shell } from "./verify-email";

type Mail = { subject: string; html: string; text: string };

function button(url: string, text: string): string {
  return `<a href="${esc(url)}" style="display:inline-block;background:#3556f4;color:#ffffff;text-decoration:none;font-weight:500;font-size:14px;padding:11px 22px;border-radius:9999px">${esc(text)}</a>`;
}
const eyebrow = (text: string) =>
  `<p style="margin:0 0 4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#3556f4">${esc(text)}</p>`;
const heading = (text: string) => `<h1 style="margin:0 0 14px;font-size:22px;font-weight:600;letter-spacing:-0.01em">${esc(text)}</h1>`;
const para = (text: string) => `<p style="margin:0 0 14px;font-size:14px;color:#5c6270">${esc(text)}</p>`;
/** One line, so nothing a stranger typed can break a subject. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export interface PilotAppliedData {
  name: string;
  email: string;
  website: string;
  note: string | null;
  hasAccount: boolean;
  spotsLeft: number;
  reviewUrl: string;
}

export function pilotAppliedEmail(data: PilotAppliedData): Mail {
  const name = oneLine(data.name);
  const subject = `${name} applied for the free Pro month`;
  const rows: [string, string][] = [
    ["Name", name],
    ["Email", data.email],
    ["Website", data.website],
    ["MyKavo account", data.hasAccount ? "Yes" : "Not yet"],
  ];
  if (data.note) rows.push(["What they want to check", data.note]);
  const spots = `${data.spotsLeft} spot${data.spotsLeft === 1 ? "" : "s"} left. Nothing changes on their account until you approve.`;
  const html = shell(`
    ${eyebrow("New application")}
    ${heading(`${name} wants MyKavo Pro free for 30 days`)}
    <table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 18px;font-size:14px">${rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:7px 12px 7px 0;color:#5c6270;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:7px 0;color:#16181d;word-break:break-word">${esc(v)}</td></tr>`,
      )
      .join("")}</table>
    ${para(spots)}
    ${button(data.reviewUrl, "Approve or decline")}
  `);
  const text = `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${spots}\n\nApprove or decline: ${data.reviewUrl}`;
  return { subject, html, text };
}

export interface PilotApprovedData {
  name: string;
  /** The address the free month belongs to. */
  email: string;
  /** The last day, already formatted; null when they still have to create an account. */
  endsOn: string | null;
  /** The dashboard, or sign-up when there is no account yet. */
  url: string;
}

export function pilotApprovedEmail(data: PilotApprovedData): Mail {
  const first = oneLine(data.name).split(" ")[0] ?? "";
  const hi = first ? `Hi ${first},` : "Hi,";
  const started = data.endsOn !== null;
  const subject = started ? "You're in: MyKavo Pro is free for 30 days" : "You're in: claim your free month of MyKavo Pro";
  const intro = started
    ? `your account now has everything in Pro until ${data.endsOn}. No card, and nothing is charged when it ends.`
    : `your free month of MyKavo Pro is approved. Create your account with ${data.email} and your 30 days start the moment you confirm the address. No card, and nothing is charged when it ends.`;
  const steps = started
    ? ["Add your website and let MyKavo take its first snapshot.", "Ask Kavo what is wrong with it.", "Reply to this email and tell us what helped and what did not."]
    : [`Sign up with ${data.email}. Another address will not have the free month.`, "Add your website.", "Reply to this email and tell us what helped and what did not."];
  const cta = started ? "Open MyKavo" : "Create my account";
  const html = shell(`
    ${eyebrow("Free Pro month")}
    ${heading("You're in")}
    ${para(`${hi} ${intro}`)}
    <ul style="margin:0 0 22px;padding-left:20px;font-size:14px;color:#16181d">${steps.map((s) => `<li style="margin:0 0 6px">${esc(s)}</li>`).join("")}</ul>
    ${button(data.url, cta)}
  `);
  const text = `${hi} ${intro}\n\n${steps.map((s) => `- ${s}`).join("\n")}\n\n${cta}: ${data.url}`;
  return { subject, html, text };
}

/** For trialEndingEmail. {days}, {date}, {price} and {firstName} are filled in there. */
export const PILOT_ENDING_COPY: EmailCopy = {
  subject: "{days} left of your free month of MyKavo Pro",
  heading: "Your free Pro month ends {date}",
  intro:
    "Hi {firstName}, your free month of MyKavo Pro ends on {date}. Nothing is charged. After that your account moves to the Free plan: one website, checked once a week. Your oldest monitored website stays monitored and any others are paused, not deleted. Pro is ${price} a month if you want to keep it.",
};

/** For trialEndedEmail. */
export const PILOT_ENDED_COPY: EmailCopy = {
  subject: "Your free month of MyKavo Pro has ended",
  intro:
    "Hi {firstName}, your free month of Pro has ended and your account is on the Free plan. Nothing was charged. Your websites and baselines are all still here. From now on MyKavo checks your website once a week instead of every day.",
};

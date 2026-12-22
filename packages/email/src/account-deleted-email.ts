/**
 * "Your account has been deleted": the last email someone gets. Confirms
 * what happened, says what is left (backups, invoices), and asks one
 * question when they did not already answer it. Never selling anything.
 */

import { esc, shell } from "./verify-email";

export interface AccountDeletedData {
  name: string;
  hadPaidPlan: boolean;
  /** They already said why, so thank them instead of asking again. */
  gaveFeedback: boolean;
}

const SUPPORT = "support@mykavo.app";

export function accountDeletedEmail(data: AccountDeletedData): { subject: string; html: string; text: string; replyTo: string } {
  const first = data.name.trim().split(/\s+/)[0];
  const lines = [
    "Your MyKavo account has been deleted, along with your websites, scans, screenshots, reports and settings. Monitoring has stopped and you will not get any more emails from us.",
    ...(data.hadPaidPlan ? ["Your paid plan was cancelled at the same time, so you will not be charged again."] : []),
    "Copies in our database backups are removed automatically as those backups expire.",
    data.gaveFeedback
      ? "Thank you for telling us why. We read every answer."
      : "If you have a minute, reply and tell us one thing: what were you hoping MyKavo would do? We read every answer.",
    `If you did not ask for this, reply to this email or write to ${SUPPORT}.`,
  ];
  const hello = first ? `Hi ${first},` : "Hi,";
  const p = (s: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">${esc(s)}</p>`;
  return {
    subject: "Your MyKavo account has been deleted",
    html: shell([hello, ...lines, "Thank you for trying MyKavo."].map(p).join("")),
    text: [hello, ...lines, "Thank you for trying MyKavo."].join("\n\n"),
    replyTo: SUPPORT,
  };
}

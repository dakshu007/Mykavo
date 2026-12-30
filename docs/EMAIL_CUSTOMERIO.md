# Optional email through Customer.io

MyKavo decides who gets an email and when (Admin > Automations). Customer.io
holds the designs and sends them. Alerts, passwords, invites, reports and
billing email stay on Resend.

## Switching it on

1. In Customer.io: Account Settings > API Credentials > Service Accounts.
   Create a **system** service account with the Author role.
2. Set `CUSTOMERIO_API_TOKEN` and `CUSTOMERIO_WORKSPACE_ID` on Netlify **and**
   in the worker's env file, then restart both. Never commit or paste the token.
3. Admin > Automations > open an email > Send test. It goes only to you.
4. Optional: `CUSTOMERIO_SITE_ID` and `CUSTOMERIO_TRACK_API_KEY` let account
   deletion and unsubscribes reach Customer.io too. Set them before uploading
   any customers there.

Until step 2, nothing changes: optional email uses Brevo, or Resend.
`MARKETING_EMAIL_PROVIDER=resend` switches everything back to Resend.

## Messages

| Automation | Message id | Design source |
| --- | --- | --- |
| Welcome | 2 | `welcome.html` |
| Add your first website | 3 | `first_website.html` |
| Ask Kavo | 4 | `ask_kavo.html` |
| Your first days | 5 | `day3_stats.html` |
| Finish setup | 6 | `day3_setup.html` |
| Android app | 7 | `day6_android.html` |
| Pro offer | 8 | `day10_offer.html` |
| Flow emails written by hand | 9 | `custom.html` |

Sources are in `packages/email/customerio`, a copy of what is published in
Design Studio (without the postal address, as this repository is public). The live version is the one in Customer.io. `broadcast-*`
are one-time sends made in Customer.io, not by this code.
The ids are in `packages/email/src/customerio.ts`; what fills each design is in
`customerio-designs.ts`. Wording saved in Admin > Automations wins over the
design's own text.

## Rules the code keeps

- **No double emails.** A send with no clear answer (timeout, cut connection,
  gateway error) is recorded as sent with a note, never repeated. A send cut
  off by a crash also counts as sent.
- **A backup.** If Customer.io clearly refuses, the plain version goes out
  through Resend.
- **Unsubscribed stays unsubscribed.** MyKavo's own list is checked before every
  optional email, and every send tells Customer.io to skip people unsubscribed
  there.
- A welcome during a running Pro trial uses the plain version, because only
  that one says when the trial ends.

## Not built yet

- Someone who unsubscribes with Customer.io's own link (in a broadcast) is not
  copied back to MyKavo. Customer.io still skips them; the Resend backup would
  not know. Needs a Customer.io webhook before the first broadcast.
- Uploading customers to Customer.io, and opens and clicks in Admin > Email
  marketing, which still reads Brevo.

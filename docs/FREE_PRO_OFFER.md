# Free Pro offer (30 days, 10 people)

Kavo floats in the corner of the public pages (and of the dashboard for the
owner of a Free account) and offers Pro free for 30 days. People apply, the
admin gets an email, and nothing changes on anyone's account until the admin
approves.

```
Kavo in the corner → Apply now → name, email, website, note
        → pilot_application (PENDING) + email to ADMIN_EMAILS
        → /dashboard/pro-requests → Approve
        → account with a verified email? 30 days of Pro start now
          no account yet?               they start when it is created and confirmed
        → email to the person
        → "3 days left" email → back to Free by itself, nothing charged
```

## Rules

- **The number shown is real.** Spots left = `PILOT_SPOTS` minus approvals.
  At zero Kavo disappears and the form is refused. An advisory lock stops two
  approvals from sharing the last spot.
- **Applying grants nothing**, and applying again changes nothing. The answer
  is the same either way, so the form does not reveal who applied.
- **Only a verified email gets Pro**, so nobody can use someone else's
  approval by typing their address.
- **Full Pro.** It is a `workspace_trial` row with source `pilot`: the
  countdown, reminder, end email and return to Free are the trial's own, but
  without the old 3-website cap. The `pilot` flag on the entitlement says so.
- Someone who already pays can't be approved: it would change nothing.
- A free month that has started can't be declined. To stop one early, set
  `workspace_trial."endsAt"` to now; the plan sweep does the rest.

## Changing or ending it

`packages/shared/src/pilot.ts` holds the number of spots and days. To end the
offer, set `PILOT_SPOTS` to 0 and release. A link ending in `#free-pro`
(for example `https://mykavo.app/#free-pro`) opens the form directly.

## Where Kavo stays away

`apps/web/src/lib/pro-offer.ts`: sign-in and sign-up, status pages and shared
reports, invites, unsubscribe, Ask Kavo and the support page. In a browser
that applied, it does not come back.

## Release order

Run the migration `20261226180000_pilot_application` before the web release.

## Is it working?

`/dashboard/ask-report` (admin only) shows who asked Kavo something, who came
back within 7 and 30 days, thumbs up and down, approved fixes, AI cost, where
they came from and whether they pay. People on the free month are listed even
if they never asked. Thumbs are stored in `ask_feedback`: which answer and
which way, never the text. The counting is in
`apps/web/src/lib/admin/ask-report-core.ts`.

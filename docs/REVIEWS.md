# Reviews inside MyKavo

People leave stars and a few words inside the product and get 25 Ask Kavo
credits. First part: Ask Kavo and the dashboard. The phone app and MyKavo's
own page in WordPress come later.

```
thumbs up on an Ask Kavo answer ┐
change approved / big problem   ├→ review card → product_review
fixed in the last 5 days        │     + 25 credits (ai_usage, negative amount)
"Leave a review" in the menu    ┘     + 1 to 3 stars: email to ADMIN_EMAILS
                                      → /dashboard/reviews
```

## Rules that must not change

- **The reward is the same for one star and five**, and the card says so. The
  wording never hints that a good review is expected (FTC rule on reviews).
- **"Leave a review" is always open**, not only after a good moment, so
  unhappy people get the same chance and the same credits.
- **A rewarded review shown in public carries** `REVIEW_DISCLOSURE`.
- **Never give credits for a review on WordPress.org** or any store. Their
  rules ban it.
- **The average counts every review.** `reviewSummary` has no way to skip one.
- Only reviews with `canPublish` may be shown, with the first name only.
- No schema.org review markup: Google ignores a site's reviews of itself.

## When it asks

All numbers are in `packages/shared/src/reviews.ts`. Never in the first 3
days, never without a confirmed email, never MyKavo's own accounts. "Not now"
means 60 days of quiet, and after the second one it never asks again. Ask Kavo
waits 14 days after showing the question, even when it was ignored.

## The credits

One `ai_usage` row, feature `review_reward`, id `review_reward:<workspace>`,
so a workspace is rewarded once however many teammates review. A person can
leave one review. It counts as credits (`CREDIT_FEATURES`) but never as AI
spend (`AI_SPEND`). On Free the credits stay until used; paid plans count by
the month, so there they are for the current month, and the card says that.

## Showing them on the website (not built yet)

From `REVIEW_PUBLIC_MIN` (5) reviews: the admin picks which `canPublish`
reviews appear, beside the average of all of them.

Run the migration `20261228130000_product_review` before the web release.

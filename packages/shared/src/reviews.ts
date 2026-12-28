/**
 * MyKavo's own reviews: stars and one text box, asked for inside the product
 * right after it helped. Every rule is here, so it can be tested and changed
 * in one place. See docs/REVIEWS.md.
 *
 * The reward is the same for one star and for five, and no wording may hint
 * that a good review is expected. A review shown in public says it was
 * rewarded, and nothing is ever given for a review on WordPress.org or any
 * other store.
 */

/** Ask Kavo credits for a review, whatever the rating: once per person and once per workspace. */
export const REVIEW_CREDITS = 25;
/** Never asked, or accepted, before the account is this old. */
export const REVIEW_MIN_ACCOUNT_DAYS = 3;
/** After "Not now", wait this long before asking again. */
export const REVIEW_CLOSE_WAIT_DAYS = 60;
/** After this many "Not now" answers, never ask again. */
export const REVIEW_MAX_CLOSES = 2;
/** Ask Kavo waits this long after showing the question, even when it was only ignored. */
export const REVIEW_ASK_GAP_DAYS = 14;
/** This many stars or fewer: the admin gets an email straight away. */
export const REVIEW_LOW_STARS = 3;
/** Reviews go on the website only from this many. */
export const REVIEW_PUBLIC_MIN = 5;
export const REVIEW_TEXT_MAX = 1_000;

/** ai_usage feature of the reward: a negative amount, so it adds to the credits left. Not AI spend. */
export const REVIEW_REWARD_FEATURE = "review_reward";

/** The line that goes with every rewarded review shown in public. */
export const REVIEW_DISCLOSURE = "This person got free credits for leaving a review.";

export type ReviewSource = "ask" | "dashboard" | "link";
export type ReviewStars = 1 | 2 | 3 | 4 | 5;

/** Read out and shown when a star is picked. Plain at both ends. */
export const STAR_LABELS: Record<ReviewStars, string> = {
  1: "Not working for me",
  2: "Needs a lot of work",
  3: "It is okay",
  4: "Good",
  5: "Very good",
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function oldEnoughToReview(accountCreatedAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - accountCreatedAt.getTime() >= REVIEW_MIN_ACCOUNT_DAYS * DAY_MS;
}

export interface ReviewAskState {
  accountCreatedAt: Date;
  /** This person already left a review, or their workspace already has its reward. */
  done: boolean;
  closes: number;
  closedAt: Date | null;
  /** When Ask Kavo last showed the question. */
  askedAt: Date | null;
}

/** May the product ask this person now? The dashboard's card may stay up, so only Ask Kavo waits after showing it. */
export function mayAskForReview(s: ReviewAskState, where: "ask" | "dashboard", now: Date = new Date()): boolean {
  if (s.done || !oldEnoughToReview(s.accountCreatedAt, now)) return false;
  if (s.closes >= REVIEW_MAX_CLOSES) return false;
  const since = (d: Date | null) => (d ? now.getTime() - d.getTime() : Infinity);
  if (since(s.closedAt) < REVIEW_CLOSE_WAIT_DAYS * DAY_MS) return false;
  return where === "dashboard" || since(s.askedAt) >= REVIEW_ASK_GAP_DAYS * DAY_MS;
}

export interface ReviewSummary {
  count: number;
  /** To one decimal; null without reviews. */
  average: number | null;
  /** How many gave 1, 2, 3, 4 and 5 stars. */
  stars: Record<ReviewStars, number>;
}

/** Counts every review, good and bad. There is no way to leave one out. */
export function reviewSummary(ratings: readonly number[]): ReviewSummary {
  const stars: ReviewSummary["stars"] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  for (const r of ratings) {
    stars[r as ReviewStars] += 1;
    sum += r;
  }
  return { count: ratings.length, average: ratings.length ? Math.round((sum / ratings.length) * 10) / 10 : null, stars };
}

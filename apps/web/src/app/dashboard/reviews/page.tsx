import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Star } from "lucide-react";
import { prisma } from "@mykavo/database";
import { displayPersonName } from "@mykavo/shared";
import { requestedAgo } from "@mykavo/shared/app-access";
import { REVIEW_LOW_STARS, REVIEW_PUBLIC_MIN, reviewSummary, type ReviewSource, type ReviewStars } from "@mykavo/shared/reviews";
import { requireSession } from "@/lib/session";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { Card, CardHeader } from "@/components/ui/card";

export const metadata: Metadata = { title: "Reviews", robots: { index: false } };

const WHERE: Record<ReviewSource, string> = { ask: "Ask Kavo", dashboard: "the dashboard", link: "the review page" };
const ORDER: ReviewStars[] = [5, 4, 3, 2, 1];

function Stars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden strokeWidth={1.6} className={`size-4 ${n <= rating ? "fill-[#FFD400] text-ink" : "text-ink/25"}`} />
      ))}
    </span>
  );
}

/** Every review left inside MyKavo (docs/REVIEWS.md). Admin only. */
export default async function ReviewsPage() {
  const session = await requireSession();
  if (!isPlatformAdmin(session.user)) notFound();

  const [ratings, reviews] = await Promise.all([
    prisma.productReview.groupBy({ by: ["rating"], _count: true }),
    prisma.productReview.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  const people = await prisma.user.findMany({ where: { id: { in: reviews.map((r) => r.userId) } }, select: { id: true, name: true, email: true } });
  const byId = new Map(people.map((p) => [p.id, p]));
  const summary = reviewSummary(ratings.flatMap((r) => Array<number>(r._count).fill(r.rating)));
  const now = new Date();

  return (
    <div className="max-w-3xl">
      <Card>
        <CardHeader title="Reviews" />
        {summary.count === 0 ? (
          <p className="py-1 text-[13.5px] leading-6 text-ink-secondary">
            No reviews yet. MyKavo asks people after it helped them, and you get an email for {REVIEW_LOW_STARS} stars or fewer.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
              <p>
                <span className="text-[34px] font-semibold leading-none tabular-nums text-ink">{summary.average?.toFixed(1)}</span>
                <span className="mt-1.5 block text-[13px] text-ink-secondary">
                  from {summary.count} review{summary.count === 1 ? "" : "s"}, good and bad
                </span>
              </p>
              <ul className="min-w-52 flex-1 space-y-1">
                {ORDER.map((n) => (
                  <li key={n} className="flex items-center gap-2.5 text-[12.5px] tabular-nums text-ink-secondary">
                    <span className="w-11">
                      {n} star{n === 1 ? "" : "s"}
                    </span>
                    <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/8">
                      <span className="block h-full rounded-full bg-[#FFD400]" style={{ width: `${(summary.stars[n] / summary.count) * 100}%` }} />
                    </span>
                    <span className="w-6 text-right">{summary.stars[n]}</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className="mt-4 text-[13px] leading-6 text-ink-secondary">
              {summary.count < REVIEW_PUBLIC_MIN
                ? `Reviews can go on the website from ${REVIEW_PUBLIC_MIN} on. Nothing is public yet.`
                : `There are enough reviews to show some on the website. Nothing is public yet.`}
            </p>
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {reviews.map((r) => {
                const person = byId.get(r.userId);
                return (
                  <li key={r.id} className="py-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Stars rating={r.rating} />
                      <span className="text-[14px] font-medium text-ink">{person ? displayPersonName(person.name, person.email) : "Deleted account"}</span>
                      {person ? (
                        <a href={`mailto:${person.email}`} className="break-all text-[13px] text-ink-secondary hover:text-ink hover:underline">
                          {person.email}
                        </a>
                      ) : null}
                    </div>
                    <p className={`mt-1.5 whitespace-pre-wrap break-words text-[14px] leading-6 ${r.text ? "text-ink" : "text-ink-secondary"}`}>
                      {r.text ?? "Stars only, no words."}
                    </p>
                    <p className="mt-1 text-[12.5px] text-ink-secondary">
                      {r.canPublish ? "May be shown on the website" : "Private: do not show it"}. {r.plan[0]?.toUpperCase()}
                      {r.plan.slice(1)} plan, from {WHERE[r.source as ReviewSource] ?? r.source}, {requestedAgo(r.createdAt.toISOString(), now)}.
                    </p>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}

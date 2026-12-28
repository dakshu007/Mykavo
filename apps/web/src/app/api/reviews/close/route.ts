import { NextResponse } from "next/server";
import { closeReviewAsk, prisma } from "@mykavo/database";
import { rateLimit } from "@/lib/security/rate-limit";
import { getSession } from "@/lib/session";

/** "Not now" on the review question: asked again after 60 days, and never after the second time. */
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!rateLimit(`review-close:${session.user.id}`, { limit: 10, windowMs: 60_000 }).allowed) {
    return NextResponse.json({ error: "Slow down a moment." }, { status: 429 });
  }
  await closeReviewAsk(prisma, session.user.id);
  return NextResponse.json({ ok: true });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { isPlatformAdminEmail, normalizePilotEmail, pilotApprovedCount, platformAdminEmails, prisma } from "@mykavo/database";
import { pilotAppliedEmail, sendEmail } from "@mykavo/email";
import { checkPersonName, NAME_REJECTION_MESSAGES } from "@mykavo/shared";
import { PILOT_DAYS, PILOT_SPOTS, pilotSpotsLeft, pilotWebsite } from "@mykavo/shared/pilot";
import { EMAIL_VALIDATION_MESSAGES, validateSignupEmail } from "@/lib/email-validation";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

/**
 * The free Pro offer, public side (docs/FREE_PRO_OFFER.md).
 *
 * GET: how many spots are really left. Cached at the CDN, so the floating
 * Kavo costs a few function calls an hour, not one per visitor.
 * POST: apply. Grants nothing: it records the application and emails the
 * admin, who approves or declines in the dashboard.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const left = pilotSpotsLeft(await pilotApprovedCount(prisma));
  return NextResponse.json(
    { left, total: PILOT_SPOTS, days: PILOT_DAYS },
    {
      headers: {
        "Cache-Control": "public, max-age=60",
        "Netlify-CDN-Cache-Control": "public, durable, s-maxage=300, stale-while-revalidate=600",
      },
    },
  );
}

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(200),
  website: z.string().trim().min(1, "Enter your website").max(300),
  note: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
  source: z.string().trim().max(120).optional(),
  /** Honeypot: checked after parsing and answered like a success. */
  company_website_url: z.string().max(500).optional(),
});

/** After this many applications in a day the admin's inbox gets no more alerts; the list still does. */
const MAX_ALERTS_PER_DAY = 40;

// The same answer for a first and a repeat application, so the form never
// tells a stranger whether an address already applied.
const received = () => NextResponse.json({ ok: true });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the form and try again." }, { status: 400 });
  }
  const { name, note, source } = parsed.data;
  if (parsed.data.company_website_url) return received();

  const rl = rateLimit(`pro-offer:${clientKey(request)}`, { limit: 5, windowMs: 60 * 60 * 1000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many applications from this network. Try again later." },
      { status: 429, headers: { "retry-after": String(rl.retryAfterSeconds) } },
    );
  }

  const nameCheck = checkPersonName(name);
  if (!nameCheck.ok) return NextResponse.json({ error: NAME_REJECTION_MESSAGES[nameCheck.reason ?? "empty"] }, { status: 400 });
  const website = pilotWebsite(parsed.data.website);
  if (!website) return NextResponse.json({ error: "Enter your website, like example.com" }, { status: 400 });
  const emailCheck = await validateSignupEmail(parsed.data.email);
  if (!emailCheck.ok) return NextResponse.json({ error: EMAIL_VALIDATION_MESSAGES[emailCheck.reason] }, { status: 400 });

  const email = normalizePilotEmail(parsed.data.email);
  try {
    const left = pilotSpotsLeft(await pilotApprovedCount(prisma));
    if (left === 0) {
      return NextResponse.json({ error: "All the spots are taken. The Free plan is still open to everyone." }, { status: 409 });
    }
    // Create only: applying again never changes or resets an application.
    const created = await prisma.pilotApplication.createMany({
      data: [{ name, email, website, note: note || null, source: source ?? null }],
      skipDuplicates: true,
    });
    if (created.count === 1) {
      logger.info("free Pro offer: new application", { source });
      await alertAdmin({ name, email, website, note: note || null, left });
    }
  } catch (err) {
    logger.error("free Pro offer: could not record an application", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Could not send your application. Please try again." }, { status: 500 });
  }
  return received();
}

/** Never fails the application: it is saved and listed in the dashboard either way. */
async function alertAdmin(a: { name: string; email: string; website: string; note: string | null; left: number }): Promise<void> {
  try {
    const admins = platformAdminEmails();
    if (admins.length === 0 || isPlatformAdminEmail(a.email)) return;
    const [today, account] = await Promise.all([
      prisma.pilotApplication.count({ where: { requestedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
      prisma.user.findFirst({ where: { email: { equals: a.email, mode: "insensitive" } }, select: { id: true } }),
    ]);
    if (today > MAX_ALERTS_PER_DAY) return;
    const base = (env.APP_URL ?? "https://mykavo.app").replace(/\/+$/, "");
    const mail = pilotAppliedEmail({
      name: a.name,
      email: a.email,
      website: a.website,
      note: a.note,
      hasAccount: account !== null,
      spotsLeft: a.left,
      reviewUrl: `${base}/dashboard/pro-requests`,
    });
    const result = await sendEmail({ to: admins, ...mail, replyTo: a.email });
    if (!result.ok) logger.error("free Pro offer: admin alert failed", { error: result.error });
  } catch (err) {
    logger.error("free Pro offer: admin alert failed", { error: err instanceof Error ? err.message : String(err) });
  }
}

import { NextResponse } from "next/server";
import {
  prisma,
  Prisma,
  grantPaidPlan,
  getRecordedPaidPlan,
  downgradeWorkspaceToFree,
  findWorkspaceByDodoSubscription,
  consumeCheckoutIntent,
} from "@mykavo/database";
import {
  verifyDodoWebhook,
  classifyDodoEvent,
  grantPrecheck,
  resolveGrantedPlan,
  DodoWebhookError,
} from "@/lib/billing/webhook";
import { DODO_WEBHOOK_SECRET, planForProductId, productInfo } from "@/lib/billing/config";
import { notifyPaymentProblem, paymentProblemKind } from "@/lib/billing/payment-notice";
import { logger } from "@/lib/logger";
import { trackAfterResponse } from "@/lib/product-events";

// The raw body is required for signature verification - never parse it first.
export const dynamic = "force-dynamic";

interface DodoData {
  status?: string;
  subscription_id?: string;
  product_id?: string;
  next_billing_date?: string;
  cancel_at_next_billing_date?: boolean;
  customer?: { customer_id?: string; email?: string };
  metadata?: Record<string, unknown>;
}
interface DodoEvent {
  type?: string;
  timestamp?: string;
  data?: DodoData;
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function POST(request: Request) {
  if (!DODO_WEBHOOK_SECRET) {
    logger.error("dodo webhook received but DODO_WEBHOOK_SECRET is not set");
    return NextResponse.json({ error: "Billing not configured" }, { status: 503 });
  }

  const rawBody = await request.text();
  const webhookId = request.headers.get("webhook-id");
  const webhookTimestamp = request.headers.get("webhook-timestamp");

  let event: DodoEvent;
  try {
    event = verifyDodoWebhook(
      rawBody,
      {
        webhookId,
        webhookTimestamp,
        webhookSignature: request.headers.get("webhook-signature"),
      },
      DODO_WEBHOOK_SECRET,
    ) as DodoEvent;
  } catch (err) {
    const code = err instanceof DodoWebhookError ? err.code : "VERIFY_FAILED";
    logger.warn("dodo webhook verification failed", { code });
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const type = event.type ?? "";
  const data = event.data ?? {};
  const status = data.status ?? "";
  const subscriptionId = data.subscription_id ?? null;
  // Prefer the event's own logical time (survives retries) over receipt time.
  const eventAt =
    parseDate(event.timestamp) ??
    (webhookTimestamp ? new Date(Number(webhookTimestamp) * 1000) : null);

  // Pure classification (see classifyDodoEvent for the two production bugs
  // this encodes). Ignored/noop events return BEFORE the transaction so they
  // can never consume the one-time checkout token or touch entitlements.
  const action = classifyDodoEvent(type, status);

  // A declined charge or a paused plan: tell the owner, before the
  // entitlement change below (the email names the plan they paid for).
  const problem = paymentProblemKind(type, status);
  if (problem && webhookId) {
    await notifyPaymentProblem({ webhookId, kind: problem, subscriptionId });
  }
  if (action === "ignored" || action === "noop") {
    logger.info(`dodo webhook ${action}`, { webhookId, type, status });
    return NextResponse.json({ ok: true, result: action });
  }
  const grants = action === "grant";
  const revokes = action === "revoke";

  // A grant must be for one of our products and, for payment.* events, for
  // a subscription (see grantPrecheck). Refusals return BEFORE the
  // transaction so they never consume the checkout token.
  const productId = data.product_id ? data.product_id : null;
  const productPlan = planForProductId(productId);
  let mayUseCheckoutIntent = true;
  if (grants) {
    const precheck = grantPrecheck({ eventType: type, productId, productPlan, subscriptionId });
    if (!precheck.ok) {
      logger.warn("dodo webhook grant refused", {
        webhookId,
        type,
        status,
        reason: precheck.reason,
      });
      return NextResponse.json({ ok: true, result: "refused" });
    }
    mayUseCheckoutIntent = precheck.mayUseCheckoutIntent;
  }

  /**
   * Attribute the event to a workspace WITHOUT trusting client-editable
   * metadata (security review): an existing subscription binding wins; a
   * brand-new subscription is bound via the server-issued checkout token.
   */
  const token =
    typeof data.metadata?.checkoutToken === "string" ? data.metadata.checkoutToken : null;

  const log = { webhookId, type, status };
  // Set when this event turns a workspace that never paid into a paying one.
  let firstPaid: { workspaceId: string; planId: string; interval: string } | null = null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Idempotency (spec §38) - inside the tx so a crash rolls back BOTH the
      // dedupe record and the entitlement change (durability fix).
      try {
        await tx.processedWebhookEvent.create({
          data: { eventId: webhookId!, eventType: type || "unknown" },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          return "deduped" as const;
        }
        throw err;
      }

      // Resolve the workspace. An existing subscription binding wins;
      // otherwise the server-issued checkout intent supplies it (never the
      // client-editable metadata). The intent also says which plan was
      // bought, for payment events that carry no product.
      let workspaceId: string | null = null;
      let intentKind: string | null = null;
      if (subscriptionId) {
        workspaceId = await findWorkspaceByDodoSubscription(tx, subscriptionId);
      }
      const boundBySubscription = workspaceId !== null;
      if (!workspaceId && token && mayUseCheckoutIntent) {
        const intent = await consumeCheckoutIntent(tx, token);
        if (intent) {
          workspaceId = intent.workspaceId;
          intentKind = intent.kind;
        }
      }
      if (!workspaceId) return "unattributed" as const;

      if (grants) {
        const recordedPlan = await getRecordedPaidPlan(tx, workspaceId);
        const planId = resolveGrantedPlan({
          eventType: type,
          productId,
          productPlan,
          intentKind,
          boundBySubscription,
          recordedPlan,
        });
        if (!planId) return "refused" as const;
        if (!recordedPlan) {
          firstPaid = { workspaceId, planId, interval: productInfo(productId)?.interval ?? "month" };
        }
        await grantPaidPlan(tx, {
          workspaceId,
          planId,
          status: "active",
          dodoCustomerId: data.customer?.customer_id ?? null,
          dodoSubscriptionId: subscriptionId,
          currentPeriodEnd: parseDate(data.next_billing_date),
          cancelAtPeriodEnd: data.cancel_at_next_billing_date ?? false,
          // Only when the event names the product; a payment event without
          // one keeps whatever the subscription already records.
          billingInterval: productInfo(productId)?.interval,
          priceSet: productInfo(productId)?.priceSet,
          eventAt,
        });
        return `granted-${planId}` as const;
      }
      if (revokes) {
        await downgradeWorkspaceToFree(tx, {
          workspaceId,
          status: status || "cancelled",
          dodoSubscriptionId: subscriptionId,
          eventAt,
        });
        return "downgraded" as const;
      }
      return "noop" as const;
    });

    logger.info("dodo webhook processed", { ...log, result });
    if (firstPaid && result.startsWith("granted-")) trackFirstPayment(firstPaid, eventAt);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    logger.error("dodo webhook processing failed", log, err);
    // 500 → Dodo retries; nothing was committed (transaction rolled back).
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}

/** Mixpanel: a workspace's first payment, whether or not it came from a trial. */
function trackFirstPayment(paid: { workspaceId: string; planId: string; interval: string }, at: Date | null): void {
  const paidAt = at ?? new Date();
  trackAfterResponse(paid.workspaceId, () => [
    {
      event: "trial_to_paid_conversion",
      dedupeKey: paid.workspaceId,
      time: paidAt,
      build: (ctx) => ({
        converted_plan: paid.planId,
        billing_interval: paid.interval,
        had_trial: ctx.trialStartedAt !== null,
        trial_status_at_upgrade: !ctx.trialEndsAt ? "never_trialed" : ctx.trialEndsAt > paidAt ? "in_trial" : "after_trial",
        trial_days_used:
          ctx.trialStartedAt && ctx.trialEndsAt
            ? Math.round((Math.min(paidAt.getTime(), ctx.trialEndsAt.getTime()) - ctx.trialStartedAt.getTime()) / 86_400_000)
            : null,
        days_since_signup: Math.round((paidAt.getTime() - ctx.ownerCreatedAt.getTime()) / 86_400_000),
      }),
    },
  ]);
}

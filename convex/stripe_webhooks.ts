/**
 * Onboarding note:
 * Maps verified Stripe events to billing mutations. Runs after `@convex-dev/stripe` checked the signature; a thrown error makes Stripe retry, so every handler must be repeatable.
 */

import type { GenericActionCtx, GenericDataModel } from "convex/server";
import type Stripe from "stripe";

import { SUBSCRIPTION_PRODUCTS, findTopupProduct, isPaidTier } from "../lib/billing-products";
import { internal } from "./_generated/api";
import { calculateInvoiceCredits, type BillableInvoiceLine } from "./billing_utils";
import { createStripeClient } from "./stripe_client";

type WebhookCtx = Pick<GenericActionCtx<GenericDataModel>, "runMutation">;

/** Muss zu den Events passen, die `@convex-dev/stripe` und `handleStripeEvent` brauchen. */
export const STRIPE_WEBHOOK_EVENTS = [
  "customer.created",
  "customer.updated",
  "customer.deleted",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "invoice.created",
  "invoice.finalized",
  "invoice.updated",
  "invoice.paid",
  "invoice.payment_failed",
  "payment_intent.succeeded",
  "payment_intent.payment_failed",
  "charge.refunded",
  "refund.updated",
  "refund.failed",
] as const satisfies readonly Stripe.WebhookEndpointCreateParams.EnabledEvent[];

export async function handleStripeEvent(
  ctx: WebhookCtx,
  event: Stripe.Event,
  stripe: Stripe = createStripeClient(),
): Promise<void> {
  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return await syncSubscription(ctx, stripe, event.data.object.id);

    case "invoice.paid":
      return await grantInvoiceCredits(ctx, stripe, event.data.object);

    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return await grantTopup(ctx, event.data.object);

    case "charge.refunded":
      return await syncRefund(ctx, stripe, event.data.object.id);

    case "refund.updated":
    case "refund.failed": {
      const chargeId = getId(event.data.object.charge);
      return chargeId ? await syncRefund(ctx, stripe, chargeId) : undefined;
    }

    default:
      return;
  }
}

async function syncSubscription(ctx: WebhookCtx, stripe: Stripe, subscriptionId: string) {
  // Stripe garantiert keine Reihenfolge, deshalb zählt immer der aktuelle Stand.
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const userId = subscription.metadata.userId;
  const item = subscription.items.data[0];
  const tier = item?.price.metadata.product;
  if (!userId || !item || !isPaidTier(tier)) {
    console.info("[stripe] ignoring subscription of another product", { subscriptionId });
    return;
  }

  await ctx.runMutation(internal.billing.syncSubscription, {
    userId,
    stripeSubscriptionId: subscription.id,
    stripeStatus: subscription.status,
    tier,
    currentPeriodStart: item.current_period_start * 1000,
    currentPeriodEnd: item.current_period_end * 1000,
    cancelAtPeriodEnd: subscription.cancel_at_period_end || subscription.cancel_at !== null,
  });
}

async function grantInvoiceCredits(ctx: WebhookCtx, stripe: Stripe, invoice: Stripe.Invoice) {
  const userId = invoice.parent?.subscription_details?.metadata?.userId;
  if (!userId || !invoice.id) {
    return;
  }

  const lines: BillableInvoiceLine[] = [];
  for (const line of invoice.lines.data) {
    const priceId = getId(line.pricing?.price_details?.price);
    if (!priceId) {
      continue;
    }
    const price = await stripe.prices.retrieve(priceId);
    const tier = price.metadata.product;
    if (!isPaidTier(tier)) {
      continue;
    }
    lines.push({
      tier,
      amount: line.amount,
      fullPrice: price.unit_amount ?? 0,
      proration:
        line.parent?.subscription_item_details?.proration ??
        line.parent?.invoice_item_details?.proration ??
        false,
    });
  }

  const plan = lines.findLast((line) => line.amount > 0);
  if (!plan) {
    return;
  }

  await ctx.runMutation(internal.billing.grantCredits, {
    userId,
    reference: invoice.id,
    kind: "subscription",
    credits: calculateInvoiceCredits(lines),
    description: `Abo-Gutschrift — ${SUBSCRIPTION_PRODUCTS[plan.tier].label}`,
  });
}

async function grantTopup(ctx: WebhookCtx, session: Stripe.Checkout.Session) {
  // Bei verzögerten Zahlarten ist die Session fertig, bevor Geld da ist.
  if (session.mode !== "payment" || session.payment_status !== "paid") {
    return;
  }
  const userId = session.metadata?.userId;
  const product = findTopupProduct(session.metadata?.product);
  if (!userId || !product) {
    return;
  }

  await ctx.runMutation(internal.billing.grantCredits, {
    userId,
    reference: session.id,
    kind: "topup",
    credits: product.credits,
    description: `Top-up ${product.label} — ${product.credits} Credits`,
  });
}

async function syncRefund(ctx: WebhookCtx, stripe: Stripe, chargeId: string) {
  const charge = await stripe.charges.retrieve(chargeId);
  const paymentIntentId = getId(charge.payment_intent);
  if (!paymentIntentId || charge.amount <= 0) {
    return;
  }
  const reference = await findGrantReference(stripe, paymentIntentId);
  if (!reference) {
    return;
  }

  await ctx.runMutation(internal.billing.refundCredits, {
    reference,
    refundedShare: charge.amount_refunded / charge.amount,
  });
}

/** Findet zu einer Zahlung die Referenz, unter der wir Credits gebucht haben. */
async function findGrantReference(
  stripe: Stripe,
  paymentIntentId: string,
): Promise<string | undefined> {
  const sessions = await stripe.checkout.sessions.list({
    payment_intent: paymentIntentId,
    limit: 1,
  });
  const session = sessions.data[0];
  if (session?.metadata?.userId && findTopupProduct(session.metadata.product)) {
    return session.id;
  }

  const payments = await stripe.invoicePayments.list({
    payment: { type: "payment_intent", payment_intent: paymentIntentId },
    limit: 1,
  });
  const invoiceId = getId(payments.data[0]?.invoice);
  if (!invoiceId) {
    return undefined;
  }
  const invoice = await stripe.invoices.retrieve(invoiceId);
  return invoice.parent?.subscription_details?.metadata?.userId ? invoice.id : undefined;
}

function getId(value: string | { id: string } | null | undefined): string | undefined {
  return typeof value === "string" ? value : value?.id;
}

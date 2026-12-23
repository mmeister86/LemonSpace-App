/**
 * Onboarding note:
 * Billing entry points: checkout, customer portal, and the ledger mutations behind verified Stripe webhooks. Credits are only ever granted from webhooks, never from the client.
 */

import { ConvexError, v } from "convex/values";
import type Stripe from "stripe";

import {
  SUBSCRIPTION_PRODUCTS,
  TIER_MONTHLY_CREDITS,
  isPaidTier,
  isTopupKey,
} from "../lib/billing-products";
import { internal } from "./_generated/api";
import {
  action,
  internalMutation,
  internalQuery,
  query,
  type MutationCtx,
} from "./_generated/server";
import { calculateRefundAdjustment, toLocalSubscriptionStatus } from "./billing_utils";
import { requireAuth } from "./helpers";
import {
  createStripeClient,
  findPortalConfigurationId,
  getAppUrl,
  getStripePrice,
  isBillingConfigured,
  isManagedPaymentsEnabled,
  stripeComponent,
} from "./stripe_client";

type DbCtx = Pick<MutationCtx, "db">;

const paidTierValidator = v.union(
  v.literal("starter"),
  v.literal("pro"),
  v.literal("max"),
);

// ============================================================================
// Öffentliche API
// ============================================================================

/** Ohne vollständige Stripe-Konfiguration blendet die UI alle Käufe aus. */
export const getConfig = query({
  args: {},
  handler: async () => ({ checkoutEnabled: isBillingConfigured() }),
});

export const getViewer = internalQuery({
  args: {},
  handler: async (ctx) => {
    const user = await requireAuth(ctx);
    return { userId: user.userId, email: user.email, name: user.name };
  },
});

function requireBillingConfigured() {
  if (!isBillingConfigured()) {
    throw new ConvexError({ code: "BILLING_UNAVAILABLE" });
  }
}

/**
 * Startet einen Kauf und liefert die Stripe-URL. Wer bereits ein Abo hat, landet
 * bei der Bestätigung des Planwechsels, damit nie zwei Abos parallel laufen.
 */
export const createCheckout = action({
  args: { product: v.string() },
  handler: async (ctx, { product }): Promise<{ url: string }> => {
    requireBillingConfigured();
    const viewer = await ctx.runQuery(internal.billing.getViewer, {});

    const isPlan = isPaidTier(product);
    if (!isPlan && !isTopupKey(product)) {
      throw new ConvexError({ code: "BILLING_UNKNOWN_PRODUCT" });
    }

    const stripe = createStripeClient();
    const price = await getStripePrice(stripe, product);
    const { customerId } = await stripeComponent.getOrCreateCustomer(ctx, viewer);
    const appUrl = getAppUrl();

    if (isPlan) {
      const current = await findCurrentSubscription(stripe, customerId);
      if (current) {
        return await createPlanChangeSession(stripe, {
          customerId,
          subscription: current,
          priceId: price.id,
          returnUrl: `${appUrl}/settings/billing`,
        });
      }
      await expireOpenSubscriptionCheckouts(stripe, customerId);
    }

    const metadata = { userId: viewer.userId, product };
    const session = await stripeComponent.createCheckoutSession(ctx, {
      mode: isPlan ? "subscription" : "payment",
      priceId: price.id,
      customerId,
      successUrl: `${appUrl}/dashboard?checkout=success`,
      cancelUrl: `${appUrl}/settings/billing`,
      metadata,
      ...(isPlan
        ? { subscriptionMetadata: metadata }
        : { paymentIntentMetadata: metadata }),
      params: isManagedPaymentsEnabled()
        ? { managed_payments: { enabled: true } }
        : undefined,
    });

    if (!session.url) {
      throw new ConvexError({ code: "BILLING_CHECKOUT_FAILED" });
    }
    return { url: session.url };
  },
});

export const createPortalSession = action({
  args: {},
  handler: async (ctx): Promise<{ url: string }> => {
    requireBillingConfigured();
    const viewer = await ctx.runQuery(internal.billing.getViewer, {});
    const stripe = createStripeClient();
    const { customerId } = await stripeComponent.getOrCreateCustomer(ctx, viewer);
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      configuration: await findPortalConfigurationId(stripe),
      return_url: `${getAppUrl()}/settings/billing`,
    });
    return { url: session.url };
  },
});

async function findCurrentSubscription(
  stripe: Stripe,
  customerId: string,
): Promise<Stripe.Subscription | undefined> {
  // Direkt bei Stripe nachsehen: der lokale Stand hinkt den Webhooks hinterher.
  const subscriptions = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 100,
  });
  return subscriptions.data.find(
    (subscription) =>
      subscription.status === "unpaid" ||
      toLocalSubscriptionStatus(subscription.status) !== null,
  );
}

async function createPlanChangeSession(
  stripe: Stripe,
  args: {
    customerId: string;
    subscription: Stripe.Subscription;
    priceId: string;
    returnUrl: string;
  },
): Promise<{ url: string }> {
  const item = args.subscription.items.data[0];
  const canSwitchDirectly =
    item !== undefined &&
    item.price.id !== args.priceId &&
    (args.subscription.status === "active" || args.subscription.status === "trialing");

  const session = await stripe.billingPortal.sessions.create({
    customer: args.customerId,
    configuration: await findPortalConfigurationId(stripe),
    return_url: args.returnUrl,
    // Bei offener Zahlung oder gleichem Plan genügt die Portal-Startseite.
    flow_data: canSwitchDirectly
      ? {
          type: "subscription_update_confirm",
          after_completion: {
            type: "redirect",
            redirect: { return_url: args.returnUrl },
          },
          subscription_update_confirm: {
            subscription: args.subscription.id,
            items: [{ id: item.id, price: args.priceId, quantity: 1 }],
          },
        }
      : undefined,
  });
  return { url: session.url };
}

/** Verhindert zwei Abos, wenn der Checkout in mehreren Tabs offen ist. */
async function expireOpenSubscriptionCheckouts(stripe: Stripe, customerId: string) {
  const open = await stripe.checkout.sessions.list({
    customer: customerId,
    status: "open",
    limit: 100,
  });
  await Promise.all(
    open.data
      .filter((session) => session.mode === "subscription")
      .map((session) => stripe.checkout.sessions.expire(session.id)),
  );
}

// ============================================================================
// Buchungen (nur aus verifizierten Webhooks)
// ============================================================================

type SyncSubscriptionArgs = {
  userId: string;
  stripeSubscriptionId: string;
  stripeStatus: string;
  tier: keyof typeof SUBSCRIPTION_PRODUCTS;
  currentPeriodStart: number;
  currentPeriodEnd: number;
  cancelAtPeriodEnd: boolean;
};

/** Übernimmt den aktuellen Stripe-Stand. Bucht selbst keine Credits. */
export async function applySubscriptionSync(ctx: DbCtx, args: SyncSubscriptionArgs) {
  const status = toLocalSubscriptionStatus(args.stripeStatus);
  const known = await ctx.db
    .query("subscriptions")
    .withIndex("by_stripe_subscription", (q) =>
      q.eq("stripeSubscriptionId", args.stripeSubscriptionId),
    )
    .first();

  if (!status) {
    // Unbekannt heißt: nie aktiv gewesen oder längst durch ein neues Abo ersetzt.
    if (known && known.tier !== "free") {
      await ctx.db.patch(known._id, {
        tier: "free",
        status: "cancelled",
        cancelAtPeriodEnd: false,
      });
      await setMonthlyAllocation(ctx, known.userId, TIER_MONTHLY_CREDITS.free);
    }
    return;
  }

  const row =
    known ??
    (await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .first());
  const fields = {
    tier: args.tier,
    status,
    currentPeriodStart: args.currentPeriodStart,
    currentPeriodEnd: args.currentPeriodEnd,
    cancelAtPeriodEnd: args.cancelAtPeriodEnd,
    stripeSubscriptionId: args.stripeSubscriptionId,
  };

  if (row) {
    await ctx.db.patch(row._id, fields);
  } else {
    await ctx.db.insert("subscriptions", { userId: args.userId, ...fields });
  }
  await setMonthlyAllocation(ctx, args.userId, TIER_MONTHLY_CREDITS[args.tier]);
}

async function setMonthlyAllocation(ctx: DbCtx, userId: string, credits: number) {
  const balance = await getBalance(ctx, userId);
  if (balance && balance.monthlyAllocation !== credits) {
    await ctx.db.patch(balance._id, {
      monthlyAllocation: credits,
      updatedAt: Date.now(),
    });
  }
}

async function getBalance(ctx: DbCtx, userId: string) {
  return await ctx.db
    .query("creditBalances")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

type GrantCreditsArgs = {
  userId: string;
  /** Stripe-ID der Zahlung (`cs_…` oder `in_…`), macht die Buchung einmalig. */
  reference: string;
  kind: "subscription" | "topup";
  credits: number;
  description: string;
};

export async function applyCreditGrant(
  ctx: DbCtx,
  args: GrantCreditsArgs,
): Promise<{ granted: boolean }> {
  if (!Number.isInteger(args.credits) || args.credits < 0) {
    throw new Error(`Invalid credit amount for ${args.reference}`);
  }

  const existing = await ctx.db
    .query("billingGrants")
    .withIndex("by_reference", (q) => q.eq("reference", args.reference))
    .unique();
  if (existing) {
    return { granted: false };
  }

  const now = Date.now();
  // Auch 0 Credits festhalten, damit eine spätere Erstattung die Zahlung findet.
  await ctx.db.insert("billingGrants", {
    userId: args.userId,
    reference: args.reference,
    kind: args.kind,
    credits: args.credits,
    refundedCredits: 0,
    deductedCredits: 0,
    createdAt: now,
  });
  if (args.credits === 0) {
    return { granted: true };
  }

  const balance = await getBalance(ctx, args.userId);
  if (balance) {
    await ctx.db.patch(balance._id, {
      balance: balance.balance + args.credits,
      updatedAt: now,
    });
  } else {
    await ctx.db.insert("creditBalances", {
      userId: args.userId,
      balance: args.credits,
      reserved: 0,
      monthlyAllocation: TIER_MONTHLY_CREDITS.free,
      updatedAt: now,
    });
  }

  await ctx.db.insert("creditTransactions", {
    userId: args.userId,
    amount: args.credits,
    type: args.kind,
    status: "committed",
    description: args.description,
  });
  return { granted: true };
}

type RefundArgs = { reference: string; refundedShare: number };

export async function applyRefund(ctx: DbCtx, args: RefundArgs) {
  const grant = await ctx.db
    .query("billingGrants")
    .withIndex("by_reference", (q) => q.eq("reference", args.reference))
    .unique();
  if (!grant) {
    // Erstattung kam vor der Buchung an. Der Fehler lässt Stripe es erneut senden.
    throw new Error(`No credit grant recorded for ${args.reference}`);
  }

  const balance = await getBalance(ctx, grant.userId);
  const adjustment = calculateRefundAdjustment({
    grantedCredits: grant.credits,
    refundedCredits: grant.refundedCredits,
    deductedCredits: grant.deductedCredits,
    refundedShare: args.refundedShare,
    // Reservierte Credits gehören zu laufenden Jobs und bleiben unangetastet.
    availableCredits: balance ? balance.balance - balance.reserved : 0,
  });

  await ctx.db.patch(grant._id, {
    refundedCredits: adjustment.refundedCredits,
    deductedCredits: adjustment.deductedCredits,
  });
  if (!balance || adjustment.balanceDelta === 0) {
    return;
  }

  await ctx.db.patch(balance._id, {
    balance: balance.balance + adjustment.balanceDelta,
    updatedAt: Date.now(),
  });
  await ctx.db.insert("creditTransactions", {
    userId: grant.userId,
    amount: adjustment.balanceDelta,
    type: "refund",
    status: "committed",
    description:
      adjustment.balanceDelta < 0
        ? "Zahlung erstattet — Credits abgezogen"
        : "Erstattung fehlgeschlagen — Credits zurückgebucht",
  });
}

export const syncSubscription = internalMutation({
  args: {
    userId: v.string(),
    stripeSubscriptionId: v.string(),
    stripeStatus: v.string(),
    tier: paidTierValidator,
    currentPeriodStart: v.number(),
    currentPeriodEnd: v.number(),
    cancelAtPeriodEnd: v.boolean(),
  },
  handler: applySubscriptionSync,
});

export const grantCredits = internalMutation({
  args: {
    userId: v.string(),
    reference: v.string(),
    kind: v.union(v.literal("subscription"), v.literal("topup")),
    credits: v.number(),
    description: v.string(),
  },
  handler: applyCreditGrant,
});

export const refundCredits = internalMutation({
  args: { reference: v.string(), refundedShare: v.number() },
  handler: applyRefund,
});

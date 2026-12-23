import { getFunctionName } from "convex/server";
import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/convex/stripe_client", () => ({ createStripeClient: vi.fn() }));

import { handleStripeEvent } from "@/convex/stripe_webhooks";

const ours = { userId: "user_1" };
const prices: Record<string, unknown> = {
  price_pro: { unit_amount: 5900, metadata: { product: "pro" } },
  price_max: { unit_amount: 11900, metadata: { product: "max" } },
  price_foreign: { unit_amount: 900, metadata: {} },
};

function line(price: string, amount: number, proration = false) {
  return {
    amount,
    pricing: { price_details: { price } },
    parent: { subscription_item_details: { proration } },
  };
}

async function dispatch(type: string, object: unknown, stripe: unknown = {}) {
  const calls: Array<[string, unknown]> = [];
  const ctx = {
    runMutation: async (reference: never, args: unknown) => {
      calls.push([getFunctionName(reference), args]);
    },
  };
  await handleStripeEvent(
    ctx as never,
    { type, data: { object } } as Stripe.Event,
    { prices: { retrieve: async (id: string) => prices[id] }, ...(stripe as object) } as Stripe,
  );
  return calls;
}

describe("stripe webhooks", () => {
  it("grants top-ups only once the payment is settled", async () => {
    const session = {
      id: "cs_1",
      mode: "payment",
      payment_status: "unpaid",
      metadata: { ...ours, product: "topup_medium" },
    };
    expect(await dispatch("checkout.session.completed", session)).toEqual([]);
    expect(
      await dispatch("checkout.session.async_payment_succeeded", {
        ...session,
        payment_status: "paid",
      }),
    ).toEqual([
      ["billing:grantCredits", expect.objectContaining({ reference: "cs_1", credits: 500 })],
    ]);
  });

  it("grants plan credits from the paid invoice and offsets an upgrade", async () => {
    const invoice = {
      id: "in_1",
      parent: { subscription_details: { metadata: ours } },
      lines: { data: [line("price_pro", -5900, true), line("price_max", 11900)] },
    };
    expect(await dispatch("invoice.paid", invoice)).toEqual([
      [
        "billing:grantCredits",
        expect.objectContaining({ reference: "in_1", kind: "subscription", credits: 3400 }),
      ],
    ]);
  });

  it("ignores other products in the same Stripe account", async () => {
    expect(
      await dispatch("invoice.paid", {
        id: "in_2",
        parent: { subscription_details: { metadata: {} } },
        lines: { data: [line("price_pro", 5900)] },
      }),
    ).toEqual([]);
    expect(
      await dispatch("customer.subscription.updated", { id: "sub_2" }, {
        subscriptions: {
          retrieve: async () => ({
            id: "sub_2",
            metadata: {},
            items: { data: [{ price: prices.price_foreign }] },
          }),
        },
      }),
    ).toEqual([]);
  });

  it("uses the current Stripe state instead of the event payload", async () => {
    const calls = await dispatch(
      "customer.subscription.updated",
      { id: "sub_1", status: "active" },
      {
        subscriptions: {
          retrieve: async () => ({
            id: "sub_1",
            status: "canceled",
            cancel_at_period_end: false,
            cancel_at: null,
            metadata: ours,
            items: {
              data: [
                { price: prices.price_pro, current_period_start: 1, current_period_end: 2 },
              ],
            },
          }),
        },
      },
    );
    expect(calls).toEqual([
      [
        "billing:syncSubscription",
        expect.objectContaining({ stripeStatus: "canceled", tier: "pro", currentPeriodEnd: 2000 }),
      ],
    ]);
  });

  it("maps a partial refund to the booked payment", async () => {
    const calls = await dispatch("charge.refunded", { id: "ch_1" }, {
      charges: {
        retrieve: async () => ({ payment_intent: "pi_1", amount: 1000, amount_refunded: 250 }),
      },
      checkout: {
        sessions: {
          list: async () => ({
            data: [{ id: "cs_1", metadata: { ...ours, product: "topup_medium" } }],
          }),
        },
      },
    });
    expect(calls).toEqual([
      ["billing:refundCredits", { reference: "cs_1", refundedShare: 0.25 }],
    ]);
  });
});

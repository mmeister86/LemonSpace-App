import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/convex/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/convex/stripe_client", () => ({}));

import { applyCreditGrant, applyRefund, applySubscriptionSync } from "@/convex/billing";
import {
  calculateInvoiceCredits,
  calculateRefundAdjustment,
  toLocalSubscriptionStatus,
} from "@/convex/billing_utils";

type Row = Record<string, unknown> & { _id: string };

/** Minimaler In-Memory-Ersatz für `ctx.db`: Gleichheits-Indizes, patch, insert. */
function createDb() {
  const tables: Record<string, Row[]> = {};
  let nextId = 0;
  const query = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const chain = {
      withIndex: (_name: string, build: (q: unknown) => unknown) => {
        const q = {
          eq: (field: string, value: unknown) => {
            rows = rows.filter((row) => row[field] === value);
            return q;
          },
        };
        build(q);
        return chain;
      },
      order: () => {
        rows.reverse();
        return chain;
      },
      first: async () => rows[0] ?? null,
      unique: async () => {
        if (rows.length > 1) throw new Error("not unique");
        return rows[0] ?? null;
      },
    };
    return chain;
  };
  const db = {
    query,
    insert: async (table: string, doc: Record<string, unknown>) => {
      const _id = `${table}_${nextId++}`;
      (tables[table] ??= []).push({ _id, ...doc });
      return _id;
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      const row = Object.values(tables).flat().find((entry) => entry._id === id);
      Object.assign(row!, fields);
    },
  };
  return { ctx: { db } as never, tables, db };
}

const USER = "user_1";
const PERIOD = { currentPeriodStart: 1, currentPeriodEnd: 2, cancelAtPeriodEnd: false };

describe("billing rules", () => {
  it("grants full plan credits for a full period, whatever the price paid", () => {
    expect(
      calculateInvoiceCredits([
        { tier: "pro", amount: 4900, fullPrice: 5900, proration: false },
      ]),
    ).toBe(3300);
  });

  it("offsets unused time when upgrading", () => {
    // Direkt am ersten Tag von Pro auf Max: insgesamt nie mehr als die Max-Credits.
    expect(
      calculateInvoiceCredits([
        { tier: "pro", amount: -5900, fullPrice: 5900, proration: true },
        { tier: "max", amount: 11900, fullPrice: 11900, proration: false },
      ]),
    ).toBe(6700 - 3300);
    // Zur Hälfte der Periode, beide Positionen anteilig.
    expect(
      calculateInvoiceCredits([
        { tier: "starter", amount: -400, fullPrice: 800, proration: true },
        { tier: "pro", amount: 2950, fullPrice: 5900, proration: true },
      ]),
    ).toBe(1650 - 200);
  });

  it("never grants negative credits", () => {
    expect(
      calculateInvoiceCredits([
        { tier: "max", amount: -11900, fullPrice: 11900, proration: true },
        { tier: "starter", amount: 800, fullPrice: 800, proration: false },
      ]),
    ).toBe(0);
  });

  it("entitles only paying or retrying subscriptions", () => {
    expect(["active", "trialing", "past_due"].map(toLocalSubscriptionStatus)).toEqual([
      "active",
      "trialing",
      "past_due",
    ]);
    expect(
      ["incomplete", "incomplete_expired", "unpaid", "canceled", "paused"].map(
        toLocalSubscriptionStatus,
      ),
    ).toEqual([null, null, null, null, null]);
  });

  it("caps refund deductions at the available credits and restores only what was taken", () => {
    const refunded = calculateRefundAdjustment({
      grantedCredits: 500,
      refundedCredits: 0,
      deductedCredits: 0,
      refundedShare: 1,
      availableCredits: 120,
    });
    expect(refunded).toEqual({ balanceDelta: -120, refundedCredits: 500, deductedCredits: 120 });

    expect(
      calculateRefundAdjustment({
        grantedCredits: 500,
        refundedCredits: refunded.refundedCredits,
        deductedCredits: refunded.deductedCredits,
        refundedShare: 0,
        availableCredits: 0,
      }),
    ).toEqual({ balanceDelta: 120, refundedCredits: 0, deductedCredits: 0 });
  });
});

describe("billing mutations", () => {
  let store: ReturnType<typeof createDb>;

  beforeEach(async () => {
    store = createDb();
    await store.db.insert("creditBalances", {
      userId: USER,
      balance: 50,
      reserved: 20,
      monthlyAllocation: 50,
    });
    await store.db.insert("subscriptions", { userId: USER, tier: "free", status: "active" });
  });

  const balance = () => store.tables.creditBalances[0];
  const subscription = () => store.tables.subscriptions[0];
  const topup = {
    userId: USER,
    reference: "cs_1",
    kind: "topup" as const,
    credits: 500,
    description: "Top-up",
  };

  it("books a payment once even when Stripe repeats the event", async () => {
    expect(await applyCreditGrant(store.ctx, topup)).toEqual({ granted: true });
    expect(await applyCreditGrant(store.ctx, topup)).toEqual({ granted: false });
    expect(balance().balance).toBe(550);
    expect(store.tables.creditTransactions).toHaveLength(1);
  });

  it("deducts refunds by share, repeatably, and keeps reserved credits", async () => {
    await applyCreditGrant(store.ctx, topup);
    await applyRefund(store.ctx, { reference: "cs_1", refundedShare: 0.5 });
    await applyRefund(store.ctx, { reference: "cs_1", refundedShare: 0.5 });
    expect(balance().balance).toBe(300);

    balance().balance = 100;
    await applyRefund(store.ctx, { reference: "cs_1", refundedShare: 1 });
    expect(balance().balance).toBe(20);
  });

  it("fails on a refund without a booking so that Stripe retries", async () => {
    await expect(
      applyRefund(store.ctx, { reference: "cs_missing", refundedShare: 1 }),
    ).rejects.toThrow("No credit grant");
  });

  it("activates a plan without granting credits, then downgrades when it ends", async () => {
    const args = { userId: USER, stripeSubscriptionId: "sub_1", tier: "pro" as const, ...PERIOD };
    await applySubscriptionSync(store.ctx, { ...args, stripeStatus: "active" });
    expect(subscription()).toMatchObject({ tier: "pro", status: "active" });
    expect(balance()).toMatchObject({ balance: 50, monthlyAllocation: 3300 });

    await applySubscriptionSync(store.ctx, { ...args, stripeStatus: "canceled" });
    expect(subscription()).toMatchObject({ tier: "free", status: "cancelled" });
    expect(balance()).toMatchObject({ balance: 50, monthlyAllocation: 50 });
    expect(store.tables.subscriptions).toHaveLength(1);
  });

  it("ignores unpaid first attempts and the end of a replaced subscription", async () => {
    const args = { userId: USER, tier: "pro" as const, ...PERIOD };
    await applySubscriptionSync(store.ctx, {
      ...args, stripeSubscriptionId: "sub_1", stripeStatus: "incomplete",
    });
    expect(subscription().tier).toBe("free");

    await applySubscriptionSync(store.ctx, {
      ...args, stripeSubscriptionId: "sub_2", stripeStatus: "active",
    });
    await applySubscriptionSync(store.ctx, {
      ...args, stripeSubscriptionId: "sub_1", stripeStatus: "canceled",
    });
    expect(subscription()).toMatchObject({ tier: "pro", stripeSubscriptionId: "sub_2" });
  });
});

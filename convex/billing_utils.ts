/**
 * Onboarding note:
 * Pure billing rules (credits per invoice, refunds, subscription state). Keep it free of Convex and Stripe calls so the money logic stays unit-testable.
 */

import { SUBSCRIPTION_PRODUCTS, type PaidTier } from "../lib/billing-products";

export type LocalSubscriptionStatus = "active" | "past_due" | "trialing";

export type BillableInvoiceLine = {
  tier: PaidTier;
  /** Betrag der Position in der kleinsten Währungseinheit, bei Verrechnung negativ. */
  amount: number;
  /** Voller Preis des Plans für eine Periode, gleiche Währung wie `amount`. */
  fullPrice: number;
  proration: boolean;
};

/**
 * Credits folgen dem berechneten Betrag: eine volle Periode ergibt die vollen
 * Plan-Credits, eine anteilige Position (Planwechsel) entsprechend weniger, und
 * eine Gutschrift für ungenutzte Zeit wird gegengerechnet. So kann ein Upgrade
 * keine Credits erzeugen, die nie bezahlt wurden.
 */
export function calculateInvoiceCredits(lines: BillableInvoiceLine[]): number {
  const total = lines.reduce((sum, line) => {
    const planCredits = SUBSCRIPTION_PRODUCTS[line.tier].credits;
    if (!line.proration) {
      return sum + planCredits;
    }
    if (line.fullPrice <= 0) {
      return sum;
    }
    const share = Math.max(-1, Math.min(1, line.amount / line.fullPrice));
    return sum + planCredits * share;
  }, 0);

  return Math.max(0, Math.round(total));
}

/**
 * Status, die dem User den bezahlten Plan geben. `null` heißt: kein Anspruch.
 * `past_due` behält den Plan, solange Stripe die Zahlung noch wiederholt.
 */
export function toLocalSubscriptionStatus(
  stripeStatus: string,
): LocalSubscriptionStatus | null {
  switch (stripeStatus) {
    case "active":
    case "trialing":
    case "past_due":
      return stripeStatus;
    default:
      return null;
  }
}

/**
 * Berechnet die Credit-Bewegung für den aktuellen Erstattungsstand einer Zahlung.
 * Arbeitet mit dem Gesamtstand statt einzelner Erstattungen, damit wiederholte
 * Webhooks nichts doppelt abziehen.
 */
export function calculateRefundAdjustment(args: {
  grantedCredits: number;
  refundedCredits: number;
  deductedCredits: number;
  refundedShare: number;
  availableCredits: number;
}): { balanceDelta: number; refundedCredits: number; deductedCredits: number } {
  const share = Math.max(0, Math.min(1, args.refundedShare));
  const target = Math.round(args.grantedCredits * share);
  const change = target - args.refundedCredits;

  // Mehr erstattet: höchstens das abziehen, was der User noch frei hat.
  // Erstattung fehlgeschlagen: höchstens zurückgeben, was abgezogen wurde.
  const deduction =
    change >= 0
      ? Math.min(change, Math.max(0, args.availableCredits))
      : -Math.min(-change, args.deductedCredits);

  return {
    balanceDelta: deduction === 0 ? 0 : -deduction,
    refundedCredits: target,
    deductedCredits: args.deductedCredits + deduction,
  };
}

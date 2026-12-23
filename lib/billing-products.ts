/**
 * Onboarding note:
 * Provider-neutral catalog of plans and credit packs. The UI displays it, Convex derives granted credits from it, and `convex/stripe_setup.ts` creates the matching Stripe products.
 */

import {
  PUBLIC_TIER_MONTHLY_CREDITS,
  normalizePublicTier,
} from "./tier-credits";

export const TIER_MONTHLY_CREDITS = {
  ...PUBLIC_TIER_MONTHLY_CREDITS,
} as const;

/** Preise in Euro, inklusive Umsatzsteuer. */
export const SUBSCRIPTION_PRODUCTS = {
  starter: {
    price: 8,
    credits: TIER_MONTHLY_CREDITS.starter,
    label: "Starter",
  },
  pro: {
    price: 59,
    credits: TIER_MONTHLY_CREDITS.pro,
    label: "Pro",
  },
  max: {
    price: 119,
    credits: TIER_MONTHLY_CREDITS.max,
    label: "Max",
  },
} as const;

export const TOPUP_PRODUCTS = [
  { key: "topup_small", label: "Klein", price: 5, credits: 250 },
  { key: "topup_medium", label: "Mittel", price: 10, credits: 500 },
  { key: "topup_large", label: "Groß", price: 20, credits: 1000 },
  { key: "topup_xl", label: "XL", price: 50, credits: 3000 },
] as const;

export type PaidTier = keyof typeof SUBSCRIPTION_PRODUCTS;
export type TopupKey = (typeof TOPUP_PRODUCTS)[number]["key"];

export function isPaidTier(value: unknown): value is PaidTier {
  return typeof value === "string" && Object.hasOwn(SUBSCRIPTION_PRODUCTS, value);
}

export function isTopupKey(value: unknown): value is TopupKey {
  return findTopupProduct(value) !== undefined;
}

export function findTopupProduct(key: unknown) {
  return TOPUP_PRODUCTS.find((product) => product.key === key);
}

export function normalizeTier(tier: string | undefined | null): keyof typeof TIER_MONTHLY_CREDITS {
  return normalizePublicTier(tier);
}

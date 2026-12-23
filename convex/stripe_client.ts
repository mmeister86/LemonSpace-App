/**
 * Onboarding note:
 * Stripe configuration in one place: clients, environment flags, and lookups of the objects created by `stripe_setup.ts`.
 */

import { StripeSubscriptions } from "@convex-dev/stripe";
import Stripe from "stripe";

import type { PaidTier, TopupKey } from "../lib/billing-products";
import { components } from "./_generated/api";

/** Kennzeichnet unsere Objekte, falls das Stripe-Konto auch andere Produkte führt. */
export const STRIPE_APP_TAG = "lemonspace";

export const stripeComponent = new StripeSubscriptions(components.stripe);

export function createStripeClient(): Stripe {
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) {
    throw new Error("STRIPE_SECRET_KEY is not set");
  }
  return new Stripe(apiKey);
}

export function isBillingConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
}

/** Standardmäßig an. `false` heißt: Umsatzsteuer selbst abwickeln. */
export function isManagedPaymentsEnabled(): boolean {
  return process.env.STRIPE_MANAGED_PAYMENTS !== "false";
}

export function getAppUrl(): string {
  const url = process.env.APP_URL ?? process.env.SITE_URL;
  if (!url) {
    throw new Error("APP_URL or SITE_URL must be set");
  }
  return url.replace(/\/$/, "");
}

export function buildPriceLookupKey(product: PaidTier | TopupKey): string {
  return `${STRIPE_APP_TAG}_${product}`;
}

export async function getStripePrice(
  stripe: Stripe,
  product: PaidTier | TopupKey,
): Promise<Stripe.Price> {
  const prices = await stripe.prices.list({
    lookup_keys: [buildPriceLookupKey(product)],
    active: true,
    limit: 1,
  });
  const price = prices.data[0];
  if (!price) {
    throw new Error(`No active Stripe price for ${product}. Run stripe_setup:run.`);
  }
  return price;
}

export async function findPortalConfiguration(
  stripe: Stripe,
): Promise<Stripe.BillingPortal.Configuration | undefined> {
  const configurations = await stripe.billingPortal.configurations.list({
    active: true,
    limit: 100,
  });
  return configurations.data.find(
    (configuration) => configuration.metadata?.app === STRIPE_APP_TAG,
  );
}

export async function findPortalConfigurationId(stripe: Stripe): Promise<string> {
  const configuration = await findPortalConfiguration(stripe);
  if (!configuration) {
    throw new Error("No Stripe portal configuration. Run stripe_setup:run.");
  }
  return configuration.id;
}

/**
 * Onboarding note:
 * One-off, repeatable setup of the Stripe account from `lib/billing-products.ts`. Run it with `npx convex run stripe_setup:run` for each Stripe environment and after every price change.
 */

import { v } from "convex/values";
import Stripe from "stripe";

import {
  SUBSCRIPTION_PRODUCTS,
  TOPUP_PRODUCTS,
  type PaidTier,
  type TopupKey,
} from "../lib/billing-products";
import { internalAction } from "./_generated/server";
import {
  STRIPE_APP_TAG,
  buildPriceLookupKey,
  createStripeClient,
  findPortalConfiguration,
} from "./stripe_client";
import { STRIPE_WEBHOOK_EVENTS } from "./stripe_webhooks";

/** „AI as a Service, cloud based, business use“ — für Managed Payments zugelassen. */
const TAX_CODE = "txcd_10105002";

type CatalogEntry = {
  key: PaidTier | TopupKey;
  name: string;
  price: number;
  recurring: boolean;
};

const CATALOG: CatalogEntry[] = [
  ...(Object.keys(SUBSCRIPTION_PRODUCTS) as PaidTier[]).map((key) => ({
    key,
    name: `LemonSpace ${SUBSCRIPTION_PRODUCTS[key].label}`,
    price: SUBSCRIPTION_PRODUCTS[key].price,
    recurring: true,
  })),
  ...TOPUP_PRODUCTS.map((product) => ({
    key: product.key,
    name: `LemonSpace ${product.credits} Credits`,
    price: product.price,
    recurring: false,
  })),
];

export const run = internalAction({
  args: {
    /** Legt zusätzlich den Webhook an. Das Secret wird nur dieses eine Mal ausgegeben. */
    createWebhook: v.optional(v.boolean()),
  },
  handler: async (_ctx, { createWebhook }) => {
    const stripe = createStripeClient();

    const prices = [];
    for (const entry of CATALOG) {
      prices.push({ entry, price: await upsertPrice(stripe, entry) });
    }

    const portalConfigurationId = await upsertPortalConfiguration(
      stripe,
      prices.filter(({ entry }) => entry.recurring).map(({ price }) => price),
    );

    return {
      prices: Object.fromEntries(prices.map(({ entry, price }) => [entry.key, price.id])),
      portalConfigurationId,
      ...(createWebhook ? await createWebhookEndpoint(stripe) : {}),
    };
  },
});

async function upsertPrice(stripe: Stripe, entry: CatalogEntry): Promise<Stripe.Price> {
  const lookupKey = buildPriceLookupKey(entry.key);
  const productFields = {
    name: entry.name,
    tax_code: TAX_CODE,
    metadata: { app: STRIPE_APP_TAG, product: entry.key },
  };
  const product = (await productExists(stripe, lookupKey))
    ? await stripe.products.update(lookupKey, productFields)
    : await stripe.products.create({ id: lookupKey, ...productFields });

  const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const unitAmount = entry.price * 100;
  if (existing.data[0]?.unit_amount === unitAmount) {
    return existing.data[0];
  }

  // Stripe-Preise sind unveränderlich. Laufende Abos behalten den alten Preis.
  return await stripe.prices.create({
    product: product.id,
    currency: "eur",
    unit_amount: unitAmount,
    tax_behavior: "inclusive",
    lookup_key: lookupKey,
    transfer_lookup_key: true,
    metadata: { app: STRIPE_APP_TAG, product: entry.key },
    ...(entry.recurring ? { recurring: { interval: "month" as const } } : {}),
  });
}

async function productExists(stripe: Stripe, id: string): Promise<boolean> {
  try {
    await stripe.products.retrieve(id);
    return true;
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError && error.statusCode === 404) {
      return false;
    }
    throw error;
  }
}

async function upsertPortalConfiguration(
  stripe: Stripe,
  prices: Stripe.Price[],
): Promise<string> {
  const features: Stripe.BillingPortal.ConfigurationCreateParams.Features = {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"],
      // Upgrade: neue Periode beginnt sofort, ungenutzte Zeit wird verrechnet.
      billing_cycle_anchor: "now",
      proration_behavior: "always_invoice",
      // Downgrade: erst zum Ende der bezahlten Periode.
      schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" }] },
      products: prices.map((price) => ({
        product: typeof price.product === "string" ? price.product : price.product.id,
        prices: [price.id],
      })),
    },
  };

  const existing = await findPortalConfiguration(stripe);
  const configuration = existing
    ? await stripe.billingPortal.configurations.update(existing.id, { features })
    : await stripe.billingPortal.configurations.create({
        features,
        metadata: { app: STRIPE_APP_TAG },
      });
  return configuration.id;
}

async function createWebhookEndpoint(stripe: Stripe) {
  const url = `${process.env.CONVEX_SITE_URL}/stripe/webhook`;
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  if (endpoints.data.some((endpoint) => endpoint.url === url)) {
    throw new Error(`A webhook for ${url} already exists. Delete it in Stripe to get a new secret.`);
  }
  const endpoint = await stripe.webhookEndpoints.create({
    url,
    enabled_events: [...STRIPE_WEBHOOK_EVENTS],
    api_version: Stripe.API_VERSION as Stripe.WebhookEndpointCreateParams.ApiVersion,
  });
  return { webhookUrl: url, webhookSecret: endpoint.secret };
}

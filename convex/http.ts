/**
 * Onboarding note:
 * Convex backend module for http. Keep auth checks, ownership validation, and idempotency close to the mutation/query that touches user data.
 */

import { registerRoutes } from "@convex-dev/stripe";
import { httpRouter } from "convex/server";

import { components } from "./_generated/api";
import { authComponent, createAuth } from "./auth";
import { handleStripeEvent } from "./stripe_webhooks";

const http = httpRouter();

// Auth-Routen registrieren (kein CORS nötig bei Next.js — same-origin)
authComponent.registerRoutes(http, createAuth);

// Stripe-Webhook: die Komponente prüft Signatur und Duplikate, wir buchen danach
registerRoutes(http, components.stripe, {
  webhookPath: "/stripe/webhook",
  onEvent: handleStripeEvent,
});

export default http;

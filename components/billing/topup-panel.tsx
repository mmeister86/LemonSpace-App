"use client";

/**
 * Onboarding note:
 * Billing UI module for topup panel. Keep display logic aligned with Convex credit tiers and route all payment state changes through provider-backed mutations/webhooks.
 */

import { useTranslations } from "next-intl";

import { useBillingRedirect } from "@/hooks/use-billing-redirect";
import { TOPUP_PRODUCTS } from "@/lib/billing-products";

export function TopupPanel() {
  const t = useTranslations('toasts');
  const { canRedirect, isUnavailable, liveMessage, openCheckout } = useBillingRedirect();

  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-3 text-sm font-medium">Quick top-up</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TOPUP_PRODUCTS.map((product) => (
            <button
              key={product.key}
              onClick={() => void openCheckout(product.key)}
              disabled={!canRedirect}
              className="rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border"
              type="button"
            >
              <p className="text-lg font-semibold tabular-nums">EUR {product.price}</p>
              <p className="text-sm text-muted-foreground">
                {product.credits.toLocaleString("de-DE")} Cr
              </p>
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {isUnavailable
          ? t("billing.checkoutUnavailable")
          : t("billing.checkoutHint")}
      </p>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </p>
    </div>
  );
}
